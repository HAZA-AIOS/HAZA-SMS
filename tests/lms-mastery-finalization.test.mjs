import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,req,start,submit} from './support/assessment-fixture.mjs';

async function attempt(t){
 t.sql.exec("UPDATE lms_questions SET metadata_json='{\"topic\":\"Addition\"}' WHERE id='q'");
 const id=await start(t);assert.equal((await submit(t,id)).status,200);return id;
}
const finalize=(t,id,expectedVersion)=>t.route.PATCH(req({action:'mastery_finalize',id,expectedVersion},'PATCH'));
test('only a released result can be finalized, with idempotence and audit',async()=>{
 const t=setup(),id=await attempt(t),version=t.sql.prepare('SELECT state_version FROM lms_assessment_attempts WHERE id=?').get(id).state_version;
 t.teacher();assert.equal((await finalize(t,id,version)).status,409);
 t.sql.exec("UPDATE lms_assessments SET show_result=1 WHERE id='test'");
 const first=await finalize(t,id,version);assert.equal(first.status,200,await first.clone().text());assert.equal((await first.json()).replayed,false);
 const second=await finalize(t,id,version);assert.equal(second.status,200);assert.equal((await second.json()).replayed,true);
 assert.equal(t.sql.prepare('SELECT count(*) n FROM lms_mastery_finalizations').get().n,1);
 assert.equal(t.sql.prepare("SELECT count(*) n FROM audit_logs WHERE action='learning.assessment.mastery.finalize'").get().n,1);
 t.sql.close();
});
test('students and out-of-scope teachers cannot finalize, and a correction invalidates the old version',async()=>{
 const t=setup(),id=await attempt(t),version=t.sql.prepare('SELECT state_version FROM lms_assessment_attempts WHERE id=?').get(id).state_version;
 t.sql.exec("UPDATE lms_assessments SET show_result=1 WHERE id='test'");assert.equal((await finalize(t,id,version)).status,403);
 t.teacher();t.setAuth({linkedStaffId:'other-staff'});assert.equal((await finalize(t,id,version)).status,404);t.teacher();assert.equal((await finalize(t,id,version)).status,200);
 const correction=await t.route.PATCH(req({action:'result_override',id,score:1,reason:'Correction required',expectedVersion:version},'PATCH'));assert.equal(correction.status,200);
 assert.equal((await finalize(t,id,version)).status,409);
 const current=t.sql.prepare('SELECT state_version FROM lms_assessment_attempts WHERE id=?').get(id).state_version;
 assert.equal((await finalize(t,id,current)).status,409);
 t.sql.close();
});
test('real assessment journey locks levels, finalizes evidence and unlocks the next level',async()=>{
 const t=setup();t.sql.exec("UPDATE lms_questions SET metadata_json='{\"topic\":\"Addition\"}' WHERE id='q'");t.teacher();
 const ids=[];for(let i=0;i<5;i++){
  const r=await t.route.POST(req({action:'assessment',title:`Level ${i+1}`,campusId:'campus',academicYearId:'year',classId:'class',subjectId:'math',durationMinutes:30,maxAttempts:2,passMark:70,questionIds:['q'],assessmentType:'level_challenge',runnerEnabled:true,timerMode:'question',status:'published',showResult:true}));
  assert.equal(r.status,200,await r.clone().text());ids.push((await r.json()).id);
 }
 const levels=ids.map((_,i)=>({level:i+1,label:`Level ${i+1}`,requiredTopics:['Addition'],minimumTopicPercent:70,minimumQuestionsPerTopic:1,cooldownHours:0}));
 const created=await t.route.POST(req({action:'mastery_pathway',assessmentIds:ids,policy:{version:1,levels}}));assert.equal(created.status,200,await created.clone().text());
 t.setAuth({userId:'student-user',linkedStaffId:null,linkedStudentId:'student',organizationWide:false,permissions:new Set(['assignments.view'])});
 assert.equal((await t.route.POST(req({action:'start',assessmentId:ids[1]}))).status,403);
 const startFirst=await t.route.POST(req({action:'start',assessmentId:ids[0]}));assert.equal(startFirst.status,200,await startFirst.clone().text());const attemptId=(await startFirst.json()).id;
 let state=await(await t.route.POST(req({action:'runner_state',attemptId}))).json();let opened=await t.route.POST(req({action:'runner_open',attemptId,expectedVersion:state.stateVersion}));assert.equal(opened.status,200);state=await opened.json();const answered=await t.route.POST(req({action:'runner_next',attemptId,expectedVersion:state.stateVersion,questionId:'q',response:{questionId:'q',answer:'4',selectedOptionIds:[]}}));assert.equal(answered.status,200,await answered.clone().text());
 assert.equal((await t.route.POST(req({action:'start',assessmentId:ids[1]}))).status,403);
 t.teacher();const at=t.sql.prepare('SELECT state_version FROM lms_assessment_attempts WHERE id=?').get(attemptId);assert.equal((await finalize(t,attemptId,at.state_version)).status,200);
 t.setAuth({userId:'student-user',linkedStaffId:null,linkedStudentId:'student',organizationWide:false,permissions:new Set(['assignments.view'])});
 const data=await(await t.route.GET()).json();assert.equal(data.mastery[0].levels[0].completed,true);assert.equal(data.mastery[0].levels[1].unlocked,true);
 assert.equal((await t.route.POST(req({action:'start',assessmentId:ids[1]}))).status,200);
 t.teacher();const voided=await t.route.PATCH(req({action:'mastery_void',id:attemptId,expectedVersion:at.state_version,reason:'Invalid evidence'},'PATCH'));assert.equal(voided.status,200,await voided.clone().text());
 assert.equal((await finalize(t,attemptId,at.state_version)).status,409);
 t.setAuth({userId:'student-user',linkedStaffId:null,linkedStudentId:'student',organizationWide:false,permissions:new Set(['assignments.view'])});
 assert.equal((await t.route.POST(req({action:'start',assessmentId:ids[1]}))).status,200);const changed=await(await t.route.GET()).json();assert.equal(changed.mastery[0].levels[1].unlocked,false);assert.equal((await t.route.POST(req({action:'start',assessmentId:ids[2]}))).status,403);t.sql.close();
});
test('replacement creates a new policy version, preserves history and refuses active attempts',async()=>{
 const t=setup();t.sql.exec("UPDATE lms_questions SET metadata_json='{\"topic\":\"Addition\"}' WHERE id='q'");t.teacher();
 const ids=[];for(let i=0;i<10;i++){const r=await t.route.POST(req({action:'assessment',title:`Challenge ${i}`,campusId:'campus',academicYearId:'year',classId:'class',subjectId:'math',durationMinutes:30,maxAttempts:2,passMark:70,questionIds:['q'],assessmentType:'level_challenge',runnerEnabled:true,timerMode:'question',status:'published',showResult:true}));assert.equal(r.status,200,await r.clone().text());ids.push((await r.json()).id);}
 const levels=ids.slice(0,5).map((_,i)=>({level:i+1,label:`Level ${i+1}`,requiredTopics:['Addition'],minimumTopicPercent:70,minimumQuestionsPerTopic:1,cooldownHours:0}));
 let r=await t.route.POST(req({action:'mastery_pathway',assessmentIds:ids.slice(0,5),policy:{version:1,levels}}));assert.equal(r.status,200,await r.clone().text());const old=(await r.json()).id;
 t.setAuth({userId:'student-user',linkedStaffId:null,linkedStudentId:'student',organizationWide:false,permissions:new Set(['assignments.view'])});r=await t.route.POST(req({action:'start',assessmentId:ids[0]}));assert.equal(r.status,200);const attemptId=(await r.json()).id;
 t.teacher();const replacement={action:'mastery_pathway',assessmentIds:ids.slice(5),replacesPathwayId:old,policy:{version:1,levels}};r=await t.route.POST(req(replacement));assert.equal(r.status,409);assert.equal(t.sql.prepare('SELECT retired_at FROM lms_mastery_pathways WHERE id=?').get(old).retired_at,null);
 t.setAuth({userId:'student-user',linkedStaffId:null,linkedStudentId:'student',organizationWide:false,permissions:new Set(['assignments.view'])});const state=await(await t.route.POST(req({action:'runner_state',attemptId}))).json();r=await t.route.POST(req({action:'runner_finish',attemptId,expectedVersion:state.stateVersion}));assert.equal(r.status,200,await r.clone().text());
 t.teacher();r=await t.route.POST(req(replacement));assert.equal(r.status,200,await r.clone().text());const newer=(await r.json()).id;assert.equal(JSON.parse(t.sql.prepare('SELECT policy_json FROM lms_mastery_pathways WHERE id=?').get(newer).policy_json).version,2);assert.ok(t.sql.prepare('SELECT retired_at FROM lms_mastery_pathways WHERE id=?').get(old).retired_at);assert.equal(t.sql.prepare('SELECT count(*) n FROM lms_assessment_attempts WHERE id=?').get(attemptId).n,1);
 t.setAuth({userId:'student-user',linkedStaffId:null,linkedStudentId:'student',organizationWide:false,permissions:new Set(['assignments.view'])});assert.equal((await t.route.POST(req({action:'start',assessmentId:ids[0]}))).status,409);assert.equal((await t.route.POST(req({action:'start',assessmentId:ids[5]}))).status,200);t.sql.close();
});
