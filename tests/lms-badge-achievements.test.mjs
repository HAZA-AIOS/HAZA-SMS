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
test('concurrent checks create six unique awards and six earned events',async()=>{
 const t=fixture();seed(t);
 await Promise.all([reconcileBadges(t.env.DB,'org','path','student','teacher'),reconcileBadges(t.env.DB,'org','path','student','teacher')]);
 await reconcileBadges(t.env.DB,'org','path','student','teacher');
 assert.equal(t.sql.prepare('SELECT count(*) n FROM lms_badge_awards').get().n,6);
 assert.equal(t.sql.prepare('SELECT count(*) n FROM lms_badge_events').get().n,6);
 assert.ok((await badgeView(t.env.DB,'org','path','student')).badges.every(b=>b.status==='earned'));
 assert.ok((await badgeView(t.env.DB,'org','path','peer')).badges.every(b=>b.status==='locked'));
 t.sql.close();
});
test('corrections invalidate immediately, reconciliation retains history and restoration dates',async()=>{
 const t=fixture();seed(t);await reconcileBadges(t.env.DB,'org','path','student','teacher');
 const date=t.sql.prepare("SELECT first_earned_at FROM lms_badge_awards WHERE badge_key='level_1'").get().first_earned_at;
 t.sql.exec("UPDATE lms_assessment_attempts SET state_version=2 WHERE id='a1'");
 assert.ok((await badgeView(t.env.DB,'org','path','student')).badges.every(b=>b.status==='ineligible'));
 await reconcileBadges(t.env.DB,'org','path','student','teacher');
 assert.equal(t.sql.prepare("SELECT count(*) n FROM lms_badge_events WHERE action='ineligible'").get().n,6);
 t.sql.exec("UPDATE lms_mastery_finalizations SET attempt_version=2 WHERE attempt_id='a1'");
 await reconcileBadges(t.env.DB,'org','path','student','teacher');
 assert.equal(t.sql.prepare("SELECT count(*) n FROM lms_badge_events WHERE action='restored'").get().n,6);
 assert.equal(t.sql.prepare("SELECT first_earned_at FROM lms_badge_awards WHERE badge_key='level_1'").get().first_earned_at,date);
 t.sql.close();
});
test('unreleased evidence, retired pathways and revoked awards cannot issue new awards',async()=>{
 const t=fixture();seed(t);t.sql.exec("UPDATE lms_assessments SET show_result=0 WHERE id='level1'");
 await reconcileBadges(t.env.DB,'org','path','student','teacher');
 assert.equal(t.sql.prepare('SELECT count(*) n FROM lms_badge_awards').get().n,0);
 t.sql.exec("UPDATE lms_assessments SET show_result=1 WHERE id='level1'; UPDATE lms_mastery_pathways SET retired_at=1000 WHERE id='path'");
 assert.equal((await reconcileBadges(t.env.DB,'org','path','student','teacher')).archived,true);
 assert.equal(t.sql.prepare('SELECT count(*) n FROM lms_badge_awards').get().n,0);
 t.sql.exec("UPDATE lms_mastery_pathways SET retired_at=NULL WHERE id='path'");
 await reconcileBadges(t.env.DB,'org','path','student','teacher');
 t.sql.exec("UPDATE lms_badge_awards SET status='revoked',revocation_reason='Review correction' WHERE badge_key='level_1'");
 await reconcileBadges(t.env.DB,'org','path','student','teacher');
 assert.equal((await badgeView(t.env.DB,'org','path','student')).badges[0].status,'revoked');
 t.sql.close();
});
function route(t){return load(read('app/api/learning/achievements/route.ts'),{
 'cloudflare:workers':{env:t.env},'../../../../lib/authorization':{authorize:async p=>t.getAuth().permissions.has(p)?t.getAuth():null},
 '../../../../lib/security':{requireSameOrigin:()=>null,enforceRateLimit:async()=>true},
 '../../../../lib/assessment-safety':safety,
 '../../../../lib/achievement-access':load(read('lib/achievement-access.ts'),{'./assessment-safety':safety}),
 '../../../../lib/lms-certificates':load(read('lib/lms-certificates.ts'),{'./badge-achievements':load(read('lib/badge-achievements.ts'),{'./mastery-pathways':pathways})}),'../../../../lib/badge-achievements':load(read('lib/badge-achievements.ts'),{'./mastery-pathways':pathways})
});}
test('API enforces learner scope, tenant isolation and reviewer-only revocation',async()=>{
 const t=fixture();seed(t);const r=route(t);
 const request=(studentId,action='evaluate',extra={})=>new Request('https://school.test/api/learning/achievements',{method:'POST',body:JSON.stringify({action,pathwayId:'path',studentId,...extra})});
 assert.equal((await r.POST(request('peer'))).status,404);
 assert.equal((await r.POST(request('student'))).status,200);
 const id=t.sql.prepare("SELECT id FROM lms_badge_awards LIMIT 1").get().id;
 assert.equal((await r.POST(request('student','revoke',{awardId:id,reason:'Valid review reason'}))).status,403);
 t.admin();
 assert.equal((await r.POST(request('student','revoke',{awardId:id,reason:'short'}))).status,400);
 assert.equal((await r.POST(request('student','revoke',{awardId:id,reason:'Valid review reason'}))).status,200);
 await r.POST(request('student','revoke',{awardId:id,reason:'Valid review reason'}));
 assert.equal(t.sql.prepare("SELECT count(*) n FROM lms_badge_events WHERE action='revoked'").get().n,1);
 t.setAuth({organizationId:'other'});
 assert.equal((await r.POST(request('student'))).status,404);
 t.sql.close();
});
