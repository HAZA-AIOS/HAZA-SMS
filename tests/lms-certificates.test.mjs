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
function api(t){return load(read('app/api/learning/certificates/route.ts'),{
 'cloudflare:workers':{env:t.env},'../../../../lib/authorization':{authorize:async p=>t.getAuth().permissions.has(p)?t.getAuth():null},
 '../../../../lib/security':{requireSameOrigin:()=>null,enforceRateLimit:async()=>true},
 '../../../../lib/achievement-access':access,'../../../../lib/lms-certificates':certificates
});}
const post=(studentId='student',action='issue',extra={})=>new Request('https://school.test/api/learning/certificates',{method:'POST',body:JSON.stringify({action,pathwayId:'path',studentId,...extra})});
const get=(reference,print=false)=>new Request('https://school.test/api/learning/certificates?'+new URLSearchParams({reference,...print?{format:'print'}:{}}));
test('five finalized levels and six recorded badges required; parallel issuance is idempotent',async()=>{
 const t=fixture();seed(t);
 await assert.rejects(certificates.issueCertificate(t.env.DB,'org','path','student','teacher'));
 await reconcileBadges(t.env.DB,'org','path','student','teacher');
 const [a,b]=await Promise.all([certificates.issueCertificate(t.env.DB,'org','path','student','teacher'),certificates.issueCertificate(t.env.DB,'org','path','student','teacher')]);
 assert.equal(a.reference,b.reference);assert.equal(a.status,'valid');
 assert.equal(t.sql.prepare('SELECT count(*) n FROM lms_certificates').get().n,1);
 assert.equal(t.sql.prepare('SELECT count(*) n FROM lms_certificate_events').get().n,1);
 assert.throws(()=>t.sql.exec("UPDATE lms_certificates SET snapshot_json='{}'"),/immutable/);
 t.sql.close();
});
test('certificate validity follows corrected results; printing is blocked until eligible again',async()=>{
 const t=fixture();seed(t);await reconcileBadges(t.env.DB,'org','path','student','teacher');
 const c=await certificates.issueCertificate(t.env.DB,'org','path','student','teacher'),r=api(t);
 assert.equal((await r.GET(get(c.reference,true))).status,200);
 const verify=await r.GET(new Request('https://school.test/api/learning/certificates?'+new URLSearchParams({reference:c.reference,format:'verify'})));
 assert.equal(verify.status,200);assert.ok((await verify.text()).includes('Valid certificate'));
 t.sql.exec("UPDATE lms_assessment_attempts SET state_version=2 WHERE id='a1'");
 assert.equal((await certificates.certificateView(t.env.DB,'org','path','student')).status,'evidence_changed');
 assert.equal((await r.GET(get(c.reference,true))).status,409);
 t.sql.exec("UPDATE lms_mastery_finalizations SET attempt_version=2 WHERE attempt_id='a1'");
 assert.equal((await certificates.certificateView(t.env.DB,'org','path','student')).status,'valid');
 assert.equal((await certificates.certificateView(t.env.DB,'org','path','student')).reference,c.reference);
 t.sql.close();
});
test('API isolates tenants and learners, restricts issuing and revoking, retains permanent revocation',async()=>{
 const t=fixture();seed(t);await reconcileBadges(t.env.DB,'org','path','student','teacher');const r=api(t);
 assert.equal((await r.POST(post())).status,403);
 t.teacher();assert.equal((await r.POST(post('peer'))).status,404);
 const issue=await r.POST(post());assert.equal(issue.status,200,await issue.clone().text());
 const ref=(await issue.json()).certificate.reference;
 assert.equal((await r.POST(post('student','revoke',{reason:'Formal review decision'}))).status,403);
 t.admin();assert.equal((await r.POST(post('student','revoke',{reason:'short'}))).status,400);
 assert.equal((await r.POST(post('student','revoke',{reason:'Formal review decision'}))).status,200);
 await r.POST(post('student','revoke',{reason:'Formal review decision'}));
 assert.equal(t.sql.prepare("SELECT count(*) n FROM lms_certificate_events WHERE action='revoked'").get().n,1);
 assert.equal((await r.GET(get(ref,true))).status,409);
 assert.equal((await r.POST(post())).status,409);
 t.setAuth({organizationId:'other'});assert.equal((await r.GET(get(ref))).status,404);
 t.setAuth({organizationId:'org',organizationWide:false,linkedStaffId:null,linkedStudentId:'peer'});
 assert.equal((await r.GET(get(ref))).status,404);
 t.sql.close();
});
test('retirement prevents new issuance; revoked completion badge blocks certification',async()=>{
 const t=fixture();seed(t);await reconcileBadges(t.env.DB,'org','path','student','teacher');
 t.sql.exec("UPDATE lms_badge_awards SET status='revoked' WHERE badge_key='pathway_complete'");
 await assert.rejects(certificates.issueCertificate(t.env.DB,'org','path','student','teacher'));
 t.sql.exec("UPDATE lms_badge_awards SET status='active'; UPDATE lms_mastery_pathways SET retired_at=100 WHERE id='path'");
 await assert.rejects(certificates.issueCertificate(t.env.DB,'org','path','student','teacher'));
 t.sql.close();
});
test('print output escapes names and references and uses original TMS logo on A4 portrait',()=>{
 const html=certificates.renderCertificate({reference:'LMS-<script>',issued_at:1000,snapshot_json:JSON.stringify({school:'The Mentor School',learner:'<script>alert(1)</script>',subject:'Math',campus:'Main',className:'Grade 6',academicYear:'2026',policyVersion:1})},'https://school.test/check?a=1&b=2');
 assert.ok(html.includes('دی منٹور سکول'));assert.ok(html.includes('/tms-original-logo-transparent.png'));
 assert.ok(html.includes('A4 portrait'));assert.ok(html.includes('&lt;script&gt;'));assert.ok(!html.includes('<script>'));
 assert.ok(html.includes('a=1&amp;b=2'));
});
