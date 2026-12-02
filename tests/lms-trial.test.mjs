import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync} from 'node:fs';
import {read,load,setup,req} from './support/assessment-fixture.mjs';
const safety=load(read('lib/assessment-safety.ts')),progression=load(read('lib/mastery-progression.ts')),evidence=load(read('lib/mastery-evidence.ts'));
const pathways=load(read('lib/mastery-pathways.ts'),{'./mastery-progression':progression,'./mastery-evidence':evidence,'./assessment-safety':safety,'./assessment-builder':{}});
const badges=load(read('lib/badge-achievements.ts'),{'./mastery-pathways':pathways});
const certificates=load(read('lib/lms-certificates.ts'),{'./badge-achievements':badges});
const trial=load(read('lib/learning-trial.ts'),{'./managed-auth':{derivePassword:async()=>({hash:'fictional-hash',salt:'fictional-salt',iterations:100000})},'./badge-achievements':badges,'./lms-certificates':certificates});
const examples=load(read('lib/lms-curriculum-examples.ts'),{'./learning-trial':trial,'./question-types':load(read('lib/question-types.ts'))});
function fixture(){const sql=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('../drizzle',import.meta.url)).filter(n=>/^\d{4}_.*sql$/.test(n)).sort())sql.exec(read('drizzle/'+f));sql.exec("PRAGMA foreign_keys=ON; INSERT INTO organizations(id,name,slug) VALUES('org','The Mentor School','school'),('other','Other school','other'); INSERT INTO users(id,email,display_name) VALUES('admin','admin@test.invalid','Admin'); INSERT INTO campuses(id,organization_id,name,code) VALUES('campus','org','Main','M'); INSERT INTO roles(id,organization_id,key,name) VALUES('teacher-role','org','teacher','Teacher'),('student-role','org','student','Student'),('parent-role','org','parent','Parent');");const prepare=query=>{let args=[];const bound=()=>{const values=[];return{q:query.replace(/\?(\d+)/g,(_,n)=>{values.push(args[Number(n)-1]);return'?';}),values};};return{bind(...v){args=v;return this;},async run(){const b=bound(),r=sql.prepare(b.q).run(...b.values);return{success:true,meta:{changes:Number(r.changes)}};},async first(){const b=bound();return sql.prepare(b.q).get(...b.values)||null;},async all(){const b=bound();return{results:sql.prepare(b.q).all(...b.values)};}};};const db={prepare,async batch(statements){sql.exec('BEGIN');try{const out=[];for(const s of statements)out.push(await s.run());sql.exec('COMMIT');return out;}catch(e){sql.exec('ROLLBACK');throw e;}}};return{sql,db};}
const roles={teacher:'teacher-role',student:'student-role',parent:'parent-role'};
test('fictional learning trial is relationally valid, idempotent and covers learning sections without touching school settings',async()=>{
 const t=fixture();try{
 const result=await trial.createLearningTrial(t.db,'org','admin','campus',roles);
 assert.equal(result.active,true);assert.equal(result.credentials.length,3);assert.equal(result.certificate.status,'valid');
 assert.deepEqual(t.sql.prepare('PRAGMA foreign_key_check').all(),[]);
 for(const table of ['curriculum_frameworks','learning_objectives','lms_units','lms_lesson_plans','learning_resources','syllabus_items','assignments','assignment_submissions','lms_rubrics','lms_gradebook_entries','student_portfolios','portfolio_entries','lms_intervention_plans','lms_assessments','lms_badge_awards','lms_certificates'])assert.ok(t.sql.prepare('SELECT count(*) n FROM '+table+' WHERE organization_id=?').get('org').n>0,table);
 assert.equal(t.sql.prepare('SELECT count(*) n FROM lms_badge_awards').get().n,6);
 assert.equal(t.sql.prepare('SELECT count(*) n FROM academic_years WHERE is_current=1').get().n,0);
 assert.equal(t.sql.prepare('SELECT count(*) n FROM lms_settings').get().n,0);
 const before=t.sql.prepare('SELECT password_hash FROM managed_accounts ORDER BY id').all();
 t.sql.prepare("UPDATE lms_lesson_plans SET reflection_notes='Edited by tester' WHERE organization_id='org'").run();
 const again=await trial.createLearningTrial(t.db,'org','admin','campus',roles);
 assert.deepEqual(again.credentials,[]);assert.equal(again.certificate.reference,result.certificate.reference);assert.deepEqual(t.sql.prepare('SELECT password_hash FROM managed_accounts ORDER BY id').all(),before);
 assert.equal(t.sql.prepare('SELECT reflection_notes FROM lms_lesson_plans').get().reflection_notes,'Edited by tester');
 assert.equal((await trial.trialStatus(t.db,'other')).active,false);
 assert.ok(!JSON.stringify(await trial.trialStatus(t.db,'org')).includes('temporaryPassword'));
 const record=t.sql.prepare('SELECT * FROM lms_certificates').get();assert.match(certificates.renderCertificate(record,'https://school.test/check'),/DEMONSTRATION ONLY/);
 }finally{t.sql.close();}
});
test('trial API denies scoped staff, student and missing permissions; validates action, origin and rate limit',async()=>{
 const t=fixture();try{let auth={organizationId:'org',userId:'admin',organizationWide:false,permissions:new Set(['lms.settings.manage','users.create','lms.plan','lms.review','assignments.manage']),activeCampusId:'campus'},origin=null,allowed=true;
 const api=load(read('app/api/learning/trial/route.ts'),{'cloudflare:workers':{env:{DB:t.db}},'../../../../lib/authorization':{authorize:async p=>auth.permissions.has(p)?auth:null},'../../../../lib/security':{requireSameOrigin:()=>origin,enforceRateLimit:async()=>allowed},'../../../../lib/learning-trial':trial,'../../../../lib/lms-curriculum-examples':examples});
 const req=body=>new Request('https://school.test/api/learning/trial',{method:'POST',body:JSON.stringify(body)});
 assert.equal((await api.GET()).status,403);auth.organizationWide=true;auth.linkedStudentId='student';assert.equal((await api.GET()).status,403);auth.linkedStudentId=null;
 auth.permissions.delete('users.create');assert.equal((await api.POST(req({action:'create_fictional_trial'}))).status,403);auth.permissions.add('users.create');
 assert.equal((await api.POST(req({action:'invalid'}))).status,400);origin=new Response('blocked',{status:403});assert.equal((await api.POST(req({action:'create_fictional_trial'}))).status,403);origin=null;allowed=false;assert.equal((await api.POST(req({action:'create_fictional_trial'}))).status,429);
 assert.equal(t.sql.prepare('SELECT count(*) n FROM students').get().n,0);
 }finally{t.sql.close();}
});

test('seeded published challenges work through the real learner runner API',async()=>{
 const t=setup();try{const result=await trial.createLearningTrial(t.env.DB,'org','teacher','campus',roles),id=await trial.trialIds('org');
 t.setAuth({linkedStudentId:id('student'),linkedStaffId:null,linkedGuardianId:null,permissions:new Set(['assignments.view'])});
 const started=await t.route.POST(req({action:'start',assessmentId:id('level1')}));assert.equal(started.status,200,await started.clone().text());const attemptId=(await started.json()).id;
 let response=await t.route.POST(req({action:'runner_state',attemptId}));assert.equal(response.status,200,await response.clone().text());let state=await response.json();
 response=await t.route.POST(req({action:'runner_open',attemptId,expectedVersion:state.stateVersion}));assert.equal(response.status,200,await response.clone().text());state=await response.json();
 response=await t.route.POST(req({action:'runner_next',attemptId,expectedVersion:state.stateVersion,questionId:id('question'),response:{questionId:id('question'),answer:'4',selectedOptionIds:[]}}));assert.equal(response.status,200,await response.clone().text());
 assert.equal(t.sql.prepare('SELECT percentage FROM lms_assessment_attempts WHERE id=?').get(attemptId).percentage,100);assert.equal(result.active,true);
 }finally{t.sql.close();}
});

test('fictional database JSON snapshot restores into a separate schema with foreign keys intact',async()=>{
 const source=fixture(),target=new DatabaseSync(':memory:');try{
 await trial.createLearningTrial(source.db,'org','admin','campus',roles);
 const names=source.sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r=>r.name);
 const tables=Object.fromEntries(names.map(name=>[name,source.sql.prepare('SELECT * FROM "'+name+'"').all()]));
 const snapshot=JSON.parse(JSON.stringify({version:1,fictional:true,tables}));
 for(const f of readdirSync(new URL('../drizzle',import.meta.url)).filter(n=>/^\d{4}_.*sql$/.test(n)).sort())target.exec(read('drizzle/'+f));
 target.exec('PRAGMA foreign_keys=ON; BEGIN; PRAGMA defer_foreign_keys=ON');
 for(const name of names)target.exec('DELETE FROM \"'+name+'\"');
 for(const [table,rows]of Object.entries(snapshot.tables))for(const row of rows){const keys=Object.keys(row);target.prepare('INSERT INTO "'+table+'" ('+keys.map(k=>'"'+k+'"').join(',')+') VALUES ('+keys.map(()=>'?').join(',')+')').run(...Object.values(row));}
 target.exec('COMMIT');assert.deepEqual(target.prepare('PRAGMA foreign_key_check').all(),[]);
 for(const name of names)assert.deepEqual(target.prepare('SELECT * FROM "'+name+'"').all(),source.sql.prepare('SELECT * FROM "'+name+'"').all(),name);
 }finally{source.sql.close();target.close();}
});

test('fictional dataset can be created without login credentials or expanded access',async()=>{
 const t=fixture();try{const result=await trial.createLearningTrial(t.db,'org','admin','campus',{},false);assert.equal(result.active,true);assert.deepEqual(result.credentials,[]);assert.deepEqual(result.accounts,[]);assert.equal(t.sql.prepare('SELECT count(*) n FROM managed_accounts').get().n,0);assert.equal(t.sql.prepare('SELECT count(*) n FROM membership_roles').get().n,0);assert.deepEqual(t.sql.prepare('PRAGMA foreign_key_check').all(),[]);}finally{t.sql.close();}
});

test('gradebook average excludes unscored drafts while retaining real zero marks',()=>{
 const {gradebookAverage}=load(read('lib/gradebook-summary.ts'));
 assert.equal(gradebookAverage([{status:'published',percentage:80},{status:'draft',percentage:null}]),80);
 assert.equal(gradebookAverage([{status:'published',percentage:80},{status:'graded',percentage:0}]),40);
 assert.equal(gradebookAverage([{status:'draft',percentage:60},{status:'moderated',percentage:100}]),100);
 assert.equal(gradebookAverage([{status:'draft',percentage:null}]),null);
 assert.equal(gradebookAverage([{status:'graded',percentage:NaN},{status:'published',percentage:''}]),null);
});
