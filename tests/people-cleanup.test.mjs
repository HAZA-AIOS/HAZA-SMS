/** Isolated fictional rehearsal only. Does not access or restore production. */
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync,mkdtempSync,writeFileSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {AsyncLocalStorage} from 'node:async_hooks';
import assert from 'node:assert/strict';
import ts from 'typescript';
const root=resolve(import.meta.dirname,'..'),read=p=>readFileSync(join(root,p),'utf8');
function load(src,deps={}){const exports={};new Function('require','exports',ts.transpile(src,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}))(name=>{assert.ok(deps[name],name);return deps[name]},exports);return exports;}
const safety=load(read('lib/assessment-safety.ts')),progression=load(read('lib/mastery-progression.ts')),evidence=load(read('lib/mastery-evidence.ts'));
const pathways=load(read('lib/mastery-pathways.ts'),{'./mastery-progression':progression,'./mastery-evidence':evidence,'./assessment-safety':safety,'./assessment-builder':{}});
const badges=load(read('lib/badge-achievements.ts'),{'./mastery-pathways':pathways}),certificates=load(read('lib/lms-certificates.ts'),{'./badge-achievements':badges});
const trial=load(read('lib/learning-trial.ts'),{'./managed-auth':{derivePassword:async()=>({hash:'fictional',salt:'fictional',iterations:100000})},'./badge-achievements':badges,'./lms-certificates':certificates});
const migrations=readdirSync(join(root,'drizzle')).filter(n=>/^\d{4}_.+\.sql$/.test(n)).sort();
function schema(sql){for(const f of migrations)sql.exec(read('drizzle/'+f));sql.exec('PRAGMA foreign_keys=ON');}
function adapter(sql){let queue=Promise.resolve();return {prepare(query){let args=[];const bound=()=>{const values=[];return {q:query.replace(/\?(\d+)/g,(_,n)=>{values.push(args[Number(n)-1]);return '?'}),values}};return {bind(...v){args=v;return this},async run(){const b=bound(),r=sql.prepare(b.q).run(...b.values);return {success:true,meta:{changes:Number(r.changes)}}},async first(){const b=bound();return sql.prepare(b.q).get(...b.values)||null},async all(){const b=bound();return {results:sql.prepare(b.q).all(...b.values)}}}},batch(statements){const next=queue.then(async()=>{sql.exec('BEGIN');try{const out=[];for(const s of statements)out.push(await s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}});queue=next.catch(()=>{});return next}};}

import test from 'node:test';
test('people cleanup removes only linked records and preserves reusable learning and another school',async()=>{
 const sql=new DatabaseSync(':memory:');schema(sql);
 sql.exec("INSERT INTO organizations(id,name,slug) VALUES('org','Test school','test'),('other','Other school','other'); INSERT INTO users(id,email,display_name) VALUES('admin','admin@test.invalid','Admin'); INSERT INTO campuses(id,organization_id,name,code) VALUES('campus','org','Main','M'),('other-campus','other','Other','O'); INSERT INTO roles(id,organization_id,key,name) VALUES('owner-role','org','super_administrator','Owner'); INSERT INTO organization_memberships(id,organization_id,user_id,status) VALUES('owner','org','admin','active'); INSERT INTO membership_roles(membership_id,role_id) VALUES('owner','owner-role'); INSERT INTO backup_runs(id,organization_id,requested_by,status,completed_at) VALUES('backup','org','admin','completed',unixepoch()*1000);");
 const db=adapter(sql);await trial.createLearningTrial(db,'org','admin','campus',{},false);
 sql.exec("INSERT INTO students(id,organization_id,home_campus_id,admission_number,first_name) VALUES('other-student','other','other-campus','OTHER','Untouched');");
 const before=sql.prepare("SELECT count(*) n FROM students WHERE organization_id='org'").get().n;assert.ok(before>0);
 const auth={organizationId:'org',userId:'admin',membershipId:'owner',schoolName:'Test school',organizationWide:true};
 const route=load(read('app/api/security/people-cleanup/route.ts'),{'../../../../lib/institution-profile':load(read('lib/institution-profile.ts')),'../../../../lib/people-cleanup-plan':load(read('lib/people-cleanup-plan.ts')),'cloudflare:workers':{env:{DB:db,BUCKET:{delete:async()=>{}}}},'../../../../lib/authorization':{authorize:async()=>auth},'../../../../lib/security':{enforceRateLimit:async()=>true,requireSameOrigin:()=>null,safeMetadata:JSON.stringify}});
 // Ordinary deletion of immutable snapshots remains blocked.
 assert.throws(()=>sql.prepare("DELETE FROM lms_assessment_versions WHERE organization_id='org'").run(),/assessment_version_immutable/);
 const failingDb={...db,batch:statements=>db.batch([...statements,db.prepare("SELECT RAISE(ABORT,'injected failure')")])};
 const failedRoute=load(read('app/api/security/people-cleanup/route.ts'),{'../../../../lib/institution-profile':load(read('lib/institution-profile.ts')),'../../../../lib/people-cleanup-plan':load(read('lib/people-cleanup-plan.ts')),'cloudflare:workers':{env:{DB:failingDb,BUCKET:{delete:async()=>{throw Error('must not delete files on rollback')}}}},'../../../../lib/authorization':{authorize:async()=>auth},'../../../../lib/security':{enforceRateLimit:async()=>true,requireSameOrigin:()=>null,safeMetadata:JSON.stringify}});
 const failed=await failedRoute.POST(new Request('https://school.test/api/security/data-cleanup',{method:'POST',body:JSON.stringify({confirmation:'DELETE PEOPLE Test school'})}));
 assert.equal(failed.status,500);assert.equal(sql.prepare("SELECT count(*) n FROM students WHERE organization_id='org'").get().n,before);
 assert.equal(sql.prepare('SELECT count(*) n FROM operational_cleanup_authorizations').get().n,0);
 const request=()=>new Request('https://school.test/api/security/data-cleanup',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({confirmation:'DELETE PEOPLE Test school'})});
 const response=await route.POST(request());assert.equal(response.status,200,await response.clone().text());
 assert.equal(sql.prepare("SELECT count(*) n FROM students WHERE organization_id='org'").get().n,0);
 assert.equal(sql.prepare("SELECT count(*) n FROM students WHERE organization_id='other'").get().n,1);
 for(const name of ['assignment_submissions','student_portfolios','lms_certificates','biometric_device_invites'])assert.equal(sql.prepare(`SELECT count(*) n FROM ${name} WHERE organization_id='org'`).get().n,0,name);
 assert.ok(sql.prepare("SELECT count(*) n FROM classes WHERE organization_id='org'").get().n>0);
 assert.equal(sql.prepare("SELECT count(*) n FROM organization_memberships WHERE organization_id='org'").get().n,1);
 assert.equal(sql.prepare('PRAGMA foreign_key_check').all().length,0);
 assert.ok(sql.prepare("SELECT count(*) n FROM lms_assessments WHERE organization_id='org'").get().n>0);
 assert.ok(sql.prepare("SELECT count(*) n FROM lms_questions WHERE organization_id='org'").get().n>0);
 sql.close();
});
