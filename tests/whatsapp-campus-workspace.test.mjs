import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,read,load} from './support/assessment-fixture.mjs';

const common=load(read('lib/campus-communications.ts')),wa=load(read('lib/whatsapp-campus.ts')),onboard=load(read('lib/whatsapp-onboarding.ts'));
const base='https://school.invalid/api/communications/whatsapp/campus';
const names=['communications.view','campus.communications.manage'];
const creds=(waba,sender,phone,secret)=>({action:'save_connection',businessAccountId:waba,phoneNumberId:sender,displayPhoneNumber:phone,accessToken:secret,appSecret:'mock_secret_25_chars_long',verifyToken:'demo_verify_token_987654321'});
function fixture(){
 const t=setup();t.env.EMAIL_CREDENTIAL_ENCRYPTION_KEY=Buffer.alloc(32,42).toString('base64');t.env.WHATSAPP_ACCESS_TOKEN='legacy-main-must-never-send';
 t.sql.exec(`UPDATE campuses SET is_main=1 WHERE id='campus';
  INSERT INTO staff(id,organization_id,campus_id,first_name,phone,employee_number,designation,joined_on,created_by) VALUES
   ('mainStaff','org','campus','Main Staff','03000000001','SMAIN','Teacher','2026-01-01','teacher'),
   ('hadiStaff','org','campus2','Hadi Staff','03000000002','SHADI','Teacher','2026-01-01','teacher'),
   ('otherStaff','other','foreign','Other Staff','03000000003','SOTHER','Teacher','2026-01-01','teacher');
  INSERT INTO whatsapp_connections(id,organization_id,business_account_id,phone_number_id,status,created_by) VALUES('legacy','org','77777','66666','connected','teacher');`);
 let campus='campus2',allows=true,owner=false;
 const auth=async()=>({
 ...t.getAuth(),organizationId:'org',userId:'teacher',activeCampusId:campus,linkedStudentId:null,organizationWide:owner,allowedCampusIds:new Set([campus]),campuses:[{id:'campus',name:'Main',isMain:1},{id:'campus2',name:'Hadi',isMain:0}],
 permissions:new Set(owner?['communications.view','whatsapp.manage','whatsapp.send']:allows?names:['communications.view']),
 });
 const deps={'cloudflare:workers':{env:t.env},'../../../../../lib/authorization':{authorize:auth},'../../../../../lib/security':{requireSameOrigin:()=>null,enforceRateLimit:async()=>true},
 '../../../../../lib/campus-communications':common,'../../../../../lib/whatsapp-campus':wa,'../../../../../lib/whatsapp-onboarding':onboard};
 const route=load(read('app/api/communications/whatsapp/campus/route.ts'),deps);
 const webhook=load(read('app/api/communications/whatsapp/campus/webhook/route.ts'),{'cloudflare:workers':{env:t.env},'../../../../../../lib/campus-communications':common,'../../../../../../lib/whatsapp-campus':wa});
 const legacy=load(read('app/api/communications/whatsapp/route.ts'),{'cloudflare:workers':{env:t.env},'../../../../lib/authorization':{authorize:auth},'../../../../lib/security':{requireSameOrigin:()=>null,enforceRateLimit:async()=>true,safeMetadata:JSON.stringify},'../../../../lib/whatsapp-test-fixtures':load(read('lib/whatsapp-test-fixtures.ts'))});
 return {...t,route,webhook,legacy,setCampus:v=>campus=v,revoke:()=>allows=false,owner:()=>owner=true,post:body=>route.POST(new Request(base,{method:'POST',body:JSON.stringify({expectedCampusId:campus,...body})}))};
}
const postWith=(ctx,id)=>ctx.post({action:'send_template',subjectType:'staff',subjectId:'hadiStaff',templateName:'campus_notice',language:'en',requestId:id||crypto.randomUUID()});
test('campus workspace isolates credentials, recipients, sends, and the legacy sender',async()=>{
 const t=fixture(),original=global.fetch,calls=[];
 global.fetch=async(url,opts={})=>{
  calls.push({url,auth:opts.headers?.authorization,body:opts.body&&JSON.parse(opts.body)});
  if(url.includes('/80002/phone_numbers'))return Response.json({data:[{id:'90002',display_phone_number:'+92 300 5000002',verified_name:'Branch'}]});
  if(url.includes('/80002/message_templates'))return Response.json({data:[
   {name:'campus_notice',language:'en',category:'UTILITY',status:'APPROVED',components:[{type:'BODY',text:'A school notice.'}]},
   {name:'variables',language:'en',category:'UTILITY',status:'APPROVED',components:[{type:'BODY',text:'Hello {{1}}'}]},
   {name:'draft',language:'en',category:'UTILITY',status:'PENDING',components:[{type:'BODY',text:'Pending.'}]},
  ]});
  if(url.includes('/90002/messages'))return Response.json({messages:[{id:'wamid.fixture'}]});
  throw new Error('Unexpected provider call');
 };
 try{
  const ready=await(await t.route.GET()).json();assert.deepEqual(ready.contacts.map(x=>x.id),['hadiStaff']);assert.equal(ready.connection,null);
  assert.equal((await postWith(t)).status,409);
  assert.equal((await t.post({...creds('80002','90002','+923005000002','branch_access_token_mock_fixture'),expectedCampusId:'campus'})).status,409);
  assert.equal((await t.post(creds('77777','66666','+923005000002','branch_access_token_mock_fixture'))).status,409);
  assert.equal((await t.post(creds('80002','90002','+923005000002','branch_access_token_mock_fixture'))).status,200);
  const encrypted=t.sql.prepare('SELECT ciphertext,nonce FROM campus_whatsapp_connections').get();
  assert.ok(encrypted.ciphertext&&!encrypted.ciphertext.includes('branch_access_token'));
  await assert.rejects(common.openCampusCommunicationCredential(t.env.EMAIL_CREDENTIAL_ENCRYPTION_KEY,{organizationId:'org',campusId:'campus',channel:'whatsapp'},encrypted));
  assert.equal((await t.post({action:'check_connection'})).status,200);
  assert.deepEqual((await(await t.post({action:'list_templates'})).json()).templates.map(x=>x.name),['campus_notice']);
  assert.equal((await t.post({action:'save_consent',subjectType:'staff',subjectId:'mainStaff',consentStatus:'opted_in',proof:'test'})).status,400);
  assert.equal((await postWith(t)).status,403);
  assert.equal((await t.post({action:'save_consent',subjectType:'staff',subjectId:'hadiStaff',consentStatus:'opted_in',proof:'fixture approval'})).status,200);
  const requestId=crypto.randomUUID();
  const [r1,r2]=await Promise.all([postWith(t,requestId),postWith(t,requestId)]);
  assert.deepEqual([r1.status,r2.status].sort(),[200,409]);
  const sends=calls.filter(x=>x.url.endsWith('/messages'));
  assert.equal(sends.length,1);
  assert.equal(sends[0].auth,'Bearer branch_access_token_mock_fixture');
  assert.equal(sends[0].body.to,'923000000002');
  assert.ok(calls.every(x=>!String(x.auth).includes('legacy-main-must-never-send')));
  const snapshot=await(await t.route.GET()).json();assert.equal(snapshot.messages.length,1);
  assert.doesNotMatch(JSON.stringify(snapshot),/branch_access_token|ciphertext|nonce|demo_verify_token/);
  const cb=base+'/webhook?connection='+snapshot.connection.id;
  let payload=JSON.stringify({entry:[{id:'80002',changes:[{value:{metadata:{phone_number_id:'90002'},statuses:[{id:'wamid.fixture',status:'delivered'}]}}]}]});
  const hkey=await crypto.subtle.importKey('raw',new TextEncoder().encode('mock_secret_25_chars_long'),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const sig='sha256='+Buffer.from(await crypto.subtle.sign('HMAC',hkey,new TextEncoder().encode(payload))).toString('hex');
  assert.equal((await t.webhook.POST(new Request(cb,{method:'POST',body:payload}))).status,401);
  assert.equal((await t.webhook.POST(new Request(cb,{method:'POST',body:payload,headers:{'x-hub-signature-256':sig}}))).status,200);
  assert.equal(t.sql.prepare('SELECT status FROM campus_whatsapp_delivery').get().status,'delivered');
  t.owner();assert.equal((await t.legacy.GET()).status,403);
  t.setCampus('campus');assert.equal((await t.legacy.GET()).status,200);
  const main=await(await t.route.GET()).json();assert.deepEqual(main.contacts.map(x=>x.id),['mainStaff']);assert.equal(main.connection,null);assert.equal(main.messages.length,0);
  assert.equal((await t.post(creds('80002','90002','+923005000002','main_access_token_mock_fixture'))).status,409);
 }finally{global.fetch=original;t.sql.close();}
});
test('sender setup is unavailable to ordinary users and fails closed without encryption',async()=>{
 const t=fixture();try{
  t.env.EMAIL_CREDENTIAL_ENCRYPTION_KEY=undefined;
  const state=await(await t.route.GET()).json();assert.equal(state.credentialStorageReady,false);
  assert.equal((await t.post(creds('80002','90002','+923005000002','branch_access_token_mock_fixture'))).status,409);
  t.revoke();assert.equal((await t.route.GET()).status,403);assert.equal((await t.post({action:'check_connection'})).status,403);
 }finally{t.sql.close();}
});
