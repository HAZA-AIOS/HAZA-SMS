import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setup,read,load} from './support/assessment-fixture.mjs';
const shared=load(read('lib/campus-communications.ts'));
const campusPerms=load(read('lib/campus-administrator-permissions.ts'));
const policy=load(read('lib/teacher-permissions.ts'));
const c=(id,name,isMain=0)=>({id,name,isMain});

test('communication key encryption cannot move to another organization, campus, channel or purpose',async()=>{
  const secret=btoa('X'.repeat(32)), context={organizationId:'org',campusId:'branch',channel:'email'};
  assert.ok(shared.campusCommunicationCredentialsReady(secret));
  assert.equal(shared.campusCommunicationCredentialsReady('not-a-32-byte-key'),false);
  const token='fictional_provider_key_xxxxxx';
  const seal=await shared.sealCampusCommunicationCredential(secret,context,token);
  assert.equal(await shared.openCampusCommunicationCredential(secret,context,seal),token);
  assert.notEqual(seal.ciphertext,token);
  assert.notEqual(seal.nonce,(await shared.sealCampusCommunicationCredential(secret,context,token)).nonce);
  for(const alternate of [{organizationId:'other'},{campusId:'main'},{channel:'whatsapp'},{purpose:'webhook'}]){
    await assert.rejects(shared.openCampusCommunicationCredential(secret,{...context,...alternate},seal));
  }
  await assert.rejects(shared.openCampusCommunicationCredential(btoa('Y'.repeat(32)),context,seal));
});

test('provider admin scope is derived from the active assigned campus even for sub-campuses',()=>{
 const base={organizationWide:false,activeCampusId:'sub',campuses:[c('main','Main',1),c('sub','Sub Campus')],allowedCampusIds:new Set(['sub']),permissions:new Set(['communications.view','campus.communications.manage'])};
 assert.deepEqual(shared.resolveCampusCommunication(base,'whatsapp'),{campusId:'sub',campusName:'Sub Campus',isMain:false,legacyWorkspace:false,canManage:true,canSend:true});
 for(const override of [{activeCampusId:'main'},{activeCampusId:null},{personalStaff:true},{personalParent:true},{personalStudent:true},{linkedStaffId:'staff'},{permissions:new Set(['communications.view','whatsapp.manage'])}])
   assert.equal(shared.resolveCampusCommunication({...base,...override},'whatsapp'),null);
 const owner={...base,organizationWide:true,permissions:new Set(['communications.view','whatsapp.manage','email.manage','email.send'])};
 assert.equal(shared.resolveCampusCommunication(owner,'email').legacyWorkspace,false);
 assert.equal(shared.resolveCampusCommunication({...owner,activeCampusId:'main'},'email').legacyWorkspace,true);
 assert.equal(shared.resolveCampusCommunication({...owner,activeCampusId:null},'email').campusId,'main');
 assert.equal(shared.resolveCampusCommunication(owner,'whatsapp').canSend,false);
});

test('real managed branch administrator sees both campus tabs but not the existing Main workspace',async()=>{
 const t=setup();
 try{
    t.sql.exec(`UPDATE users SET status='active';
     UPDATE campuses SET is_main=1 WHERE id='campus';
     INSERT INTO organization_memberships(id,organization_id,user_id,status) VALUES('cm','org','teacher','active');
     INSERT INTO roles(id,organization_id,key,name,scope) VALUES('role:org:school_administrator','org','school_administrator','School Administrator','organization');
     INSERT INTO membership_roles(membership_id,role_id,campus_id) VALUES('cm','role:org:school_administrator','campus2');`);
    const auth=load(read('lib/authorization.ts'),{
      './campus-administrator-permissions':campusPerms,'./teacher-permissions':policy,'cloudflare:workers':{env:t.env},
      'next/headers':{cookies:async()=>({get:()=>({value:'campus'})})},
      './managed-auth':{getApplicationIdentity:async()=>({provider:'managed',userId:'teacher',email:'teacher@test.invalid',displayName:'Campus administrator',organizationId:'org'})},
      './subscriptions':{organizationAllowsDashboard:async()=>true},
    });
    await auth.ensureCommunicationAccess('org');
    const route=load(read('app/api/communications/route.ts'),{
      'cloudflare:workers':{env:t.env},'../../../lib/authorization':auth,
      '../../../lib/campus-communications':shared,'../../../lib/security':{},
    });
    const result=await (await route.GET()).json();
    assert.equal(result.activeCampusId,'campus2');
    assert.equal(result.canViewEmail,true);
    assert.equal(result.canViewWhatsApp,true);
    assert.equal(result.canViewLegacyWhatsApp,false);
    assert.equal(result.communicationCampusName,'Second');
 }finally{t.sql.close();}
});

test('account invitations cannot borrow the school sender for an unconfigured branch',async()=>{
 const t=setup();
 try{
  t.sql.exec(`UPDATE campuses SET is_main=1 WHERE id='campus';
   INSERT INTO roles(id,organization_id,key,name,scope) VALUES('invite-role','org','receptionist','Receptionist','campus');`);
  let ready=false;const attempts=[],dispatch=[];
  const a={organizationId:'org',userId:'teacher',organizationWide:true,campuses:[c('campus','Main',1),c('campus2','Branch')],permissions:new Set(['users.create'])};
  const route=load(read('app/api/access/users/route.ts'),{
   '../../../../lib/family-username':load(read('lib/family-username.ts')),
   'cloudflare:workers':{env:t.env},
   '../../../../lib/authorization':{authorize:async()=>a,requireCampusAccess:async()=>null},
   '../../../../lib/managed-auth':{},
   '../../../../lib/security':{requireSameOrigin:()=>null,enforceRateLimit:async()=>true},
   '../../../../lib/email-automation':{composeEmail:()=>({subject:'Invite',html:'Invite',text:'Invite'}),processSchoolEmail:async()=>{dispatch.push('legacy');return {};}},
   '../../../../lib/email-campus-dispatch':{
    resolveCampusEmailSender:async(_env,_org,campus)=>{attempts.push(campus);return campus===null||(ready&&campus==='campus2')?{connection:{},apiKey:'mock'}:null;},
    processCampusEmail:async(_env,_org,campus,_time,_send,id)=>{dispatch.push(campus);t.sql.prepare("UPDATE email_outbox SET status='sent' WHERE id=?").run(id);return {sent:1};},
   },
   '../../../../lib/email-campus-storage':{scopedEmailJobId:()=>`campus-email:${crypto.randomUUID()}`},
  });
  const invite=()=>route.POST(new Request('https://school.test/api/access/users',{method:'POST',body:JSON.stringify({action:'invite_email',email:'new.member@sample.test',displayName:'New Member',roleId:'invite-role',campusId:'campus2'})}));
  assert.equal((await invite()).status,409);assert.deepEqual(attempts,['campus2']);assert.deepEqual(dispatch,[]);
  assert.equal(t.sql.prepare('SELECT count(*) n FROM email_outbox').get().n,0);
  ready=true;const ok=await invite();assert.equal(ok.status,200,await ok.clone().text());assert.deepEqual(dispatch,['campus2']);
  const job=t.sql.prepare('SELECT id,campus_id,status FROM email_outbox').get();
  assert.match(job.id,/^campus-email:/);assert.equal(job.campus_id,'campus2');assert.equal(job.status,'sent');
 }finally{t.sql.close();}
});

test('a standalone campus administrator cannot export an organization backup',async()=>{
  const backup=load(read('app/api/security/backups/route.ts'),{
    'node:crypto':await import('node:crypto'),
    'cloudflare:workers':{env:{}},
    '../../../../lib/authorization':{authorize:async()=>({organizationWide:false})},
    '../../../../lib/security':{requireSameOrigin:()=>null},
  });
  assert.equal((await backup.POST(new Request('https://school.test/api/security/backups',{method:'POST'}))).status,403);
});
