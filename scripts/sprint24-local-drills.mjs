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
const directory=mkdtempSync(join(tmpdir(),'haza-s24-local-')),source=new DatabaseSync(join(directory,'source.sqlite')),target=new DatabaseSync(join(directory,'restored.sqlite'));
let server;
try{
 schema(source);source.exec("INSERT INTO organizations(id,name,slug) VALUES('org','Fictional acceptance school','fictional'); INSERT INTO users(id,email,display_name,status) VALUES('admin','fictional@test.invalid','Fictional Admin','active'); INSERT INTO campuses(id,organization_id,name,code) VALUES('campus','org','Fictional campus','FC')");
 const db=adapter(source);await trial.createLearningTrial(db,'org','admin','campus',{},false);const id=await trial.trialIds('org');
 const learners=25;
 for(let i=0;i<learners;i++){source.prepare("INSERT INTO students(id,organization_id,home_campus_id,admission_number,first_name) VALUES(?,'org','campus',?,'Fictional')").run('load-'+i,'LOAD-'+i);source.prepare("INSERT INTO enrollments(id,organization_id,student_id,academic_year_id,campus_id,class_id,section_id) VALUES(?,'org',?,?,'campus',?,?)").run('load-en-'+i,'load-'+i,id('year'),id('class'),id('section'));}
 const bytes=readFileSync(join(root,'public/tms-original-logo-transparent.png')),key='organizations/org/fictional-test-file.png',sha=b=>createHash('sha256').update(b).digest('hex');
 source.prepare("INSERT INTO storage_assets(id,organization_id,campus_id,asset_type,r2_key,original_name,content_type,size_bytes,uploaded_by) VALUES('fictional-file','org','campus','learning_resource',?,'fictional-test-file.png','image/png',?,'admin')").run(key,bytes.length);
 source.prepare("UPDATE learning_resources SET asset_id='fictional-file' WHERE organization_id='org'").run();
 assert.deepEqual(source.prepare('PRAGMA foreign_key_check').all(),[]);
 const started=performance.now(),names=source.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r=>r.name),quote=v=>'"'+v.replaceAll('"','""')+'"';
 const tables=Object.fromEntries(names.map(n=>[n,source.prepare('SELECT * FROM '+quote(n)).all()]));
 const bundle=JSON.parse(JSON.stringify({fictional:true,createdAt:new Date().toISOString(),tables,files:[{key,size:bytes.length,sha256:sha(bytes),base64:bytes.toString('base64')}]}));
 const snapshotSha=sha(JSON.stringify(bundle));schema(target);target.exec('BEGIN; PRAGMA defer_foreign_keys=ON');
 for(const n of names)target.exec('DELETE FROM '+quote(n));
 for(const [n,rows]of Object.entries(bundle.tables))for(const row of rows){const keys=Object.keys(row);target.prepare('INSERT INTO '+quote(n)+' ('+keys.map(quote).join(',')+') VALUES ('+keys.map(()=>'?').join(',')+')').run(...Object.values(row));}
 target.exec('COMMIT');assert.deepEqual(target.prepare('PRAGMA foreign_key_check').all(),[]);assert.equal(target.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
 for(const n of names)assert.deepEqual(target.prepare('SELECT * FROM '+quote(n)).all(),source.prepare('SELECT * FROM '+quote(n)).all(),n);
 const restoredFiles=new Map();for(const f of bundle.files){const content=Buffer.from(f.base64,'base64');assert.equal(content.length,f.size);assert.equal(sha(content),f.sha256);restoredFiles.set(f.key,content);}
 for(const asset of target.prepare('SELECT r2_key,size_bytes FROM storage_assets').all()){assert.ok(restoredFiles.has(asset.r2_key));assert.equal(restoredFiles.get(asset.r2_key).length,asset.size_bytes);}
 const recoveryMs=performance.now()-started;
 const context=new AsyncLocalStorage(),route=load(read('app/api/student-workspace/route.ts'),{'cloudflare:workers':{env:{DB:adapter(target)}},'../../../lib/authorization':{authorize:async()=>({organizationId:'org',userId:'fictional',permissions:new Set(['portal.view']),linkedStudentId:context.getStore(),linkedStaffId:null,linkedGuardianId:null,organizationWide:false,allowedCampusIds:new Set(['campus'])}),canAccessCampus:(a,c)=>a.allowedCampusIds.has(c)}});
 server=createServer((incoming,outgoing)=>{const index=Number(incoming.headers['x-fictional-client']);if(!Number.isInteger(index)||index<0||index>=learners){outgoing.writeHead(403).end();return}context.run('load-'+index,async()=>{try{const r=await route.GET(new Request('http://localhost'+incoming.url));outgoing.writeHead(r.status,{'content-type':'application/json'});outgoing.end(await r.text())}catch{outgoing.writeHead(500).end('{"error":"local drill failure"}')}})});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const url='http://127.0.0.1:'+server.address().port,latencies=[],loadStart=performance.now();let denied=0;
 await Promise.all(Array.from({length:learners},async(_,i)=>{for(let round=0;round<4;round++){const start=performance.now(),r=await fetch(url+'/api/student-workspace',{headers:{'x-fictional-client':String(i)}});assert.equal(r.status,200);const data=await r.json();assert.equal(data.profile.id,'load-'+i);assert.equal(data.results.length,0);latencies.push(performance.now()-start)}const r=await fetch(url+'/api/student-workspace?studentId=load-'+((i+1)%learners),{headers:{'x-fictional-client':String(i)}});assert.equal(r.status,403);denied++;}));
 const elapsed=performance.now()-loadStart;latencies.sort((a,b)=>a-b);const percentile=p=>Math.round(latencies[Math.min(latencies.length-1,Math.ceil(latencies.length*p)-1)]*100)/100;
 const report={runAt:new Date().toISOString(),scope:'isolated fictional local rehearsal; no production access or writes',migrations:migrations.length,recovery:{passed:true,databaseIntegrity:'ok',foreignKeyViolations:0,tablesCompared:names.length,rowsCompared:Object.values(tables).reduce((n,r)=>n+r.length,0),fileObjectsVerified:bundle.files.length,fileBytesVerified:bytes.length,snapshotSha256:snapshotSha,recoveryMs:Math.round(recoveryMs*100)/100,recoveryPoint:'fictional snapshot created during this run'},localLoad:{passed:true,concurrentClients:learners,successfulReads:latencies.length,expectedCrossLearnerDenials:denied,unexpectedFailures:0,p50Ms:percentile(.5),p95Ms:percentile(.95),maxMs:percentile(1),elapsedMs:Math.round(elapsed*100)/100,scenario:'Real personal student GET handler through a local HTTP server, 25 clients; not a Cloudflare/D1 production load test'},notProven:['production-equivalent snapshot recovery and all actual R2 bytes','production timed-submission load at school concurrency','physical devices or assistive technology']};
 mkdirSync(join(root,'release'),{recursive:true});writeFileSync(join(root,'release/sprint24-local-evidence.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}finally{if(server)await new Promise(resolve=>server.close(resolve));source.close();target.close();rmSync(directory,{recursive:true,force:true});}
