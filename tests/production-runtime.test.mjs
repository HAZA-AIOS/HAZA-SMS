import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8');
const url = source => 'data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(source,{mode:'transform'})).toString('base64');

test('health preserves independent service results and contains failures',async()=>{
 globalThis.__healthEnv={DB:{prepare:()=>({first:async()=>({ready:1})})},BUCKET:{head:async()=>null}};
 const api=await import(url(read('app/api/health/route.ts').replace('import { env } from "cloudflare:workers";','const env=globalThis.__healthEnv;').replace('import { LMS_ACCEPTANCE_STATUS, RELEASE_CHANNEL, RELEASE_VERSION } from "../../../lib/release";','const LMS_ACCEPTANCE_STATUS="pending-school-acceptance";const RELEASE_CHANNEL="general-availability",RELEASE_VERSION="1.0.0";')));
 let response=await api.GET();assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
 globalThis.__healthEnv.DB.prepare=()=>({first:async()=>{throw Error('private database details')}});
 response=await api.GET();assert.equal(response.status,503);let data=await response.json();assert.deepEqual(data.checks,{application:true,database:false,storage:true});assert.ok(!JSON.stringify(data).includes('private'));
 assert.equal(data.release,'1.0.0');assert.equal(data.channel,'general-availability');
 globalThis.__healthEnv.DB.prepare=()=>({first:async()=>({ready:1})});
 globalThis.__healthEnv.BUCKET.head=async()=>{throw Error('storage failure')};
 data=await (await api.GET()).json();assert.deepEqual(data.checks,{application:true,database:true,storage:false});
 globalThis.__healthEnv.BUCKET.head=()=>new Promise(()=>{});
 const started=Date.now();response=await api.GET();assert.equal(response.status,503);assert.ok(Date.now()-started<6500,'A hanging probe must return within the timeout budget');
});

test('backup snapshots cover current school tables, isolate tenants, and verify stored bytes metadata',async()=>{
 const db=new DatabaseSync(':memory:');
 for(const file of readdirSync(new URL('../drizzle/',import.meta.url)).filter(f=>f.endsWith('.sql')).sort())db.exec(read('drizzle/'+file));
 db.exec("INSERT INTO organizations(id,name,slug) VALUES('org','School','school'),('other','Other','other'); INSERT INTO users(id,display_name,email) VALUES('editor','Editor','editor@example.invalid'); INSERT INTO number_sequences(id,organization_id,sequence_type,next_value) VALUES('seq','org','invoice',27),('foreign-seq','other','invoice',999)");
 let stored, metadata, storageFails=false, authorized=true, schoolWide=true;
 const prepare=sql=>{let values=[];return {bind(...args){values=args;return this},async all(){return {results:db.prepare(sql).all(...values)}},async run(){return db.prepare(sql).run(...values)}}};
 globalThis.__backupEnv={DB:{prepare,async batch(statements){return Promise.all(statements.map(s=>s.run()))}},BUCKET:{async put(key,body,options){stored=body;metadata=options.customMetadata;assert.ok(key.startsWith('organizations/org/backups/'));},async head(){return storageFails?null:{size:Buffer.byteLength(stored),customMetadata:metadata}}}};
 globalThis.__backupAuth=async()=>authorized?{organizationId:'org',userId:'editor',organizationWide:schoolWide}:null;
 const source=read('app/api/security/backups/route.ts').replace('import { env } from "cloudflare:workers";','const env=globalThis.__backupEnv;').replace(/import \{ authorize \} from "[^"]+";/,'const authorize=globalThis.__backupAuth;').replace(/import \{ enforceRateLimit, requireSameOrigin \} from "[^"]+";/,'const enforceRateLimit=async()=>true;const requireSameOrigin=()=>null;');
 const api=await import(url(source));const request=()=>new Request('https://school.test/api/security/backups',{method:'POST'});
 schoolWide=false;let response=await api.POST(request());assert.equal(response.status,403);schoolWide=true;response=await api.POST(request());assert.equal(response.status,200,await response.clone().text());
 const snapshot=JSON.parse(stored);assert.equal(snapshot.manifest.version,2);assert.equal(snapshot.manifest.fileBytesIncluded,false);assert.equal(snapshot.manifest.liveProviderCredentialsIncluded,false);assert.equal('live_daily_credentials' in snapshot.tables,false);assert.equal(snapshot.tables.number_sequences[0].next_value,27);assert.equal(snapshot.tables.number_sequences.length,1);assert.equal(snapshot.tables.organizations.length,1);
 for(const {name} of db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()){
  const scoped=db.prepare(`PRAGMA table_info(${name})`).all().some(c=>c.name==='organization_id');
  if(scoped&&!['backup_runs','rate_limits','managed_account_sessions','operational_cleanup_authorizations','live_daily_credentials'].includes(name))assert.ok(snapshot.manifest.tables.includes(name),`Missing table: ${name}`);
 }
 for(const table of ['campus_memberships','membership_roles','role_permissions','student_guardians','assignment_resources','live_session_invitees'])assert.ok(snapshot.manifest.tables.includes(table));
 const blobs=[];let staged;
 globalThis.__backupEnv.BUCKET.createMultipartUpload=async()=>({
   uploadPart:async(partNumber,data)=>{blobs.push(Buffer.from(data));return {partNumber,etag:String(partNumber)};},
   complete:async()=>{staged=Buffer.concat(blobs);},abort:async()=>{}
 });
 globalThis.__backupEnv.BUCKET.get=async()=>({body:staged.toString('utf8'),size:staged.length});
 globalThis.__backupEnv.BUCKET.delete=async()=>{staged=null;};
 for(let i=0;i<10;i++)db.prepare("INSERT INTO audit_logs(id,organization_id,actor_user_id,action,entity_type,outcome,metadata_json) VALUES(?,'org','editor','test','demo','success',?)").run('large'+i,'x'.repeat(550000));
 response=await api.POST(request());assert.equal(response.status,200);assert.equal(staged,null);
 assert.equal(blobs[0].length,5*1024*1024);assert.ok(JSON.parse(stored).tables.audit_logs.length>=10);
 assert.equal(metadata.sha256,createHash('sha256').update(stored).digest('hex'));
 assert.equal(db.prepare("SELECT status FROM backup_runs ORDER BY rowid DESC LIMIT 1").get().status,'completed');
 storageFails=true;response=await api.POST(request());assert.equal(response.status,500);assert.equal(db.prepare("SELECT status FROM backup_runs ORDER BY rowid DESC LIMIT 1").get().status,'failed');
 authorized=false;response=await api.POST(request());assert.equal(response.status,403);assert.equal(db.prepare('SELECT count(*) n FROM backup_runs').get().n,3);
 db.close();
});
