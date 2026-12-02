import test from 'node:test';
import assert from 'node:assert/strict';
import {load,read,setup} from './support/assessment-fixture.mjs';

const theme=load(read('lib/dashboard-theme.ts'));
const profile=load(read('lib/student-personal-profile.ts'),{'./dashboard-theme':theme});
const lang=load(read('lib/student-ui-language.ts'));
const values={displayName:'My Study Name',appLanguage:'ur',theme:'original-mint',personalEmail:'personal@example.test',personalPhone:'+92 (300) 123-4567'};
function fixture(){
  const t=setup();
  t.sql.exec(`INSERT INTO users(id,email,display_name,phone,status)VALUES('student-user','login@example.test','Official User','03000000001','active'),('peer-user','peer@example.test','Peer','03000000002','active');
    UPDATE students SET enrollment_status='active' WHERE id IN ('student','peer');
    INSERT INTO managed_accounts(id,organization_id,user_id,username,account_type,student_id,password_hash,password_salt,must_change_password,created_by)
    VALUES('mine','org','student-user','S1','student','student','hash','salt',0,'teacher'),('peer-account','org','peer-user','S2','student','peer','hash','salt',0,'teacher');`);
  t.setAuth({personalStudent:true,identityProvider:'managed',managedAccountId:'mine',mustChangePassword:false,userId:'student-user',organizationId:'org',linkedStudentId:'student'});
  const common={'cloudflare:workers':{env:t.env},'../../../../lib/authorization':{authorize:async()=>t.getAuth()},'../../../../lib/security':{enforceRateLimit:async()=>true,requireSameOrigin:request=>request.headers.get('origin')==='https://other.test' ? new Response(null,{status:403}) : null}};
  const route=load(read('app/api/account/student-profile/route.ts'),{...common,'../../../../lib/student-personal-profile':profile});
  const generic=load(read('app/api/account/profile/route.ts'),{...common,'../../../../lib/staff-personal-profile':load(read('lib/staff-personal-profile.ts'))});
  return {...t,route,generic};
}
const patch=(body=values,origin='https://school.test')=>new Request('https://school.test/api/account/student-profile',{method:'PATCH',headers:{'content-type':'application/json',origin},body:JSON.stringify(body)});
test('student can persist and reload five personal fields with no change to official records or sign-in',async()=>{
 const t=fixture();
 try{
  const before=await t.route.GET();assert.equal(before.status,200);assert.equal((await before.json()).profile.displayName,'Official User');
  const response=await t.route.PATCH(patch());assert.equal(response.status,200,await response.clone().text());
  const after=await t.route.GET();assert.deepEqual((await after.json()).profile,{displayName:'My Study Name',appLanguage:'ur',personalEmail:'personal@example.test',personalPhone:'+923001234567'});
  assert.deepEqual({...t.sql.prepare("SELECT email,display_name,phone,dashboard_theme FROM users WHERE id='student-user'").get()},{email:'login@example.test',display_name:'Official User',phone:'03000000001',dashboard_theme:'original-mint'});
  assert.equal(t.sql.prepare("SELECT first_name FROM students WHERE id='student'").get().first_name,'Fictional');
  assert.equal(t.sql.prepare("SELECT username FROM managed_accounts WHERE id='mine'").get().username,'S1');
  assert.equal(t.sql.prepare("SELECT count(*) count FROM student_personal_profiles WHERE account_id='peer-account'").get().count,0);
  const audit=t.sql.prepare("SELECT metadata_json FROM audit_logs WHERE action='account.student_profile.update'").get().metadata_json;
  assert.doesNotMatch(audit,/personal@example|923001234567|My Study Name/);
  assert.equal((await t.route.PATCH(patch({...values,personalPhone:'',personalEmail:''}))).status,200);
  const cleared=(await (await t.route.GET()).json()).profile;
  assert.equal(cleared.personalPhone,'');assert.equal(cleared.personalEmail,'');
 }finally{t.sql.close();}
});
test('foreign origins, other subjects and roles, extra fields, legacy editing and student picture edits are rejected',async()=>{
 const t=fixture();
 try{
  assert.equal((await t.route.PATCH(patch(values,'https://other.test'))).status,403);
  for(const body of [{...values,studentId:'peer'},{...values,email:'different-login@example.test'},{...values,personalPhone:'123abc'},{...values,personalEmail:'abc@invalid'},{...values,appLanguage:'fr'},{...values,theme:'pink'}]){
   assert.equal((await t.route.PATCH(patch(body))).status,400);
  }
  assert.equal((await t.generic.PATCH(patch(values))).status,403);
  assert.equal((await t.generic.POST(patch(values))).status,403);
  t.setAuth({linkedStudentId:'peer'});
  assert.equal((await t.route.PATCH(patch())).status,403);
  assert.equal((await t.route.GET()).status,403);
  t.setAuth({linkedStudentId:'student',organizationId:'other'});
  assert.equal((await t.route.PATCH(patch())).status,403);
  t.setAuth({organizationId:'org',personalStudent:false});
  assert.equal((await t.route.PATCH(patch())).status,403);
  t.setAuth({personalStudent:true,mustChangePassword:true});
  assert.equal((await t.route.PATCH(patch())).status,403);
  assert.equal(t.sql.prepare('SELECT count(*) count FROM student_personal_profiles').get().count,0);
 }finally{t.sql.close();}
});
test('Urdu localizes the student workspace without translating record contents',()=>{
 assert.equal(lang.studentText('ur','Profile settings'),'پروفائل کی ترتیبات');
 assert.equal(lang.studentText('ur','My student dashboard'),'میرا تعلیمی ڈیش بورڈ');
 assert.equal(lang.studentText('en','Profile settings'),'Profile settings');
 assert.equal(lang.studentText('ur','A school-supplied title'),'A school-supplied title');
});

test('student form renders exactly five editable fields in English and Urdu',async()=>{
 const ts=(await import('typescript')).default, React=await import('react'),
       runtime=await import('react/jsx-runtime'), {renderToStaticMarkup}=await import('react-dom/server');
 const exports={};
 const imports={'react':React,'react/jsx-runtime':runtime,'../lib/dashboard-theme':theme,'../lib/student-ui-language':lang};
 new Function('require','exports',ts.transpile(read('app/StudentPersonalProfileForm.tsx'),{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}))(key=>imports[key],exports);
 for(const appLanguage of ['en','ur']){
  const html=renderToStaticMarkup(React.createElement(exports.default,{profile:{displayName:'Fictional',personalEmail:'',personalPhone:'',appLanguage},theme:'dark',onSaved:()=>{},onCancel:()=>{}}));
  assert.deepEqual([...html.matchAll(/(?:<input|<select)[^>]*? name="([^"]+)"/g)].map(m=>m[1]),['displayName','appLanguage','theme','personalEmail','personalPhone']);
  assert.match(html,appLanguage==='ur'?/ذاتی ای میل/:/Personal email/);
  assert.doesNotMatch(html,/password|guardianId|studentId|login@example.test/);
 }
});
