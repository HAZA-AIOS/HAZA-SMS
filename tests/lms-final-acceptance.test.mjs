import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,read,load,req} from './support/assessment-fixture.mjs';
const safety=load(read('lib/assessment-safety.ts'));
const progression=load(read('lib/mastery-progression.ts'));
const evidence=load(read('lib/mastery-evidence.ts'));
const pathways=load(read('lib/mastery-pathways.ts'),{'./mastery-progression':progression,'./mastery-evidence':evidence,'./assessment-safety':safety,'./assessment-builder':{}});
const badges=load(read('lib/badge-achievements.ts'),{'./mastery-pathways':pathways});
const certificates=load(read('lib/lms-certificates.ts'),{'./badge-achievements':badges});
const access=load(read('lib/achievement-access.ts'),{'./assessment-safety':safety});
const workspace=load(read('lib/learning-workspace.ts'),{'./assessment-safety':safety,'./badge-achievements':badges,'./lms-certificates':certificates});
const definitions=load(read('lib/lms-report-definitions.ts'));
const reports=load(read('lib/lms-reports.ts'),{'./lms-report-definitions':definitions});
const insightDefs=load(read('lib/assessment-insight-definitions.ts'));
const insights=load(read('lib/assessment-insights.ts'),{'./lms-reports':reports,'./mastery-evidence':evidence,'./mastery-progression':progression,'./badge-achievements':badges,'./assessment-insight-definitions':insightDefs});
const student=t=>t.setAuth({userId:'student-user',linkedStaffId:null,linkedStudentId:'student',linkedGuardianId:null,organizationWide:false,permissions:new Set(['assignments.view'])});
async function ok(response){assert.equal(response.status,200,await response.clone().text());return response.json();}
const filters={campusId:'',academicYearId:'',gradeId:'',classId:'',sectionId:'',subjectId:'',termId:''};

test('acceptance: five API-run challenges, resumed response, finalization, six badges, certificate and correction agree across roles and reports',async()=>{
 const t=setup();try{
  t.sql.exec("UPDATE lms_questions SET metadata_json='{\"topic\":\"Addition\"}' WHERE id='q'; UPDATE classes SET academic_year_id='year' WHERE organization_id='org'");
  t.teacher();const ids=[];
  for(let i=1;i<=5;i++)ids.push((await ok(await t.route.POST(req({action:'assessment',title:`Acceptance level ${i}`,campusId:'campus',academicYearId:'year',classId:'class',subjectId:'math',durationMinutes:30,maxAttempts:2,passMark:70,questionIds:['q'],assessmentType:'level_challenge',runnerEnabled:true,timerMode:'question',status:'published',showResult:true})))).id);
  const policy={version:1,levels:ids.map((_,i)=>({level:i+1,label:`Level ${i+1}`,requiredTopics:['Addition'],minimumTopicPercent:70,minimumQuestionsPerTopic:1,cooldownHours:0}))};
  const path=(await ok(await t.route.POST(req({action:'mastery_pathway',assessmentIds:ids,policy})))).id;
  const attempts=[];
  for(let i=0;i<5;i++){
   student(t);if(i<4)assert.equal((await t.route.POST(req({action:'start',assessmentId:ids[i+1]}))).status,403);
   const id=(await ok(await t.route.POST(req({action:'start',assessmentId:ids[i]})))).id;attempts.push(id);
   let state=await ok(await t.route.POST(req({action:'runner_state',attemptId:id})));
   state=await ok(await t.route.POST(req({action:'runner_open',attemptId:id,expectedVersion:state.stateVersion})));
   // Reload the authoritative state before answering, as a reconnecting runner does.
   const resumed=await ok(await t.route.POST(req({action:'runner_state',attemptId:id})));
   assert.equal(resumed.stateVersion,state.stateVersion);
   await ok(await t.route.POST(req({action:'runner_next',attemptId:id,expectedVersion:resumed.stateVersion,questionId:'q',response:{questionId:'q',answer:'4',selectedOptionIds:[]}})));
   const version=t.sql.prepare('SELECT state_version FROM lms_assessment_attempts WHERE id=?').get(id).state_version;
   const finalize={action:'mastery_finalize',id,expectedVersion:version};
   assert.equal((await t.route.PATCH(req(finalize,'PATCH'))).status,403);
   t.teacher();await ok(await t.route.PATCH(req(finalize,'PATCH')));
   assert.equal((await ok(await t.route.PATCH(req(finalize,'PATCH')))).replayed,true);
  }
  await badges.reconcileBadges(t.env.DB,'org',path,'student','teacher');
  await badges.reconcileBadges(t.env.DB,'org',path,'student','teacher');
  assert.equal(t.sql.prepare('SELECT count(*) n FROM lms_badge_awards').get().n,6);
  const certRoute=load(read('app/api/learning/certificates/route.ts'),{'cloudflare:workers':{env:t.env},'../../../../lib/authorization':{authorize:async p=>t.getAuth().permissions.has(p)?t.getAuth():null},'../../../../lib/security':{requireSameOrigin:()=>null,enforceRateLimit:async()=>true},'../../../../lib/achievement-access':access,'../../../../lib/lms-certificates':certificates});
  const issue=()=>certRoute.POST(new Request('https://school.test/api/learning/certificates',{method:'POST',body:JSON.stringify({action:'issue',pathwayId:path,studentId:'student'})}));
  student(t);assert.equal((await issue()).status,403);
  t.teacher();const cert=(await ok(await issue())).certificate;
  assert.equal((await ok(await issue())).certificate.reference,cert.reference);
  const print=()=>certRoute.GET(new Request('https://school.test/api/learning/certificates?'+new URLSearchParams({reference:cert.reference,format:'print'})));
  student(t);assert.equal((await print()).status,200);
  const own=await workspace.learningWorkspace(t.env.DB,t.getAuth());assert.ok(JSON.stringify(own).includes(cert.reference));
  t.setAuth({linkedStudentId:'peer'});assert.equal((await print()).status,404);
  t.setAuth({organizationId:'other'});assert.equal((await print()).status,404);
  t.setAuth({organizationId:'org',linkedStudentId:null,linkedGuardianId:'guardian'});
  t.sql.exec("INSERT INTO guardians(id,organization_id,first_name,primary_phone) VALUES('guardian','org','Fictional parent','TEST-NOT-A-PHONE'); INSERT INTO student_guardians(student_id,guardian_id,relationship,receives_academic) VALUES('student','guardian','Parent',1)");
  assert.equal((await print()).status,200);
  t.sql.exec("UPDATE student_guardians SET receives_academic=0 WHERE guardian_id='guardian'");
  assert.equal((await print()).status,404);
  t.setAuth({linkedGuardianId:null});t.teacher();
  t.setAuth({campuses:[{id:'campus',name:'Main'}],schoolName:'Test school'});
  let report=await insights.assessmentInsights(t.env.DB,t.getAuth(),filters,'certificates');
  assert.equal(report.rows[0].levels,5);assert.equal(report.rows[0].badges,6);assert.equal(report.rows[0].certificate,'Valid');
  const id=attempts[0],version=t.sql.prepare('SELECT state_version FROM lms_assessment_attempts WHERE id=?').get(id).state_version;
  await ok(await t.route.PATCH(req({action:'result_override',id,score:1,reason:'Acceptance fictional correction',expectedVersion:version},'PATCH')));
  assert.equal((await certificates.certificateView(t.env.DB,'org',path,'student')).status,'evidence_changed');
  assert.equal((await print()).status,409);
  report=await insights.assessmentInsights(t.env.DB,t.getAuth(),filters,'certificates');
  assert.equal(report.rows[0].levels,0);assert.equal(report.rows[0].certificate,'Evidence changed');
  student(t);const changed=await ok(await t.route.GET());assert.equal(changed.mastery[0].levels[1].unlocked,false);
  assert.equal((await t.route.POST(req({action:'start',assessmentId:ids[4]}))).status,403);
 }finally{t.sql.close();}
});
