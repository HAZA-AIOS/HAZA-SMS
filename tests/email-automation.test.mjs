import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
const root=new URL('../',import.meta.url),read=p=>readFileSync(new URL(p,root),'utf8');
function load(path,deps={}){const exports={};new Function('require','exports',ts.transpile(read(path),{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}))(name=>{assert.ok(deps[name],name);return deps[name]},exports);return exports;}
const credentials=load('lib/email-credentials.ts');
const communication=load('lib/campus-communications.ts');
const storage=load('lib/email-campus-storage.ts',{'./campus-communications':communication});
const email=load('lib/email-automation.ts',{'./email-credentials':credentials}),webhook=load('lib/email-webhook.ts');
const dispatch=load('lib/email-campus-dispatch.ts',{'./email-credentials':credentials,'./email-automation':email,'./email-campus-storage':storage});
function fixture(){
 const sql=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('drizzle',root)).filter(x=>/^\d{4}_.+\.sql$/.test(x)).sort())sql.exec(read('drizzle/'+f));sql.exec('PRAGMA foreign_keys=OFF');
 sql.exec(`INSERT INTO organizations(id,name,slug) VALUES('org','School','school'),('other','Other','other');
 INSERT INTO users(id,email,display_name) VALUES('admin','admin@test.invalid','Admin');
 INSERT INTO campuses(id,organization_id,name,code) VALUES('campus','org','Main','M'),('foreign','other','Foreign','F');
 INSERT INTO academic_years(id,organization_id,name,starts_on,ends_on) VALUES('year','org','2026','2026-04-01','2027-03-31');
 INSERT INTO classes(id,organization_id,campus_id,name,code) VALUES('class','org','campus','Grade 1','G1'),('wrong','org','campus','Grade 2','G2');
 INSERT INTO subjects(id,organization_id,name,code) VALUES('english','org','English','E');
 INSERT INTO students(id,organization_id,home_campus_id,admission_number,first_name) VALUES('student','org','campus','S1','Child'),('peer','org','campus','S2','Peer');
 INSERT INTO guardians(id,organization_id,first_name,primary_phone) VALUES('guardian','org','Parent','0'),('outsider','other','Other','1');
 INSERT INTO student_guardians(student_id,guardian_id,relationship,receives_academic,receives_financial) VALUES('student','guardian','parent',1,1),('student','outsider','parent',1,1);
 INSERT INTO enrollments(id,organization_id,student_id,academic_year_id,campus_id,class_id) VALUES('en','org','student','year','campus','class'),('en2','org','peer','year','campus','wrong');
 INSERT INTO staff(id,organization_id,campus_id,employee_number,first_name,phone,designation,joined_on,created_by) VALUES('staff','org','campus','EMP1','Teacher','0','Teacher','2026-01-01','admin');
 INSERT INTO teacher_subject_assignments(id,organization_id,academic_year_id,campus_id,staff_id,subject_id,class_id,assigned_by) VALUES('ta','org','year','campus','staff','english','class','admin');
 INSERT INTO email_connections(id,organization_id,sender_name,sender_email,status,created_by) VALUES('con','org','School','notifications@school.invalid','verified','admin');
 INSERT INTO email_recipient_preferences(id,organization_id,subject_type,subject_id,email,recorded_by) VALUES('gp','org','guardian','guardian','parent@test.invalid','admin'),('sp','org','staff','staff','teacher@test.invalid','admin'),('foreign-pref','other','guardian','outsider','foreign@test.invalid','admin');
 INSERT INTO assignments(id,organization_id,campus_id,academic_year_id,class_id,subject_id,title,assigned_on,status,published_at,created_by) VALUES('a','org','campus','year','class','english','First <lesson>','2026-04-01','published',1000,'admin');
 INSERT INTO fee_invoices(id,organization_id,campus_id,academic_year_id,student_id,fee_assignment_id,invoice_number,billing_month,issued_on,due_on,created_by,created_at) VALUES('fee','org','campus','year','student','fa','F001','2026-11','2026-11-01','2026-11-20','admin',1000);
 INSERT INTO payroll_periods(id,organization_id,name,period_month,starts_on,ends_on,status,approved_at,created_by) VALUES('period','org','November','2026-11','2026-11-01','2026-11-30','draft',1000,'admin');
 INSERT INTO payroll_items(id,organization_id,payroll_period_id,campus_id,staff_id,salary_assignment_id,base_salary,net_salary,status) VALUES('pay','org','period','campus','staff','salary',100,100,'draft');`);
 const prepare=query=>{let args=[];const bound=()=>{const values=[];return{q:query.replace(/\?(\d+)/g,(_,n)=>{values.push(args[Number(n)-1]);return'?';}),values};};return{bind(...v){args=v;return this;},async run(){const b=bound(),r=sql.prepare(b.q).run(...b.values);return{success:true,meta:{changes:Number(r.changes)}};},async first(){const b=bound();return sql.prepare(b.q).get(...b.values)||null;},async all(){const b=bound();return{results:sql.prepare(b.q).all(...b.values)};}};};
 const env={DB:{prepare,async batch(stmts){sql.exec('BEGIN');try{const out=[];for(const s of stmts)out.push(await s.run());sql.exec('COMMIT');return out;}catch(e){sql.exec('ROLLBACK');throw e;}}},EMAIL_API_KEY:'test-key',EMAIL_SENDER_DOMAIN:'school.invalid',EMAIL_SENDER_ORGANIZATION_ID:'org'};
 return {sql,env,async enable(){await email.seedEmailRules(env,'org');sql.exec("UPDATE email_automation_rules SET enabled=1,enabled_since=500 WHERE organization_id='org'");for(const event of email.EMAIL_EVENTS)sql.prepare("INSERT INTO email_templates(id,organization_id,template_key,purpose,subject_template,html_template,text_template,created_by) VALUES(?,?,?,?,?,?,?,'admin')").run(event,'org',event,event,'{{school_name}} — {{assignment_title}}','<p>{{assignment_title}}</p>','{{assignment_title}}');}};
}
const now=Date.parse('2026-11-13T16:30:00Z');
test('email recipients enforce school boundaries, financial flags, academic targets and teacher allocations',async()=>{const f=fixture();assert.equal((await email.emailRecipients(f.env,'org','fee_voucher','fee')).length,1);assert.equal((await email.emailRecipients(f.env,'org','assignment','a')).length,2);f.sql.exec("UPDATE student_guardians SET receives_financial=0;INSERT INTO assignment_targets(id,organization_id,assignment_id,campus_id,class_id,student_id) VALUES('target','org','a','campus','wrong','peer')");assert.equal((await email.emailRecipients(f.env,'org','fee_voucher','fee')).length,0);assert.equal((await email.emailRecipients(f.env,'org','assignment','a')).length,0);});
test('only enabled rules collect new events; drafts, old events and reprocessing never duplicate jobs',async()=>{const f=fixture();assert.equal(await email.collectEmailEvents(f.env,'org',now),0);await f.enable();await email.collectEmailEvents(f.env,'org',now);assert.equal(f.sql.prepare('SELECT count(*) n FROM email_outbox').get().n,3);await email.collectEmailEvents(f.env,'org',now);assert.equal(f.sql.prepare('SELECT count(*) n FROM email_outbox').get().n,3);assert.equal(f.sql.prepare("SELECT count(*) n FROM email_outbox WHERE event_code='payslip'").get().n,0);f.sql.exec("UPDATE payroll_periods SET status='approved'; UPDATE payroll_items SET status='approved'");await email.collectEmailEvents(f.env,'org',now);assert.equal(f.sql.prepare("SELECT count(*) n FROM email_outbox WHERE event_code='payslip'").get().n,1);});
test('due date scheduling uses Pakistan time; future lessons remain held after schedule changes',async()=>{assert.equal(email.emailDueAt('fee_voucher','source_date',{due_on:'2026-11-20'},now),Date.parse('2026-11-20T04:00:00Z'));const f=fixture();await f.enable();await email.collectEmailEvents(f.env,'org',now);f.sql.exec(`UPDATE assignments SET available_from=${now+86400000}`);let calls=0;await email.processSchoolEmail(f.env,'org',now,async()=>{calls++;return Response.json({id:'fee-message'});});assert.equal(calls,1);assert.equal(f.sql.prepare("SELECT count(*) n FROM email_outbox WHERE event_code='assignment' AND due_at>?").get(now).n,2);});
test('dispatch rechecks opt-outs and uses stable idempotency keys across transient retries',async()=>{const f=fixture();await f.enable();await email.collectEmailEvents(f.env,'org',now);f.sql.exec("UPDATE email_recipient_preferences SET status='disabled' WHERE subject_type='guardian'");const keys=[];let calls=0;const send=async(url,opts)=>{keys.push(opts.headers['idempotency-key']);calls++;return calls===1?Response.json({message:'later'},{status:429}):Response.json({id:'provider-1'});};await email.processSchoolEmail(f.env,'org',now,send);assert.equal(f.sql.prepare("SELECT count(*) n FROM email_outbox WHERE status='suppressed'").get().n,2);await email.processSchoolEmail(f.env,'org',now+120000,send);assert.equal(calls,2);assert.equal(keys[0],keys[1]);assert.equal(f.sql.prepare('SELECT count(*) n FROM email_message_logs').get().n,1);await email.processSchoolEmail(f.env,'org',now+240000,send);assert.equal(calls,2);});
test('expired uncertain delivery requires review rather than another send; tenant sender binding and limits block delivery',async()=>{const f=fixture();await f.enable();await email.collectEmailEvents(f.env,'org',now);f.sql.exec(`UPDATE email_outbox SET status='retry',first_attempt_at=${now-24*3600000}`);let calls=0;await email.processSchoolEmail(f.env,'org',now,async()=>{calls++;return Response.json({id:'x'});});assert.equal(calls,0);assert.equal(f.sql.prepare("SELECT count(*) n FROM email_outbox WHERE status='review'").get().n,3);assert.ok((await email.processSchoolEmail({...f.env,EMAIL_SENDER_ORGANIZATION_ID:'other'},'org',now)).blocked);});
test('per-school dispatcher lock prevents concurrent processing and templates escape learner-provided text',async()=>{const f=fixture();await f.enable();f.sql.prepare('INSERT INTO email_dispatch_locks VALUES(?,?,?)').run('org','other-worker',now+500000);assert.ok((await email.processSchoolEmail(f.env,'org',now)).blocked);f.sql.exec('DELETE FROM email_dispatch_locks');await email.collectEmailEvents(f.env,'org',now);assert.match(f.sql.prepare("SELECT html_body FROM email_outbox WHERE event_code='assignment' LIMIT 1").get().html_body,/&lt;lesson&gt;/);});
test('webhook HMAC accepts authentic payload only and rejects tampering, expiry and missing signatures',async()=>{const raw='{"type":"email.delivered"}',secret=btoa('secret-bytes'),stamp=String(Math.floor(now/1000)),id='event-1';const key=await crypto.subtle.importKey('raw',new TextEncoder().encode('secret-bytes'),{name:'HMAC',hash:'SHA-256'},false,['sign']);const signed=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(`${id}.${stamp}.${raw}`));const signature=btoa(String.fromCharCode(...new Uint8Array(signed))),headers=new Headers({'svix-id':id,'svix-timestamp':stamp,'svix-signature':`v1,${signature}`});assert.ok(await webhook.verifyEmailWebhook(raw,headers,'whsec_'+secret,now));assert.equal(await webhook.verifyEmailWebhook(raw+' ',headers,'whsec_'+secret,now),false);assert.equal(await webhook.verifyEmailWebhook(raw,headers,'whsec_'+secret,now+600000),false);assert.equal(await webhook.verifyEmailWebhook(raw,new Headers(),'whsec_'+secret,now),false);});
test('daily and monthly budgets bound a dispatch pass without losing remaining jobs',async()=>{const f=fixture();await f.enable();f.sql.exec('UPDATE email_connections SET daily_limit=1,monthly_limit=1');let calls=0;await email.processSchoolEmail(f.env,'org',now,async()=>Response.json({id:'budget-'+(++calls)}));assert.equal(calls,1);assert.equal(f.sql.prepare("SELECT count(*) n FROM email_outbox WHERE status='ready'").get().n,2);await email.processSchoolEmail(f.env,'org',now+60000,async()=>{throw Error('Must not send')});assert.equal(f.sql.prepare('SELECT count(*) n FROM email_message_logs').get().n,1);});
test('paused rules and disabled templates retain queued jobs without sending and old sources are not backfilled',async()=>{const f=fixture();await f.enable();f.sql.exec("UPDATE assignments SET published_at=100");await email.collectEmailEvents(f.env,'org',now);assert.equal(f.sql.prepare("SELECT count(*) n FROM email_outbox WHERE event_code='assignment'").get().n,0);f.sql.exec('UPDATE email_templates SET enabled=0');await email.processSchoolEmail(f.env,'org',now,async()=>{throw Error('Must not send')});assert.equal(f.sql.prepare("SELECT count(*) n FROM email_outbox WHERE status='ready'").get().n,1);});
test('school API rejects campus-only configuration and verifies only the configured tenant-domain binding',async()=>{const f=fixture();let auth={organizationWide:false,organizationId:'org',userId:'admin',email:'admin@test.invalid',schoolName:'School',permissions:new Set(['email.manage','email.send'])};const route=load('app/api/communications/email/route.ts',{'cloudflare:workers':{env:f.env},'../../../../lib/authorization':{authorize:async()=>auth},'../../../../lib/security':{requireSameOrigin:()=>null,enforceRateLimit:async()=>true,safeMetadata:JSON.stringify},'../../../../lib/email-automation':email,'../../../../lib/email-credentials':credentials});const req=body=>new Request('https://school.invalid/api/communications/email',{method:'POST',body:JSON.stringify(body)});assert.equal((await route.POST(req({action:'save_rule',eventCode:'fee_voucher',enabled:true}))).status,403);auth={...auth,organizationWide:true};assert.equal((await route.POST(req({action:'check_connection'}))).status,200);f.env.EMAIL_SENDER_ORGANIZATION_ID='other';assert.equal((await route.POST(req({action:'check_connection'}))).status,400);assert.equal(f.sql.prepare("SELECT status FROM email_connections WHERE organization_id='org'").get().status,'attention');});
test('signed delivery events deduplicate and suppress bounces without later delivery re-enabling the recipient',async()=>{const f=fixture();await f.enable();let seq=0;await email.processSchoolEmail(f.env,'org',now,async()=>Response.json({id:'provider-'+(++seq)}));const message=f.sql.prepare("SELECT * FROM email_message_logs WHERE recipient_type='guardian' LIMIT 1").get();f.env.EMAIL_WEBHOOK_SECRET='whsec_'+btoa('secret-bytes');const route=load('app/api/communications/email/webhook/route.ts',{'cloudflare:workers':{env:f.env},'../../../../../lib/email-webhook':webhook,'../../../../../lib/email-campus-storage':storage});async function request(type,id){const stamp=String(Math.floor(Date.now()/1000)),raw=JSON.stringify({type,data:{email_id:message.provider_message_id,from:'notifications@school.invalid'}});const key=await crypto.subtle.importKey('raw',new TextEncoder().encode('secret-bytes'),{name:'HMAC',hash:'SHA-256'},false,['sign']);const sig=btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(`${id}.${stamp}.${raw}`)))));return new Request('https://school.invalid/api/communications/email/webhook',{method:'POST',headers:{'svix-id':id,'svix-timestamp':stamp,'svix-signature':`v1,${sig}`},body:raw});}assert.equal((await route.POST(await request('email.bounced','bounce'))).status,200);assert.equal((await route.POST(await request('email.bounced','bounce'))).status,200);assert.equal((await route.POST(await request('email.delivered','late'))).status,200);assert.equal(f.sql.prepare('SELECT status FROM email_message_logs WHERE id=?').get(message.id).status,'bounced');assert.equal(f.sql.prepare("SELECT status FROM email_recipient_preferences WHERE id='gp'").get().status,'bounced');assert.equal(f.sql.prepare("SELECT status FROM email_recipient_preferences WHERE id='foreign-pref'").get().status,'enabled');assert.equal(f.sql.prepare('SELECT count(*) n FROM email_webhook_events').get().n,2);assert.equal((await route.POST(new Request('https://school.invalid/api/communications/email/webhook',{method:'POST',body:'{}'}))).status,401);});
test('background tools enforce school-wide management plus send permission and ignore requested foreign school IDs',async()=>{const f=fixture();let auth={organizationWide:false,organizationId:'org',campuses:[{id:'campus',name:'Main',isMain:1}],activeCampusId:null,allowedCampusIds:new Set(),permissions:new Set(['communications.view','email.manage','email.send'])};const mcp=load('app/mcp/route.ts',{'cloudflare:workers':{env:f.env},'../../lib/authorization':{authorize:async()=>auth},'../../lib/email-campus-dispatch':dispatch,'../../lib/campus-communications':communication,'../../lib/email-credentials':credentials,'../../lib/security':{requireSameOrigin:()=>null,enforceRateLimit:async()=>true}});const req=()=>new Request('https://school.invalid/mcp',{method:'POST',body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'school_email_queue_status',arguments:{organizationId:'other'}}})});assert.equal((await (await mcp.POST(req())).json()).result.isError,true);auth={...auth,organizationWide:true};const result=(await (await mcp.POST(req())).json()).result;assert.equal(result.isError,undefined);assert.deepEqual(JSON.parse(result.content[0].text).counts,[]);auth.permissions.delete('email.send');assert.equal((await (await mcp.POST(req())).json()).result.isError,true);});
test('encrypted email keys use fresh nonces and reject tampering, wrong wrapping keys and cross-school copies',async()=>{const key='re_fictionalSendingCredential12345',wrap=btoa('A'.repeat(32)),other=btoa('B'.repeat(32));const first=await credentials.encryptEmailKey(key,wrap,'org'),second=await credentials.encryptEmailKey(key,wrap,'org');assert.notEqual(first.nonce,second.nonce);assert.notEqual(first.encryptedKey,second.encryptedKey);assert.ok(!first.encryptedKey.includes(key));assert.equal(await credentials.decryptEmailKey(first.encryptedKey,first.nonce,wrap,'org'),key);await assert.rejects(()=>credentials.decryptEmailKey(first.encryptedKey,first.nonce,wrap,'other'));await assert.rejects(()=>credentials.decryptEmailKey(first.encryptedKey,first.nonce,other,'org'));const bytes=Buffer.from(first.encryptedKey,'base64');bytes[0]^=1;await assert.rejects(()=>credentials.decryptEmailKey(bytes.toString('base64'),first.nonce,wrap,'org'));assert.equal(credentials.emailEncryptionReady('invalid'),false);});
test('administrator key entry stores ciphertext only, does not return secrets and fails closed outside the authorized school',async()=>{const f=fixture(),key='re_fictionalSendingCredential12345';f.env.EMAIL_CREDENTIAL_ENCRYPTION_KEY=btoa('A'.repeat(32));delete f.env.EMAIL_API_KEY;let auth={organizationWide:true,organizationId:'org',userId:'admin',email:'admin@test.invalid',schoolName:'School',permissions:new Set(['email.manage','email.send','communications.view'])};const route=load('app/api/communications/email/route.ts',{'cloudflare:workers':{env:f.env},'../../../../lib/authorization':{authorize:async()=>auth},'../../../../lib/security':{requireSameOrigin:()=>null,enforceRateLimit:async()=>true,safeMetadata:JSON.stringify},'../../../../lib/email-automation':email,'../../../../lib/email-credentials':credentials});const req=(apiKey=key)=>new Request('https://school.invalid/api/communications/email',{method:'POST',body:JSON.stringify({action:'save_api_key',organizationId:'other',apiKey})});let response=await route.POST(req());assert.equal(response.status,200);assert.ok(!(await response.text()).includes(key));const stored=f.sql.prepare('SELECT * FROM email_provider_credentials').get();assert.equal(stored.organization_id,'org');assert.ok(!JSON.stringify(stored).includes(key));assert.equal(await credentials.schoolEmailApiKey(f.env,'org'),key);assert.equal(await credentials.schoolEmailApiKey(f.env,'other'),null);assert.ok(!JSON.stringify(f.sql.prepare('SELECT * FROM audit_logs').all()).includes(key));const data=await (await route.GET()).json();assert.equal(data.secretConfigured,true);assert.equal(data.canSaveApiKey,true);assert.ok(!JSON.stringify(data).includes(key));assert.ok(!JSON.stringify(data).includes(stored.encrypted_key));assert.equal((await route.POST(req('not-a-key'))).status,400);auth={...auth,organizationWide:false};assert.equal((await route.POST(req())).status,403);auth={...auth,organizationWide:true,organizationId:'other'};assert.equal((await route.POST(req())).status,409);});
test('automatic dispatcher decrypts the saved key server-side and corrupted storage blocks sends instead of falling back',async()=>{const f=fixture(),key='re_fictionalSendingCredential12345';f.env.EMAIL_CREDENTIAL_ENCRYPTION_KEY=btoa('A'.repeat(32));const encrypted=await credentials.encryptEmailKey(key,f.env.EMAIL_CREDENTIAL_ENCRYPTION_KEY,'org');f.sql.prepare('INSERT INTO email_provider_credentials (organization_id,encrypted_key,nonce,updated_by) VALUES(?,?,?,?)').run('org',encrypted.encryptedKey,encrypted.nonce,'admin');await f.enable();let calls=0;await email.processSchoolEmail(f.env,'org',now,async(url,options)=>{assert.equal(options.headers.authorization,'Bearer '+key);return Response.json({id:'enc-'+(++calls)});});assert.equal(calls,3);f.sql.exec("UPDATE email_provider_credentials SET encrypted_key='corrupted'");assert.equal(await credentials.schoolEmailApiKey(f.env,'org'),null);assert.ok((await email.processSchoolEmail(f.env,'org',now)).blocked);});
test('email transport diagnostics classify failures without exposing credentials or provider exception text',()=>{for(const [error,code]of [[new DOMException('private re_secret','TimeoutError'),'EMAIL_TIMEOUT'],[new Error('redirect re_secret https://secret.invalid'),'EMAIL_REDIRECT_MODE'],[new Error('DNS ENOTFOUND re_secret'),'EMAIL_DNS'],[new Error('TLS certificate re_secret'),'EMAIL_TLS'],[new Error('D1 bind failed re_secret'),'EMAIL_STORAGE'],[new TypeError('Illegal invocation re_secret'),'EMAIL_FETCH_BINDING']]){const result=email.emailTransportDiagnostic(error);assert.match(result,new RegExp(code));assert.doesNotMatch(result,/re_secret|secret.invalid/);}});
test('email dispatch uses manual redirects and never follows a provider redirect with its bearer key',async()=>{const f=fixture();await f.enable();let calls=0;await email.processSchoolEmail(f.env,'org',now,async(url,options)=>{calls++;assert.equal(url,'https://api.resend.com/emails');assert.equal(options.redirect,'manual');return new Response(null,{status:307,headers:{location:'https://untrusted.invalid'}});});assert.equal(calls,3);assert.equal(f.sql.prepare("SELECT count(*) n FROM email_outbox WHERE status='failed'").get().n,3);});
test('campus configuration, scope switching and encrypted storage are isolated', async()=>{
 const f=fixture();f.env.EMAIL_CREDENTIAL_ENCRYPTION_KEY=btoa('A'.repeat(32));
 f.sql.exec(`UPDATE campuses SET is_main=1 WHERE id='campus'; INSERT INTO campuses(id,organization_id,name,code) VALUES('hadi','org','Hadi','HADI');
 INSERT INTO staff(id,organization_id,campus_id,employee_number,first_name,phone,designation,joined_on,created_by,email) VALUES('hstaff','org','hadi','H1','Hadi Staff','1','Teacher','2026-01-01','admin','hstaff@hadi.example');`);
 let auth={organizationWide:false,organizationId:'org',userId:'admin',displayName:'Admin',email:'admin@example.com',schoolName:'School',activeCampusId:'hadi',allowedCampusIds:new Set(['hadi']),
 campuses:[{id:'hadi',name:'Hadi',isMain:0}],permissions:new Set(['communications.view','campus.communications.manage'])};
 const base='https://school.invalid/api/communications/email/campus';
 const route=load('app/api/communications/email/campus/route.ts',{'cloudflare:workers':{env:f.env},'../../../../../lib/authorization':{authorize:async()=>auth},
 '../../../../../lib/security':{requireSameOrigin:()=>null,enforceRateLimit:async()=>true},'../../../../../lib/campus-communications':communication,'../../../../../lib/email-campus-storage':storage,
 '../../../../../lib/email-automation':email,'../../../../../lib/email-campus-dispatch':dispatch,'../../../../../lib/email-credentials':credentials});
 const post=(action,values={},expectedCampusId='hadi')=>route.POST(new Request(base,{method:'POST',body:JSON.stringify({action,...values,expectedCampusId})}));
 const campusKey='re_hadiSendingOnlyCredentialA123',oneTimeKey='re_hadiTemporaryVerifyA12345';
 assert.equal((await post('save_api_key',{apiKey:campusKey},'campus')).status,409);
 assert.equal((await post('save_api_key',{apiKey:campusKey})).status,200);
 assert.equal((await post('save_connection',{senderEmail:'notify@hadi.example',senderName:'Hadi'})).status,200);
 const sealed=f.sql.prepare("SELECT * FROM email_campus_connections WHERE campus_id='hadi'").get();
 assert.notEqual(sealed.encrypted_key,campusKey);
 assert.equal(await storage.openCampusEmailSecret(f.env,'org','campus','resend',sealed.encrypted_key,sealed.key_nonce),null);
 assert.equal(await dispatch.resolveCampusEmailSender(f.env,'org','hadi'),null);
 assert.equal((await post('save_preference',{subjectType:'staff',subjectId:'staff',email:'teacher@main.example'})).status,404);
 assert.equal((await post('save_preference',{subjectType:'staff',subjectId:'hstaff',email:'redirect@hadi.example',testAllowed:true})).status,400);
 assert.equal((await post('save_preference',{subjectType:'staff',subjectId:'hstaff',email:'hstaff@hadi.example',testAllowed:true})).status,200);
 const real=globalThis.fetch,checks=[];
 try{
  globalThis.fetch=async(url,options)=>{checks.push([url,options.redirect,options.headers.authorization]);return Response.json({data:[{name:'hadi.example',status:'verified',capabilities:{sending:'enabled'}}]});};
  assert.equal((await post('check_connection',{verificationKey:oneTimeKey})).status,200);
 }finally{globalThis.fetch=real;}
 assert.deepEqual(checks,[['https://api.resend.com/domains?limit=100','manual','Bearer '+oneTimeKey]]);
 const payload=await (await route.GET(new Request(base))).json(),serialized=JSON.stringify(payload);
 assert.equal(payload.campusId,'hadi');assert.equal(payload.senderAuthorized,true);assert.ok(payload.contacts.some(c=>c.id==='hstaff'));
 assert.ok(!payload.contacts.some(c=>c.id==='staff'));assert.ok(!serialized.includes(sealed.encrypted_key));assert.ok(!serialized.includes(campusKey));assert.ok(!serialized.includes(oneTimeKey));
 assert.equal((await dispatch.resolveCampusEmailSender(f.env,'org','hadi')).apiKey,campusKey);
 assert.equal((await dispatch.resolveCampusEmailSender(f.env,'org','campus')),null);
 auth={...auth,email:'admin@managed.haza-sms.invalid'};
 assert.equal((await post('send_connection_test',{testStaffId:'staff'})).status,409);
 const requests=[];
 try{
  globalThis.fetch=async(url,opts)=>{requests.push([url,opts.headers.authorization,JSON.parse(opts.body).to]);return Response.json({id:'hadi-staff-test'});};
  assert.equal((await post('send_connection_test',{testStaffId:'hstaff',email:'ignored@outside.example'})).status,200);
 }finally{globalThis.fetch=real;}
 assert.deepEqual(requests,[['https://api.resend.com/emails','Bearer '+campusKey,['hstaff@hadi.example']]]);
 const queued=f.sql.prepare("SELECT * FROM email_outbox WHERE id LIKE 'campus-email:%'").get();assert.equal(queued.campus_id,'hadi');assert.equal(queued.status,'sent');
 auth={...auth,personalStaff:true};assert.equal((await route.GET(new Request(base))).status,403);
 assert.equal(f.sql.prepare("SELECT sender_email FROM email_connections WHERE organization_id='org'").get().sender_email,'notifications@school.invalid');
 f.sql.close();
});

test('campus dispatch never borrows legacy Main credentials, and sends only its own eligible new events',async()=>{
 const f=fixture();f.env.EMAIL_CREDENTIAL_ENCRYPTION_KEY=btoa('A'.repeat(32));await f.enable();
 f.sql.exec(`UPDATE campuses SET is_main=1 WHERE id='campus'; INSERT INTO campuses(id,organization_id,name,code) VALUES('hadi','org','Hadi','HADI');
 INSERT INTO students(id,organization_id,home_campus_id,admission_number,first_name,enrollment_status) VALUES('hs','org','hadi','HX','Child','active');
 INSERT INTO guardians(id,organization_id,first_name,primary_phone) VALUES('hg','org','Hadi Parent','2');
 INSERT INTO student_guardians(student_id,guardian_id,relationship,receives_financial) VALUES('hs','hg','parent',1);
 INSERT INTO fee_invoices(id,organization_id,campus_id,academic_year_id,student_id,fee_assignment_id,invoice_number,billing_month,issued_on,due_on,created_by,created_at)
 VALUES('hf','org','hadi','year','hs','fa','H001','2026-11','2026-11-01','2026-11-20','admin',1000);
 INSERT INTO email_recipient_preferences(id,organization_id,subject_type,subject_id,email,recorded_by) VALUES('hlegacy','org','guardian','hg','legacy@hadi.example','admin');`);
 assert.ok((await dispatch.processCampusEmail(f.env,'org','hadi',now,async()=>{throw Error('no send');})).blocked);
 await storage.ensureCampusEmailSchema(f.env);
 const {ciphertext,nonce}=await storage.sealCampusEmailSecret(f.env,'org','hadi','resend','re_dedicatedHadiSendingKey12345');
 f.sql.prepare(`INSERT INTO email_campus_connections(id,organization_id,campus_id,sender_name,sender_email,status,encrypted_key,key_nonce)
 VALUES('hc','org','hadi','Hadi','notify@hadi.example','verified',?,?)`).run(ciphertext,nonce);
 f.sql.exec(`INSERT INTO email_campus_rules(organization_id,campus_id,event_code,enabled,enabled_since) VALUES('org','hadi','fee_voucher',1,500);
 INSERT INTO email_campus_preferences(id,organization_id,campus_id,subject_type,subject_id,email,status,source,recorded_by) VALUES('hp','org','hadi','guardian','hg','actual@hadi.example','enabled','profile','admin');
 INSERT INTO email_campus_templates(id,organization_id,campus_id,template_key,purpose,category,subject_template,html_template,text_template)
 VALUES('ht','org','hadi','fee_voucher','Fee','financial','Fee ready','<p>Ready</p>','Ready');`);
 let captured=[];
 const send=async(_url,opts)=>{captured.push({auth:opts.headers.authorization,...JSON.parse(opts.body)});return Response.json({id:'check-'+captured.length});};
 await dispatch.processAllCampusEmail(f.env,'org',now,send);
 assert.ok(captured.some(x=>x.auth==='Bearer re_dedicatedHadiSendingKey12345'&&x.to[0]==='actual@hadi.example'));
 assert.ok(captured.filter(x=>x.auth==='Bearer test-key').every(x=>!x.to[0].endsWith('@hadi.example')));
 assert.ok(captured.filter(x=>x.auth.startsWith('Bearer re_')).every(x=>x.from==='Hadi <notify@hadi.example>'&&x.to[0]==='actual@hadi.example'));
 const count=captured.length;
 await dispatch.processAllCampusEmail(f.env,'org',now+120000,send);assert.equal(captured.length,count);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM email_message_logs WHERE campus_id='hadi' AND id LIKE 'campus-email:%'").get().n,1);
 f.sql.close();
});

test('Main’s existing legacy rule remains authoritative and scoped rules cannot double-send',async()=>{
 const f=fixture();f.env.EMAIL_CREDENTIAL_ENCRYPTION_KEY=btoa('A'.repeat(32));await f.enable();await storage.ensureCampusEmailSchema(f.env);
 f.sql.exec("UPDATE campuses SET is_main=1 WHERE id='campus'");
 const {ciphertext,nonce}=await storage.sealCampusEmailSecret(f.env,'org','campus','resend','re_mainNewSendingCredential1234');
 f.sql.prepare("INSERT INTO email_campus_connections(id,organization_id,campus_id,sender_name,sender_email,status,encrypted_key,key_nonce) VALUES('mc','org','campus','Main','notify@main.example','verified',?,?)").run(ciphertext,nonce);
 f.sql.exec(`INSERT INTO email_campus_rules(organization_id,campus_id,event_code,enabled,enabled_since) VALUES('org','campus','fee_voucher',1,500);
 INSERT INTO email_campus_preferences(id,organization_id,campus_id,subject_type,subject_id,email,status,source,recorded_by) VALUES('mp','org','campus','guardian','guardian','actual@main.example','enabled','profile','admin');
 INSERT INTO email_campus_templates(id,organization_id,campus_id,template_key,purpose,category,subject_template,html_template,text_template) VALUES('mt','org','campus','fee_voucher','Fee','financial','Fee ready','<p>Ready</p>','Ready');`);
 let calls=[];
 const send=async(_url,opts)=>{calls.push(opts.headers.authorization);return Response.json({id:'overlap-'+calls.length});};
 assert.equal((await dispatch.processCampusEmail(f.env,'org','campus',now,send)).sent,0);
 await dispatch.processAllCampusEmail(f.env,'org',now,send);
 assert.ok(calls.length>0&&calls.every(auth=>auth==='Bearer test-key'));
 f.sql.exec("UPDATE email_automation_rules SET enabled=0 WHERE event_code='fee_voucher'");
 assert.equal((await dispatch.processCampusEmail(f.env,'org','campus',now+1000,send)).sent,0);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM email_message_logs WHERE recipient_type='guardian' AND json_extract(payload_json,'$.eventCode')='fee_voucher'").get().n,1);
 f.sql.close();
});

test('campus webhook signatures cannot update another campus log or suppress its preferences',async()=>{
 const f=fixture();f.env.EMAIL_CREDENTIAL_ENCRYPTION_KEY=btoa('B'.repeat(32));await storage.ensureCampusEmailSchema(f.env);
 f.sql.exec("UPDATE campuses SET is_main=1 WHERE id='campus'; INSERT INTO campuses(id,organization_id,name,code) VALUES('hadi','org','Hadi','H'),('branch','org','Branch','B')");
 const values=[['hadi','d91cd9bd-1176-453e-8fc1-35364d380209','hadi-secret-key'],['branch','d91cd9bd-1176-453e-8fc1-35364d380207','branch-secret-key']];
 for(const [id,conn,secret] of values){
  const {ciphertext,nonce}=await storage.sealCampusEmailSecret(f.env,'org',id,'webhook','whsec_'+btoa(secret));
  f.sql.prepare("INSERT INTO email_campus_connections(id,organization_id,campus_id,sender_email,encrypted_webhook,webhook_nonce) VALUES(?,'org',?,?,?,?)").run(conn,id,'notify@'+id+'.example',ciphertext,nonce);
  f.sql.prepare("INSERT INTO email_campus_preferences(id,organization_id,campus_id,subject_type,subject_id,email,status,source,recorded_by) VALUES(?,'org',?,'guardian',?,'same@example.com','enabled','profile','admin')").run('pr-'+id,id,'person-'+id);
  f.sql.prepare("INSERT INTO email_message_logs(id,organization_id,campus_id,recipient_type,recipient_id,recipient_email,subject,provider_message_id,status) VALUES(?,'org',?,'guardian',?,'same@example.com','Test',?,'sent')").run('campus-email:'+id,id,'person-'+id,'provider-'+id);
 }
 const route=load('app/api/communications/email/webhook/route.ts',{'cloudflare:workers':{env:f.env},'../../../../../lib/email-webhook':webhook,'../../../../../lib/email-campus-storage':storage});
 async function event(connection,secret,target){
  const raw=JSON.stringify({type:'email.bounced',data:{email_id:target,from:'notify@hadi.example'}}),stamp=String(Math.floor(Date.now()/1000)),id='event-1';
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const signature=btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(`${id}.${stamp}.${raw}`)))));
  return route.POST(new Request('https://school.invalid/api/communications/email/webhook?connection='+connection,{method:'POST',headers:{'svix-id':id,'svix-timestamp':stamp,'svix-signature':'v1,'+signature},body:raw}));
 }
 const [,hadiId,hadiSecret]=values[0],[,branchId]=values[1];
 assert.equal((await event(branchId,hadiSecret,'provider-branch')).status,401);
 assert.equal((await event(hadiId,hadiSecret,'provider-branch')).status,503);
 assert.equal((await event(hadiId,hadiSecret,'provider-hadi')).status,200);
 assert.equal(f.sql.prepare("SELECT status FROM email_message_logs WHERE campus_id='hadi'").get().status,'bounced');
 assert.equal(f.sql.prepare("SELECT status FROM email_campus_preferences WHERE campus_id='hadi'").get().status,'bounced');
 assert.equal(f.sql.prepare("SELECT status FROM email_message_logs WHERE campus_id='branch'").get().status,'sent');
 assert.equal(f.sql.prepare("SELECT status FROM email_campus_preferences WHERE campus_id='branch'").get().status,'enabled');
 f.sql.close();
});
