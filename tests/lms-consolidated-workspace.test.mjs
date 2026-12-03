import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,read,load} from './support/assessment-fixture.mjs';
const progression=load(read('lib/mastery-progression.ts'));
const evidence=load(read('lib/mastery-evidence.ts'));
const safety=load(read('lib/assessment-safety.ts'));
const pathways=load(read('lib/mastery-pathways.ts'),{'./mastery-progression':progression,'./mastery-evidence':evidence,'./assessment-safety':safety,'./assessment-builder':{}});

const {badgeView,reconcileBadges}=load(read('lib/badge-achievements.ts'),{'./mastery-pathways':pathways});
function fixture(){
 const t=setup(),policy={version:1,levels:Array.from({length:5},(_,i)=>({level:i+1,label:`Level ${i+1}`,requiredTopics:['Addition'],minimumTopicPercent:70,minimumQuestionsPerTopic:1,cooldownHours:24}))};
 t.sql.prepare("INSERT INTO lms_mastery_pathways(id,organization_id,campus_id,academic_year_id,class_id,subject_id,policy_json,created_at) VALUES('path','org','campus','year','class','math',?,1)").run(JSON.stringify(policy));
 for(let i=1;i<=5;i++){
  t.sql.prepare("INSERT INTO lms_assessments(id,organization_id,campus_id,academic_year_id,class_id,subject_id,title,status,duration_minutes,max_attempts,show_result,published_version) VALUES(?,'org','campus','year','class','math',?,'published',30,3,1,1)").run(`level${i}`,`Level ${i}`);
  t.sql.prepare("INSERT INTO lms_mastery_pathway_assessments(organization_id,pathway_id,assessment_id,level,published_version) VALUES('org','path',?,?,1)").run(`level${i}`,i);
 }
 return t;
}

function seed(t){
 const snap=JSON.stringify({legacy:false,questions:[{id:'q',question_type:'short_answer',awarded_points:2,metadata_json:JSON.stringify({topic:'Addition'})}]});
 for(let i=1;i<=5;i++){
 t.sql.prepare("INSERT INTO lms_assessment_attempts(id,organization_id,assessment_id,student_id,started_at,submitted_at,status,state_version,snapshot_json,total_score) VALUES(?,'org',?,'student',100,200,'graded',1,?,2)").run('a'+i,'level'+i,snap);
 t.sql.prepare("INSERT INTO lms_assessment_responses(id,organization_id,attempt_id,question_id,auto_score) VALUES(?,'org',?,'q',2)").run('r'+i,'a'+i);
 t.sql.prepare("INSERT INTO lms_mastery_finalizations(organization_id,attempt_id,attempt_version,finalized_at) VALUES('org',?,1,201)").run('a'+i);
 }
}

const badges=load(read('lib/badge-achievements.ts'),{'./mastery-pathways':pathways});
const certificates=load(read('lib/lms-certificates.ts'),{'./badge-achievements':badges});
const access=load(read('lib/achievement-access.ts'),{'./assessment-safety':safety});

const workspace=load(read('lib/learning-workspace.ts'),{'./assessment-safety':safety,'./badge-achievements':badges,'./lms-certificates':certificates});
function workFixture(){
 const t=fixture();seed(t);
 t.setAuth({permissions:new Set(['learning.view','assignments.view'])});
 const add=(id,title,status='published',target=null)=>t.sql.prepare("INSERT INTO assignments(id,organization_id,campus_id,academic_year_id,class_id,subject_id,title,instructions,assigned_on,status,created_by,target_student_id,due_at) VALUES(?,'org','campus','year','class','math',?,'Authorized instructions','2026-10-30',?,'teacher',?,1)").run(id,title,status,target);
 add('work','Visible work');add('draft','SECRET DRAFT','draft');add('individual','SECRET INDIVIDUAL','published','peer');
 add('target','SECRET TARGET');
 t.sql.exec("INSERT INTO assignment_targets(id,organization_id,assignment_id,campus_id,class_id,student_id) VALUES('target-row','org','target','campus','class','peer')");
 t.sql.exec("INSERT INTO assignment_submissions(id,organization_id,assignment_id,student_id,status,attempt_no,private_note,score) VALUES('sub-own','org','work','student','submitted',1,'SECRET NOTE',80),('sub-peer','org','work','peer','submitted',1,'OTHER NOTE',90)");
 return t;
}
test('student overview scopes activities and results, ignores another student parameter and does not mutate',async()=>{
 const t=workFixture();t.sql.exec("UPDATE lms_assessments SET show_result=0 WHERE id='level1'");
 const before=t.sql.prepare('SELECT total_changes() n').get().n;
 const d=await workspace.learningWorkspace(t.env.DB,t.getAuth(),{studentId:'peer'});
 assert.equal(d.selectedStudentId,'student');assert.equal(d.activityCount,1);
 assert.equal(d.activities[0].title,'Visible work');assert.equal(d.count.pendingActivities,0);
 assert.equal(d.count.releasedResults,4);assert.equal(d.attempts.find(a=>a.assessmentId==='level1').percentage,null);
 const encoded=JSON.stringify(d);for(const secret of ['SECRET DRAFT','SECRET INDIVIDUAL','SECRET TARGET','SECRET NOTE','snapshot_json','answer_text','correct_answer'])assert.ok(!encoded.includes(secret),secret);
 assert.equal(t.sql.prepare('SELECT total_changes() n').get().n,before);
 t.sql.close();
});
test('teacher and manager counts honor teaching scope, active campus and combined filters',async()=>{
 const t=workFixture();t.teacher();t.setAuth({permissions:new Set(['learning.view','assignments.view','assignments.manage','lms.review'])});
 t.sql.exec("UPDATE lms_assessment_attempts SET status='submitted' WHERE id='a1'");
 let d=await workspace.learningWorkspace(t.env.DB,t.getAuth());
 assert.equal(d.count.marking,1);assert.equal(d.count.learners,1);assert.ok(!d.learners.some(s=>s.id==='peer'));
 d=await workspace.learningWorkspace(t.env.DB,t.getAuth(),{classId:'wrong'});assert.equal(d.count.assessments,0);assert.equal(d.count.learners,0);
 t.setAuth({linkedStaffId:'unassigned'});d=await workspace.learningWorkspace(t.env.DB,t.getAuth());assert.equal(d.count.assessments,0);assert.equal(d.activityCount,0);
 t.admin();d=await workspace.learningWorkspace(t.env.DB,t.getAuth(),{campusId:'campus2'});assert.equal(d.count.assessments,0);
 await assert.rejects(workspace.learningWorkspace(t.env.DB,t.getAuth(),{studentId:'outsider'}));
 t.sql.close();
});
test('academic guardians can switch only linked active children and cannot see private notes',async()=>{
 const t=workFixture();
 t.sql.exec("INSERT INTO guardians(id,organization_id,first_name,primary_phone,status) VALUES('g','org','Parent','000','active'); INSERT INTO student_guardians(student_id,guardian_id,relationship,receives_academic) VALUES('student','g','parent',1),('peer','g','parent',0)");
 t.setAuth({linkedStudentId:null,linkedGuardianId:'g'});
 let d=await workspace.learningWorkspace(t.env.DB,t.getAuth());assert.equal(d.selectedStudentId,'student');assert.equal(d.learners.length,1);
 await assert.rejects(workspace.learningWorkspace(t.env.DB,t.getAuth(),{studentId:'peer'}));
 t.sql.exec("UPDATE student_guardians SET receives_academic=1 WHERE student_id='peer'");
 d=await workspace.learningWorkspace(t.env.DB,t.getAuth(),{studentId:'peer'});assert.equal(d.selectedStudentId,'peer');assert.equal(d.activityCount,0);
 t.sql.exec("UPDATE guardians SET status='inactive' WHERE id='g'");
 d=await workspace.learningWorkspace(t.env.DB,t.getAuth());assert.equal(d.learners.length,0);assert.equal(d.count.assessments,0);
 t.sql.close();
});
function submissionAPI(t){return load(read('app/api/learning/submissions/route.ts'),{
 'cloudflare:workers':{env:t.env},'../../../../lib/authorization':{authorize:async p=>t.getAuth().permissions.has(p)?t.getAuth():null,canAccessCampus:(a,c)=>a.organizationWide||a.allowedCampusIds.has(c)},
 '../../../../lib/security':{requireSameOrigin:()=>null,enforceRateLimit:async()=>true,safeMetadata:JSON.stringify},
 '../../../../lib/learning-workspace':workspace,'../../../../lib/assessment-safety':safety
});}
test('submission destination strips private fields, classmates and unpublished marks; parent writes denied',async()=>{
 const t=workFixture(),api=submissionAPI(t);
 const result=await api.GET();assert.equal(result.status,200);
 const d=await result.json();assert.equal(d.submissions.length,1);assert.equal(d.submissions[0].score,null);
 assert.ok(!JSON.stringify(d).includes('SECRET NOTE'));assert.ok(!JSON.stringify(d).includes('OTHER NOTE'));
 assert.ok(d.roster.every(r=>r.student_id==='student'));
 t.setAuth({linkedStudentId:null,linkedGuardianId:'g'});
 const response=await api.POST(new Request('https://school.test/api/learning/submissions',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'comment',submissionId:'sub-own',body:'Should not write'})}));
 assert.equal(response.status,403);t.sql.close();
});
test('workspace endpoint requires permission and rejects overlong filters',async()=>{
 const t=workFixture(),api=load(read('app/api/learning/workspace/route.ts'),{'cloudflare:workers':{env:t.env},'../../../../lib/authorization':{authorize:async p=>t.getAuth().permissions.has(p)?t.getAuth():null},'../../../../lib/learning-workspace':workspace});
 assert.equal((await api.GET(new Request('https://school.test/api/learning/workspace?classId='+('x'.repeat(81))))).status,400);
 const r=await api.GET(new Request('https://school.test/api/learning/workspace'));assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store');
 t.setAuth({permissions:new Set()});assert.equal((await api.GET(new Request('https://school.test/api/learning/workspace'))).status,403);
 t.sql.close();
});

test('overview achievements follow current evidence and school progress visibility settings',async()=>{
 const t=workFixture();await reconcileBadges(t.env.DB,'org','path','student','teacher');
 await certificates.issueCertificate(t.env.DB,'org','path','student','teacher');
 let d=await workspace.learningWorkspace(t.env.DB,t.getAuth());
 assert.equal(d.pathways[0].completed,5);assert.equal(d.pathways[0].badges,6);assert.equal(d.pathways[0].certificate.status,'valid');
 t.sql.exec("UPDATE lms_assessment_attempts SET state_version=2 WHERE id='a1'");
 d=await workspace.learningWorkspace(t.env.DB,t.getAuth());assert.equal(d.pathways[0].completed,0);assert.equal(d.pathways[0].certificate.status,'evidence_changed');
 t.sql.exec("INSERT INTO lms_settings(id,organization_id,show_student_progress) VALUES('settings','org',0)");
 d=await workspace.learningWorkspace(t.env.DB,t.getAuth());assert.equal(d.progressVisible,false);assert.equal(d.pathways.length,0);
 t.sql.close();
});

test('Learning bootstrap no longer ships broad record feeds or draft instructions',async()=>{
 const t=workFixture();t.setAuth({campuses:[{id:'campus',name:'Main',isMain:1}]});
 const api=load(read('app/api/learning/route.ts'),{'../../../lib/demo-school':load(read('lib/demo-school.ts')),'cloudflare:workers':{env:t.env},'../../../lib/authorization':{authorize:async()=>t.getAuth(),canAccessCampus:(a,c)=>a.organizationWide||a.allowedCampusIds.has(c)},'../../../lib/security':{requireSameOrigin:()=>null,enforceRateLimit:async()=>true,safeMetadata:JSON.stringify},'../../../lib/resource-content':load(read('lib/resource-content.ts'))});
 assert.equal((await api.GET()).status,403);t.teacher();
 const r=await api.GET();assert.equal(r.status,200);
 const d=await r.json();assert.deepEqual(d.resources,[]);assert.deepEqual(d.timeline,[]);assert.deepEqual(d.queue,[]);
 assert.ok(!JSON.stringify(d).includes('SECRET DRAFT'));assert.equal(d.workspaceKey,'org:teacher:campus');
 t.sql.close();
});
