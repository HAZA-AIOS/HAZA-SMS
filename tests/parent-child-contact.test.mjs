import test from "node:test";
import assert from "node:assert/strict";
import {load,read,setup} from "./support/assessment-fixture.mjs";
const contactLib=load(read("lib/parent-child-contact.ts"));
const fields={phone:"+92 300 1234567",email:"child@example.test",homeAddress:"14 Test Road\nVehari",revision:""};
const req=(id,body,origin="https://school.test")=>new Request("https://school.test/api/parent-workspace/child-contact?studentId="+id,body===undefined?{}:{method:"PATCH",headers:{"content-type":"application/json",origin},body:JSON.stringify(body)});
function fixture(){
 const t=setup();
 t.sql.exec(`UPDATE students SET enrollment_status='active' WHERE id IN ('student','peer','outsider');
 UPDATE students SET phone='03001111111',email='official@example.test',address_line1='Original address' WHERE id='student';
 INSERT INTO users(id,email,display_name,status)VALUES('guardian-user','login@example.test','Guardian','active');
 INSERT INTO guardians(id,organization_id,first_name,primary_phone,email,status)VALUES('guardian','org','Guardian','03002222222','guardian@example.test','active');
 INSERT INTO student_guardians(student_id,guardian_id,relationship,legal_guardian,receives_academic,receives_financial)VALUES('student','guardian','Parent',1,1,1),('peer','guardian','Parent',1,0,1);
 INSERT INTO managed_accounts(id,organization_id,user_id,username,account_type,guardian_id,password_hash,password_salt,must_change_password,created_by)VALUES('parent-account','org','guardian-user','FAMILY-1','parent','guardian','hash','salt',0,'teacher');`);
 t.setAuth({personalParent:true,identityProvider:"managed",managedAccountId:"parent-account",linkedGuardianId:"guardian",linkedStudentId:null,linkedStaffId:null,userId:"guardian-user",mustChangePassword:false,permissions:new Set(["portal.view"])});
 const route=load(read("app/api/parent-workspace/child-contact/route.ts"),{
  "cloudflare:workers":{env:t.env},
  "../../../../lib/authorization":{authorize:async p=>t.getAuth().permissions.has(p)?t.getAuth():null},
  "../../../../lib/security":{enforceRateLimit:async()=>true,requireSameOrigin:r=>r.headers.get("origin")==="https://other.test"?new Response(null,{status:403}):null},
  "../../../../lib/parent-child-contact":contactLib,
 });
 return {...t,route};
}
test("parent edits only the linked child's family contact fields; official profile and credentials remain unchanged",async()=>{
 const t=fixture();
 try{
  const initial=await t.route.GET(req("student")); assert.equal(initial.status,200);
  const start=(await initial.json()).contact;
  assert.equal(start.phone,"03001111111");assert.equal(start.email,"official@example.test");assert.match(start.homeAddress,/Original address/);
  const saved=await t.route.PATCH(req("student",fields));assert.equal(saved.status,200,await saved.clone().text());
  const value=(await saved.json()).contact;
  assert.match(value.revision,/^[a-f0-9-]{36}$/);assert.equal(value.phone,"+923001234567");
  assert.deepEqual((await (await t.route.GET(req("student"))).json()).contact,{...value,studentId:"student",studentName:"Fictional"});
  assert.equal((await t.route.PATCH(req("student",fields))).status,409);
  assert.equal(t.sql.prepare("SELECT count(*) count FROM audit_logs WHERE action='student.family_contact.update'").get().count,1);
  assert.doesNotMatch(t.sql.prepare("SELECT metadata_json FROM audit_logs WHERE action='student.family_contact.update'").get().metadata_json,/child@example|Test Road|92300/);
  assert.deepEqual({...t.sql.prepare("SELECT phone,email,address_line1,admission_number FROM students WHERE id='student'").get()},{phone:"03001111111",email:"official@example.test",address_line1:"Original address",admission_number:"S1"});
  assert.equal(t.sql.prepare("SELECT email FROM guardians WHERE id='guardian'").get().email,"guardian@example.test");
  assert.equal(t.sql.prepare("SELECT email FROM users WHERE id='guardian-user'").get().email,"login@example.test");
  assert.equal((await t.route.PATCH(req("student",{phone:"",email:"",homeAddress:"",revision:value.revision}))).status,200);
  assert.equal((await (await t.route.GET(req("student"))).json()).contact.email,"");
 }finally{t.sql.close();}
});
test("role, tenant, linked child, guardian grant, and approved field list are enforced on the server",async()=>{
 const t=fixture();
 try{
  for(const id of ["peer","outsider","not-a-child"]){
   assert.equal((await t.route.GET(req(id))).status,403);
   assert.equal((await t.route.PATCH(req(id,fields))).status,403);
  }
  assert.equal((await t.route.PATCH(req("student",fields,"https://other.test"))).status,403);
  for(const body of [{...fields,campusId:"campus2"},{...fields,admissionNumber:"S2"},{...fields,email:"not-an-email"},{...fields,phone:"abc"},{...fields,homeAddress:"x".repeat(601)}])
   assert.equal((await t.route.PATCH(req("student",body))).status,400);
  t.setAuth({personalParent:false,personalStudent:true});
  assert.equal((await t.route.PATCH(req("student",fields))).status,403);
  t.setAuth({personalParent:true,personalStudent:false,organizationId:"other"});
  assert.equal((await t.route.PATCH(req("student",fields))).status,403);
  t.setAuth({organizationId:"org"});
  t.sql.exec("UPDATE student_guardians SET legal_guardian=0 WHERE student_id='student'");
  assert.equal((await t.route.PATCH(req("student",fields))).status,403);
  t.sql.exec("UPDATE student_guardians SET legal_guardian=1 WHERE student_id='student'; UPDATE guardians SET status='inactive' WHERE id='guardian'");
  assert.equal((await t.route.PATCH(req("student",fields))).status,403);
  assert.equal(t.sql.prepare("SELECT count(*) count FROM student_family_contacts").get().count,0);
 }finally{t.sql.close();}
});
test("only staff with student-edit permission in the child’s campus can read the family-supplied contact card",async()=>{
 const t=fixture();
 try{
  assert.equal((await t.route.PATCH(req("student",fields))).status,200);
  const office=load(read("app/api/students/[id]/route.ts"),{
   "cloudflare:workers":{env:t.env},
   "../../../../lib/authorization":{authorize:async p=>t.getAuth().permissions.has(p)?t.getAuth():null,requireCampusAccess:async(a,c)=>a.allowedCampusIds.has(c)?null:new Response(null,{status:403})},
   "../../../../lib/student-fee-summary":{studentMonthlyFee:async()=>null},
   "../../../../lib/student-admission":{},
   "../../../../lib/security":{requireSameOrigin:()=>null},
  });
  const record=()=>office.GET(new Request("https://school.test/api/students/student"),{params:Promise.resolve({id:"student"})});
  t.setAuth({personalParent:false,userId:"teacher",permissions:new Set(["students.view"]),allowedCampusIds:new Set(["campus"])});
  assert.equal((await (await record()).json()).familyContact,null);
  t.setAuth({permissions:new Set(["students.view","students.edit"])});
  const shown=await record();assert.match(shown.headers.get("cache-control"),/no-store/);
  assert.deepEqual((await shown.json()).familyContact,{phone:"+923001234567",email:"child@example.test",home_address:"14 Test Road\nVehari"});
  t.setAuth({allowedCampusIds:new Set(["campus2"])});
  assert.equal((await record()).status,403);
 }finally{t.sql.close();}
});
