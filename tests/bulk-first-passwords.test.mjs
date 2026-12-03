import test from 'node:test';
import assert from 'node:assert/strict';
import {load,read,setup} from './support/assessment-fixture.mjs';
const security=load(read('lib/security.ts'),{'cloudflare:workers':{env:{}}});
const hashing=load(read('lib/managed-auth.ts'),{
  'cloudflare:workers':{env:{}},'next/headers':{},'../app/chatgpt-auth':{},
});

function fixture(passwords=hashing){
  const f=setup();f.admin();f.setAuth({allowedCampusIds:new Set(['campus','campus2']),permissions:new Set(['users.edit'])});
  f.sql.exec(`UPDATE academic_years SET is_current=1;
    INSERT INTO guardians(id,organization_id,first_name,primary_phone) VALUES('g','org','Guardian','');
    INSERT INTO student_guardians(student_id,guardian_id,relationship,receives_academic)
      VALUES('student','g','Parent',1),('peer','g','Parent',1);
    INSERT INTO staff(id,organization_id,campus_id,employee_number,first_name,phone,designation,joined_on,status,created_by)
      VALUES('staff','org','campus','EMP-1','Test','','Teacher','2026-01-01','active','teacher');`);
  for(const kind of ['student','parent','teacher','principal'])
    f.sql.prepare("INSERT INTO roles(id,organization_id,key,name,scope) VALUES(?,'org',?,?,?)").run(kind,kind,kind,kind==='principal'?'organization':'self');
  function account(id,kind,link,personal=false){
    const field={student:'student_id',teacher:'staff_id',parent:'guardian_id'}[kind];
    f.sql.prepare("INSERT INTO users(id,email,display_name,status) VALUES(?,?,?,'active')").run(id,id+'@example.invalid',id);
    f.sql.prepare("INSERT INTO organization_memberships(id,organization_id,user_id,status) VALUES(?,'org',?,'active')").run(id,id);
    f.sql.prepare("INSERT INTO membership_roles(membership_id,role_id,campus_id) VALUES(?,?,'campus')").run(id,kind);
    f.sql.prepare(`INSERT INTO managed_accounts(id,organization_id,user_id,username,account_type,${field},password_hash,password_salt,must_change_password,created_by) VALUES(?,'org',?,?,?,?, 'old',?,?,'teacher')`)
      .run(id,id,id,kind==='teacher'?'staff':kind,link,'original-salt-'+id,personal?0:1);
  }
  account('s1','student','student');account('s2','student','peer',true);account('p1','parent','g');account('t1','teacher','staff');
  const route=load(read('app/api/access/first-passwords/route.ts'),{
    'cloudflare:workers':{env:f.env},'../../../../lib/security':security,'../../../../lib/managed-auth':passwords,
    '../../../../lib/authorization':{authorize:async p=>f.getAuth().permissions.has(p)?f.getAuth():null},
  });
  async function call(kind,schoolClass='',body, campus='campus',crossSite=false){
    const url='https://school.test/api/access/first-passwords?'+new URLSearchParams({campus,class:schoolClass,type:kind});
    const req=new Request(url,body?{method:'POST',headers:{'content-type':'application/json','sec-fetch-site':crossSite?'cross-site':'same-origin'},body:JSON.stringify(body)}:{});
    return body?route.POST(req):route.GET(req);
  }
  return {...f,call,account};
}
test('campus and class filters isolate first-time students, distinct families and actual class or subject teachers',async()=>{
  const f=fixture();try{
    const counts=async(k,c='',campus='campus')=>(await f.call(k,c,undefined,campus)).json();
    const students=await counts('student');assert.equal(students.eligible,1);assert.equal(students.personal,1);
    assert.equal((await counts('parent')).eligible,1);assert.equal((await counts('parent','wrong')).eligible,1);
    assert.equal((await counts('teacher','class')).eligible,1);assert.equal((await counts('teacher','wrong')).eligible,0);
    f.sql.exec("INSERT INTO class_teacher_assignments(id,organization_id,academic_year_id,campus_id,staff_id,class_id,scope_key,assigned_by) VALUES('cta','org','year','campus','staff','wrong','w','teacher')");
    assert.equal((await counts('teacher','wrong')).eligible,1);
    assert.equal((await f.call('parent','',undefined,'campus2')).status,400);
    f.setAuth({activeCampusId:null});
    assert.equal((await counts('parent','','campus2')).eligible,0);
    assert.equal((await f.call('parent','class',undefined,'campus2')).status,400);
    f.sql.exec("UPDATE enrollments SET status='withdrawn' WHERE student_id='peer'");
    assert.equal((await counts('parent','wrong')).eligible,0);
    f.sql.exec("INSERT INTO membership_roles(membership_id,role_id) VALUES('t1','principal')");
    assert.equal((await counts('teacher')).eligible,0);
    f.setAuth({organizationWide:false});assert.equal((await f.call('student')).status,403);
  }finally{f.sql.close();}
});
test('batch issuance is scoped, retryable and does not replace personal passwords or disclose uncommitted credentials',async()=>{
  const f=fixture();try{
    const plan=await(await f.call('student','class',{action:'prepare'})).json();
    assert.equal(plan.tickets.length,1);
    const body={...plan,action:'issue'};
    assert.equal((await f.call('student','class',body,'campus',true)).status,403);
    assert.equal((await(await f.call('teacher','',body)).json()).credentials.length,0);
    f.sql.exec("INSERT INTO managed_account_sessions(id,organization_id,account_id,token_hash,expires_at) VALUES('session','org','s1','opaque',9999999999999)");
    const first=await f.call('student','class',body);
    assert.match(first.headers.get('cache-control'),/no-store/);
    const {credentials}=await first.json();assert.equal(credentials.length,1);
    const pw=credentials[0].password,account=f.sql.prepare("SELECT * FROM managed_accounts WHERE id='s1'").get();
    assert.equal(await hashing.verifyPassword(pw,account.password_salt,account.password_hash,account.password_iterations),true);
    assert.notEqual(account.password_hash,pw);assert.equal(account.must_change_password,1);
    assert.equal(f.sql.prepare("SELECT count(*) n FROM managed_account_sessions").get().n,0);
    assert.deepEqual((await(await f.call('student','class',body)).json()).credentials,credentials);
    assert.equal(f.sql.prepare("SELECT count(*) n FROM audit_logs WHERE action='account.bulk_first_password'").get().n,1);
    const other={...body,key:hashing.randomTemporaryPassword()};
    assert.equal((await(await f.call('student','class',other)).json()).skipped,1);
    f.sql.exec("UPDATE managed_accounts SET must_change_password=0 WHERE id='s1'");
    assert.equal((await(await f.call('student','class',body)).json()).credentials.length,0);
    assert.equal(f.sql.prepare("SELECT password_hash FROM managed_accounts WHERE id='s2'").get().password_hash,'old');
  }finally{f.sql.close();}
});
test('one roster selection can issue distinct passwords to more than one thousand accounts across automatic batches',async()=>{
  // Exercise the real roster, HMAC, transactions and audit for every row. PBKDF2 is covered above.
  const f=fixture({...hashing,derivePassword:async password=>({hash:await hashing.sha256(password),salt:crypto.randomUUID(),iterations:100000})});
  try{
    const student=f.sql.prepare("INSERT INTO students(id,organization_id,home_campus_id,admission_number,first_name) VALUES(?,'org','campus',?,'Sample')");
    const enrollment=f.sql.prepare("INSERT INTO enrollments(id,organization_id,student_id,academic_year_id,campus_id,class_id) VALUES(?,'org',?,'year','campus','class')");
    f.sql.exec('BEGIN');
    for(let n=0;n<1000;n++){
      const id='many-'+n;student.run(id,id);enrollment.run(id,id);f.account('login-'+n,'student',id);
    }
    f.sql.exec('COMMIT');
    const {key,tickets}=await(await f.call('student','class',{action:'prepare'})).json();assert.equal(tickets.length,1001);
    const issued=new Set();
    for(let start=0;start<tickets.length;start+=12){
      const batch=await(await f.call('student','class',{action:'issue',key,tickets:tickets.slice(start,start+12)})).json();
      assert.equal(batch.skipped,0);
      for(const row of batch.credentials) issued.add(row.password);
    }
    assert.equal(issued.size,1001);
    assert.equal(f.sql.prepare("SELECT count(*) n FROM audit_logs WHERE action='account.bulk_first_password'").get().n,1001);
  }finally{f.sql.close();}
});
