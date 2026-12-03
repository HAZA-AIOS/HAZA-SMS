import {register,sampleIdentity,request,reportDeps} from './support/report-print-fixture.mjs';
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

const definitions=load(read('lib/lms-report-definitions.ts'));
const reports=load(read('lib/lms-reports.ts'),{'./lms-report-definitions':definitions});
const insightDefinitions=load(read('lib/assessment-insight-definitions.ts'));
const insights=load(read('lib/assessment-insights.ts'),{'./lms-reports':reports,'./mastery-evidence':evidence,'./mastery-progression':progression,'./badge-achievements':badges,'./assessment-insight-definitions':insightDefinitions});
const filters={campusId:'',academicYearId:'',gradeId:'',classId:'',sectionId:'',subjectId:'',termId:''};
function reportFixture(){const t=fixture();seed(t);t.sql.exec("UPDATE classes SET academic_year_id='year' WHERE organization_id='org'; UPDATE lms_assessment_attempts SET percentage=100");t.teacher();t.setAuth({campuses:[{id:'campus',name:'Main'}],schoolName:'The Mentor School',permissions:new Set(['learning.view','assignments.view','lms.plan','assignments.manage','lms.review'])});return t;}
test('assessment completion uses distinct learners, frozen scores and scoped active roster',async()=>{
 const t=reportFixture(),d=await insights.assessmentInsights(t.env.DB,t.getAuth(),filters,'assessments');
 const r=d.rows.find(r=>r.assessment==='Level 1');assert.equal(r.assigned,1);assert.equal(r.submitted,1);assert.equal(r.attempts,1);assert.equal(r.average,100);
 assert.ok(d.rows.every(r=>r.class_name==='Grade 6'));assert.equal(d.summary.released_attempts,5);
 t.sql.exec("UPDATE lms_assessments SET show_result=0 WHERE id='level1'");
 const hidden=await insights.assessmentInsights(t.env.DB,t.getAuth(),filters,'assessments');assert.equal(hidden.rows.find(r=>r.assessment==='Level 1').average,null);
 t.sql.close();
});
test('topics use only valid latest question evidence and exclude total-only corrections',async()=>{
 const t=reportFixture();let d=await insights.assessmentInsights(t.env.DB,t.getAuth(),filters,'topics');
 assert.equal(d.rows.length,1);assert.equal(d.rows[0].topic,'Addition');assert.equal(d.rows[0].questions,5);assert.equal(d.rows[0].learners,1);assert.equal(d.rows[0].percentage,100);
 t.sql.exec("UPDATE lms_assessment_attempts SET total_score=1,percentage=50,state_version=2 WHERE id='a1'");
 d=await insights.assessmentInsights(t.env.DB,t.getAuth(),filters,'topics');assert.equal(d.rows[0].questions,4);assert.equal(d.summary.excluded_latest_question_attempts,1);
 assert.ok(!JSON.stringify(d).includes('snapshot_json'));assert.ok(!JSON.stringify(d).includes('auto_score'));t.sql.close();
});
test('mastery and certificate reports recompute correction and revocation status',async()=>{
 const t=reportFixture();await reconcileBadges(t.env.DB,'org','path','student','teacher');await certificates.issueCertificate(t.env.DB,'org','path','student','teacher');
 let d=await insights.assessmentInsights(t.env.DB,t.getAuth(),filters,'mastery');assert.equal(d.rows[0].levels,5);assert.equal(d.rows[0].badges,6);assert.equal(d.rows[0].certificate,'Valid');
 t.sql.exec("UPDATE lms_assessment_attempts SET state_version=2 WHERE id='a1'");
 d=await insights.assessmentInsights(t.env.DB,t.getAuth(),filters,'certificates');assert.equal(d.rows[0].levels,0);assert.equal(d.rows[0].certificate,'Evidence changed');
 t.sql.exec("UPDATE lms_certificates SET revoked_at=1000");d=await insights.assessmentInsights(t.env.DB,t.getAuth(),filters,'certificates');assert.equal(d.rows[0].certificate,'Revoked');t.sql.close();
});
test('teacher, campus, subject, tenant and term boundaries hold for evidence reports',async()=>{
 const t=reportFixture();
 let d=await insights.assessmentInsights(t.env.DB,t.getAuth(),{...filters,classId:'wrong'},'topics');assert.equal(d.rows.length,0);
 d=await insights.assessmentInsights(t.env.DB,t.getAuth(),filters,'topics',{starts_on:'2026-10-01',ends_on:'2026-10-31'});assert.equal(d.rows.length,0);
 t.setAuth({linkedStaffId:'unassigned'});d=await insights.assessmentInsights(t.env.DB,t.getAuth(),filters,'assessments');assert.equal(d.rows.length,0);
 t.setAuth({linkedStaffId:'staff',allowedCampusIds:new Set()});d=await insights.assessmentInsights(t.env.DB,t.getAuth(),filters,'mastery');assert.equal(d.rows.length,0);
 t.setAuth({organizationId:'other',allowedCampusIds:new Set(['foreign'])});d=await insights.assessmentInsights(t.env.DB,t.getAuth(),filters,'assessments');assert.equal(d.rows.length,0);t.sql.close();
});
test('AI handoff is aggregate-only; CSV and print escape content',()=>{
 const seed=insights.insightTeachingSeed('support',{report_rows:2,student:'SECRET NAME',reference:'SECRET REF',topic:'SECRET TOPIC',released_attempts:3});
 assert.ok(!JSON.stringify(seed).includes('SECRET'));assert.ok(seed.context.includes('released attempts: 3'));
 const csv=insights.insightCsv('support',[{student:'  =HYPERLINK("bad")'}]);assert.ok(csv.includes("'  =HYPERLINK"));
 const definition=insights.insightDefinitions['support'];const html=register.registerReport(request,sampleIdentity,definition.title,Object.entries(definition.columns),[{student:'<script>bad</script>'}],[],true);assert.ok(!html.includes('<script>bad'));assert.ok(html.includes('&lt;script&gt;'));assert.ok(html.includes('fileId=test-logo'));
});
function route(t,limit=true){return load(read('app/api/learning/evidence-reports/route.ts'),{
 ...reportDeps('../../../../lib/'),'../../../../lib/lms-reports':reports,'cloudflare:workers':{env:t.env},'../../../../lib/authorization':{authorize:async p=>t.getAuth().permissions.has(p)?t.getAuth():null,canAccessCampus:(a,c)=>a.organizationWide||a.allowedCampusIds.has(c)},
 '../../../../lib/security':{enforceRateLimit:async()=>limit,safeMetadata:JSON.stringify},'../../../../lib/lms-report-definitions':definitions,'../../../../lib/assessment-insights':insights
});}
test('report API protects identities, permissions, threshold, term and exports; audits omit data',async()=>{
 const t=reportFixture(),api=route(t),get=q=>api.GET(new Request('https://school.test/api/learning/evidence-reports?'+q));
 let r=await get('report=topics');assert.equal(r.status,200,await r.clone().text());assert.equal(r.headers.get('cache-control'),'private, no-store');assert.equal((await r.json()).canDraft,true);
 r=await get('report=topics&format=csv');assert.equal(r.status,200);assert.ok((await r.text()).includes('Addition'));
 assert.equal((await get('report=mastery&termId=term')).status,400);assert.equal((await get('threshold=101')).status,400);
 assert.equal((await get('campusId=foreign')).status,403);
 const audit=t.sql.prepare("SELECT metadata_json FROM audit_logs WHERE entity_type='lms_evidence_report'").all();assert.ok(audit.length);assert.ok(!JSON.stringify(audit).includes('Fictional'));assert.ok(!JSON.stringify(audit).includes('Addition'));
 t.setAuth({linkedStudentId:'student'});assert.equal((await get('')).status,403);
 t.setAuth({linkedStudentId:null,linkedGuardianId:'guardian'});assert.equal((await get('')).status,403);
 t.setAuth({linkedGuardianId:null,permissions:new Set(['learning.view','assignments.view'])});assert.equal((await get('')).status,403);
 t.sql.close();
});
test('individual delivery and retakes preserve distinct completion, latest topic evidence and best-score summaries',async()=>{
 const t=reportFixture();
 t.sql.exec("INSERT INTO learning_objectives(id,organization_id,framework_id,grade_level_id,subject_id,code,title,created_by) VALUES('objective','org','framework','grade','math','ADD','Add whole numbers','teacher'); INSERT INTO lms_assessments(id,organization_id,campus_id,academic_year_id,class_id,subject_id,title,status,show_result,published_version,assignment_mode) VALUES('individual','org','campus','year','class','math','Individual challenge','published',1,1,'students'); INSERT INTO lms_assessment_assignments(organization_id,assessment_id,student_id) VALUES('org','individual','peer')");
 let d=await insights.assessmentInsights(t.env.DB,t.getAuth(),filters,'assessments');assert.ok(!d.rows.some(r=>r.assessment==='Individual challenge'));
 t.sql.exec("INSERT INTO lms_assessment_assignments(organization_id,assessment_id,student_id) VALUES('org','individual','student')");
 const snap=JSON.stringify({legacy:false,assessment:{pass_mark:60},questions:[{id:'q',question_type:'short_answer',awarded_points:2,metadata_json:JSON.stringify({topic:'Numbers',objectiveId:'objective'})}]});
 for(const [id,no,score] of [['retake1',1,2],['retake2',2,1]]){
  t.sql.prepare("INSERT INTO lms_assessment_attempts(id,organization_id,assessment_id,student_id,attempt_no,started_at,submitted_at,status,state_version,snapshot_json,total_score,percentage) VALUES(?,'org','individual','student',?,100,?,'graded',1,?,?,?)").run(id,no,no*1000,snap,score,score*50);
  t.sql.prepare("INSERT INTO lms_assessment_responses(id,organization_id,attempt_id,question_id,auto_score) VALUES(?,'org',?,'q',?)").run(id+'r',id,score);
 }
 d=await insights.assessmentInsights(t.env.DB,t.getAuth(),filters,'assessments');
 const row=d.rows.find(r=>r.assessment==='Individual challenge');assert.equal(row.assigned,1);assert.equal(row.submitted,1);assert.equal(row.attempts,2);assert.equal(row.average,100);
 d=await insights.assessmentInsights(t.env.DB,t.getAuth(),filters,'objectives');assert.equal(d.rows[0].objective,'Add whole numbers');assert.equal(d.rows[0].questions,1);assert.equal(d.rows[0].percentage,50);
 d=await insights.assessmentInsights(t.env.DB,t.getAuth(),filters,'support');assert.equal(d.rows[0].below,1);assert.equal(d.rows[0].average,91.7);
 t.sql.close();
});
test('mastery report retains archived challenge evidence and refuses oversized cohorts',async()=>{
 const t=reportFixture();t.sql.exec("UPDATE lms_assessments SET status='archived' WHERE id='level1'");
 let d=await insights.assessmentInsights(t.env.DB,t.getAuth(),filters,'mastery');assert.equal(d.rows[0].levels,5);
 const fake={prepare:()=>({bind(){return this},async first(){return {n:5001}}})};
 await assert.rejects(insights.assessmentInsights(fake,t.getAuth(),filters,'assessments'),insights.InsightLimit);
 t.sql.close();
});
