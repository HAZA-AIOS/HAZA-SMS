import assert from 'node:assert/strict';
import test from 'node:test';
import {setup,req,start,submit} from './support/assessment-fixture.mjs';

test('correction is scoped, bounded, versioned and creates an audit history',async()=>{
 const t=setup(),id=await start(t);await submit(t,id);t.teacher();
 const attempt=(await(await t.route.GET()).json()).attempts.find(x=>x.id===id);
 assert.equal(attempt.maxScore,2);
 const update=(score,reason,version=attempt.state_version)=>t.route.PATCH(req({action:'result_override',id,score,reason,expectedVersion:version},'PATCH'));
 assert.equal((await update(3,'Incorrect marking')).status,400);
 assert.equal((await update(1,'no')).status,400);
 assert.equal((await update(1,'Incorrect marking')).status,200);
 assert.equal((await update(0,'Stale update')).status,409);
 const record=t.sql.prepare('SELECT total_score,auto_score,percentage FROM lms_assessment_attempts WHERE id=?').get(id);
 assert.deepEqual({...record},{total_score:1,auto_score:2,percentage:50});
 const history=await(await t.route.GET(new Request(`https://school.test/api/learning/assessments?resultHistoryId=${id}`))).json();
 assert.equal(history.history.length,1);assert.equal(JSON.parse(history.history[0].metadata_json).previousScore,2);
 t.setAuth({linkedStaffId:null,linkedStudentId:'student',permissions:new Set(['assignments.view'])});
 assert.equal((await t.route.GET(new Request(`https://school.test/api/learning/assessments?resultHistoryId=${id}`))).status,403);
 assert.equal((await(await t.route.GET()).json()).attempts[0].percentage,null);
 t.sql.exec("UPDATE lms_assessments SET show_result=1 WHERE id='test'");assert.equal((await(await t.route.GET()).json()).attempts[0].percentage,50);
 t.sql.close();
});

test('result export is scoped to staff and neutralizes spreadsheet formulas',async()=>{
 const t=setup(),id=await start(t);await submit(t,id);const url='https://school.test/api/learning/assessments?exportResults=csv';
 assert.equal((await t.route.GET(new Request(url))).status,403);
 t.sql.prepare('UPDATE students SET first_name=? WHERE id=?').run('=2+2','student');t.teacher();
 const response=await t.route.GET(new Request(url));assert.equal(response.status,200);const body=await response.text();assert.match(body,/"'=2\+2/);assert.match(body,/Assessment,Attempt,Status/);t.sql.close();
});

test('regrading an already graded attempt requires current version and reason',async()=>{
 const t=setup(),id=await start(t);await submit(t,id);t.teacher();
 const version=(await(await t.route.GET()).json()).attempts[0].state_version;
 assert.equal((await t.route.PATCH(req({action:'review',id,scores:[]},'PATCH'))).status,409);
 assert.equal((await t.route.PATCH(req({action:'review',id,scores:[],expectedVersion:version,reason:'Corrected marking'},'PATCH'))).status,200);
 assert.equal((await t.route.PATCH(req({action:'review',id,scores:[],expectedVersion:version,reason:'Another correction'},'PATCH'))).status,409);t.sql.close();
});

test('competing corrections produce one result and one audit event',async()=>{
 const t=setup(),id=await start(t);await submit(t,id);t.teacher();const version=(await(await t.route.GET()).json()).attempts[0].state_version;
 const change=score=>t.route.PATCH(req({action:'result_override',id,score,reason:'Moderation correction',expectedVersion:version},'PATCH'));
 const responses=await Promise.all([change(1),change(0)]);assert.deepEqual(responses.map(x=>x.status).sort(),[200,409]);
 assert.equal(t.sql.prepare("SELECT count(*) n FROM audit_logs WHERE action='learning.assessment.result.override'").get().n,1);t.sql.close();
});

test('other teachers and learners cannot correct assessment results',async()=>{
 const t=setup(),id=await start(t);await submit(t,id);
 const change=()=>t.route.PATCH(req({action:'result_override',id,score:0,reason:'Corrected result',expectedVersion:1},'PATCH'));
 assert.equal((await change()).status,403);t.teacher();t.setAuth({linkedStaffId:'unassigned'});assert.equal((await change()).status,404);
 assert.equal(t.sql.prepare('SELECT total_score FROM lms_assessment_attempts WHERE id=?').get(id).total_score,2);t.sql.close();
});

test('release controls preserve attempts and reveal or hide corrected scores for linked family',async()=>{
 const t=setup(),id=await start(t);await submit(t,id);t.sql.exec("INSERT INTO guardians(id,organization_id,first_name,primary_phone) VALUES('guardian','org','Parent','123'); INSERT INTO student_guardians(student_id,guardian_id,relationship,receives_academic) VALUES('student','guardian','Parent',1)");
 t.teacher();let x=(await(await t.route.GET()).json()).assessments.find(x=>x.id==='test');
 let r=await t.route.PATCH(req({action:'assessment_status',id:'test',expectedRevision:x.revision_no,status:'published',showResult:true},'PATCH'));assert.equal(r.status,200);
 t.setAuth({linkedStaffId:null,linkedGuardianId:'guardian',permissions:new Set(['assignments.view'])});assert.equal((await(await t.route.GET()).json()).attempts[0].percentage,100);
 t.teacher();x=(await(await t.route.GET()).json()).assessments.find(x=>x.id==='test');r=await t.route.PATCH(req({action:'assessment_status',id:'test',expectedRevision:x.revision_no,status:'published',showResult:false},'PATCH'));assert.equal(r.status,200);
 t.setAuth({linkedStaffId:null,linkedGuardianId:'guardian',permissions:new Set(['assignments.view'])});assert.equal((await(await t.route.GET()).json()).attempts[0].percentage,null);assert.equal(t.sql.prepare('SELECT count(*) n FROM lms_assessment_attempts').get().n,1);t.sql.close();
});

test('gradebook denies unpublished activity grades to learners and does not expose parent-wide records',async()=>{
 const {load,read}=await import('./support/assessment-fixture.mjs');const t=setup();
 const api=load(read('app/api/learning/gradebook/route.ts'),{'../../../../lib/teaching-scope':load(read('lib/teaching-scope.ts')),'cloudflare:workers':{env:t.env},'../../../../lib/authorization':{authorize:async()=>t.getAuth(),canAccessCampus:()=>true},'../../../../lib/security':{requireSameOrigin:()=>null,enforceRateLimit:async()=>true,safeMetadata:JSON.stringify}});
 t.sql.exec("INSERT INTO assignments(id,organization_id,campus_id,academic_year_id,class_id,subject_id,title,assigned_on,created_by,max_points,status,is_template) VALUES('activity','org','campus','year','class','math','Task','2026-01-01','teacher',10,'published',0); INSERT INTO assignment_submissions(id,organization_id,assignment_id,student_id,status) VALUES('sub','org','activity','student','submitted'); INSERT INTO lms_gradebook_entries(id,organization_id,assignment_id,student_id,submission_id,raw_score,percentage,status) VALUES('entry','org','activity','student','sub',8,80,'graded')");
 const get=()=>api.GET(new Request('https://school.test/api/learning/gradebook'));let response=await(await get()).json();assert.equal(response.entries.length,0);assert.equal(response.scores.length,0);
 t.sql.exec("UPDATE lms_gradebook_entries SET status='published' WHERE id='entry'");response=await(await get()).json();assert.equal(response.entries.length,1);
 t.setAuth({linkedStudentId:null,linkedGuardianId:'guardian'});response=await(await get()).json();assert.deepEqual(response.entries,[]);assert.deepEqual(response.activities,[]);t.sql.close();
});
