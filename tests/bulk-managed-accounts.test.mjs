import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,read,load} from './support/assessment-fixture.mjs';
test('bulk account provisioning counts verified new accounts and excludes existing, archived, test and out-of-campus records',async()=>{
 const f=setup();
 try {
  f.sql.exec(`UPDATE campuses SET code='TMS-MAIN',name='Main Campus',is_main=1 WHERE id='campus';
   UPDATE campuses SET code='TMS-HADI',name='Hadi Campus' WHERE id='campus2';
   UPDATE academic_years SET is_current=1 WHERE id='year';
   UPDATE users SET status='active';
   UPDATE enrollments SET campus_id='campus2' WHERE id='en2';
   INSERT INTO students(id,organization_id,home_campus_id,admission_number,first_name,enrollment_status)
     VALUES ('arch','org','campus','ARCH-1','Archived','archived'),('demo','org','campus','DEMO-1','Demo','active');
   INSERT INTO enrollments(id,organization_id,student_id,academic_year_id,campus_id) VALUES
     ('ear','org','arch','year','campus'),('edemo','org','demo','year','campus');
   INSERT INTO guardians(id,organization_id,first_name,primary_phone) VALUES
     ('g','org','One Guardian',''),('nog','org','No Eligible Child','');
   INSERT INTO student_guardians(student_id,guardian_id,relationship,receives_academic,receives_financial)
     VALUES ('student','g','Father',1,1),('peer','g','Father',1,1),('arch','nog','Father',1,1);
   INSERT INTO staff(id,organization_id,campus_id,employee_number,first_name,phone,designation,joined_on,status,created_by)
     VALUES ('h','org','campus2','EMP-H1','Teaching Person','','Teacher','2025-01-01','active','teacher'),
            ('out','org','campus','EMP-OUT','Inactive','','Staff','2025-01-01','archived','teacher');
   INSERT INTO managed_accounts(id,organization_id,user_id,username,account_type,student_id,password_hash,password_salt,created_by)
     VALUES('keep','org','teacher','existing-student','student','student','existing','salt','teacher');`);
  for(const [key,scope] of [['student','self'],['parent','self'],['teacher','class'],['staff','campus']]){
    f.sql.prepare("INSERT INTO roles(id,organization_id,key,name,scope) VALUES(?,'org',?,?,?)").run('role-'+key,key,key,scope);
    f.sql.prepare("INSERT OR IGNORE INTO permissions(id,code,module,action) VALUES('fixture.view','fixture.view','fixture','view')").run();
    f.sql.prepare("INSERT INTO role_permissions(role_id,permission_id) VALUES(?, 'fixture.view')").run('role-'+key);
  }
  const auth={organizationId:'org',userId:'teacher',organizationWide:true,permissions:new Set(['users.create','fixture.view']),allowedCampusIds:new Set(['campus','campus2'])};
  const passwords=[];
  const route=load(read('app/api/access/bulk-managed/route.ts'),{
   'cloudflare:workers':{env:f.env},'../../../../lib/authorization':{authorize:async()=>auth},'../../../../lib/security':{enforceRateLimit:async()=>true,requireSameOrigin:()=>null},
   '../../../../lib/family-username':load(read('lib/family-username.ts')),
   '../../../../lib/managed-auth':{
    derivePassword:async p=>{passwords.push(p);return {hash:'hashed-only',salt:'salt',iterations:100000};},
    normalizeUsername:s=>s.toLowerCase(),randomTemporaryPassword:()=>crypto.randomUUID(),sha256:async value=>value
   },'../../../../lib/bulk-managed-roster':load(read('lib/bulk-managed-roster.ts')),
  });
  const request=(method='GET',body)=>new Request('https://school.test/api/access/bulk-managed',{method,...(body?{body:JSON.stringify(body)}:{})});
  auth.organizationWide=false;assert.equal((await route.GET(request())).status,403);auth.organizationWide=true;
  const pre=await (await route.GET(request())).json();assert.equal(pre.remaining,3,JSON.stringify(pre));assert.equal(pre.sharedParents,1);
  const runId=crypto.randomUUID();
  assert.equal((await route.POST(request('POST',{runId,token:'old'}))).status,409);
  const done=await route.POST(request('POST',{runId,token:pre.token})),report=await done.json();
  assert.equal(done.status,200,JSON.stringify(report));assert.equal(report.remaining,0);
  assert.equal(report.rows.reduce((n,r)=>n+r.created,0),3);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM campus_memberships cm JOIN organization_memberships om ON om.id=cm.membership_id JOIN managed_accounts ma ON ma.user_id=om.user_id WHERE ma.guardian_id=\'g\'').get().n,2);
  assert.equal(f.sql.prepare("SELECT password_hash FROM managed_accounts WHERE id='keep'").get().password_hash,'existing');
  assert.equal(f.sql.prepare("SELECT count(*) n FROM email_outbox").get().n,0);
  assert.equal(new Set(passwords).size,3);
  const again=await(await route.POST(request('POST',{runId,token:report.token}))).json();assert.equal(again.rows.reduce((n,r)=>n+r.created,0),3);
 }finally{f.sql.close();}
});
test('verified salary roster wins over an active duplicate; accounts already linked stay untouched',()=>{
 const {isolateDuplicateStaff}=load(read('lib/bulk-managed-roster.ts'));
 const rows=isolateDuplicateStaff([{id:'verified',identity:'match',preferred:true},{id:'duplicate',identity:'match'},{id:'old',identity:'match-2',existing:true},{id:'new',identity:'match-2',preferred:true}]);
 assert.equal(rows[0].held,undefined);assert.ok(rows[1].held);
 assert.equal(rows[2].held,undefined);assert.ok(rows[3].held);
});

test('numbering existing family logins is school scoped and preserves credentials on repeat runs', async () => {
  const f = setup();
  try {
    f.sql.exec(`
      UPDATE campuses SET code='TMS-MAIN' WHERE id='campus';
      INSERT INTO guardians(id,organization_id,first_name,primary_phone) VALUES('g','org','Fictional','');
      INSERT INTO student_guardians(student_id,guardian_id,relationship) VALUES('student','g','Parent');
      INSERT INTO managed_accounts(id,organization_id,user_id,username,account_type,guardian_id,password_hash,password_salt,created_by)
        VALUES('parent1','org','teacher','parent-fam-old','parent','g','original','salt','teacher');
    `);
    const auth={organizationId:'org',userId:'teacher',organizationWide:false};
    const api=load(read('app/api/access/family-usernames/route.ts'),{
      '../../../../lib/family-username':load(read('lib/family-username.ts')),
      'cloudflare:workers':{env:f.env},'../../../../lib/authorization':{authorize:async()=>auth},
      '../../../../lib/security':{requireSameOrigin:()=>null}
    });
    const request=()=>new Request('https://school.test/api/access/family-usernames',{method:'POST'});
    assert.equal((await api.POST(request())).status,403);
    auth.organizationWide=true;
    for(let i=0;i<2;i++) assert.equal((await api.POST(request())).status,200);
    const account=f.sql.prepare("SELECT username,password_hash FROM managed_accounts WHERE id='parent1'").get();
    assert.equal(account.username,'tms-main-family-0000001');
    assert.equal(account.password_hash,'original');
    assert.equal(f.sql.prepare("SELECT count(*) n FROM audit_logs WHERE action='account.family_rename'").get().n,1);
  } finally { f.sql.close(); }
});
