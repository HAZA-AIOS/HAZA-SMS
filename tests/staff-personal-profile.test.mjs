import test from "node:test";
import assert from "node:assert/strict";
import {load,read,setup} from "./support/assessment-fixture.mjs";
const helper=load(read("lib/staff-personal-profile.ts"));
const q={id:"a1111111-1111-4111-8111-111111111111",title:"Teaching certificate",institution:"Fixture College",field:"Education",year:"2020"};
const fields={email:"staff-personal@example.test",phone:"+92 3001234567",whatsapp:"0300-1112222",bio:"I enjoy teaching science.",interests:"Reading, robotics",qualifications:[q],revision:""};
function fixture(){
 const t=setup();
 t.sql.exec(`INSERT INTO users(id,email,display_name,status)VALUES('staff-user','sign-in@example.test','Staff User','active');
 INSERT INTO staff(id,organization_id,campus_id,employee_number,first_name,phone,email,designation,joined_on,created_by)
 VALUES('staff','org','campus','E-1','Fictional Teacher','03000000001','official@example.test','Teacher','2022-01-01','teacher'),
 ('peer-staff','org','campus2','E-2','Peer','03000000002','peer@example.test','Teacher','2022-01-01','teacher');
 INSERT INTO managed_accounts(id,organization_id,user_id,username,account_type,staff_id,password_hash,password_salt,must_change_password,created_by)
 VALUES('staff-account','org','staff-user','E-1','staff','staff','hash','salt',0,'teacher');
 INSERT INTO staff_qualifications(id,organization_id,staff_id,degree)VALUES('official','org','staff','School-held degree'),('peer','org','peer-staff','Private peer degree');`);
 t.setAuth({personalStaff:true,identityProvider:"managed",organizationWide:false,managedAccountId:"staff-account",linkedStaffId:"staff",linkedStudentId:null,linkedGuardianId:null,userId:"staff-user",mustChangePassword:false,allowedCampusIds:new Set(["campus"])});
 const stored=new Map();
 t.env.BUCKET={put:async(k,v)=>{stored.set(k,v)},delete:async k=>{stored.delete(k)}};
 const common={
  "cloudflare:workers":{env:t.env},
  "../../../../lib/authorization":{authorize:async()=>t.getAuth()},
  "../../../../lib/security":{enforceRateLimit:async()=>true,safeMetadata:JSON.stringify,requireSameOrigin:r=>r.headers.get("origin")==="https://other.test"?new Response(null,{status:403}):null},
  "../../../../lib/staff-personal-profile":helper,
 };
 return {...t,stored,route:load(read("app/api/account/staff-profile/route.ts"),common),account:load(read("app/api/account/profile/route.ts"),common)};
}
const req=(body=fields,origin="https://school.test")=>new Request("https://school.test/api/account/staff-profile",{method:"PATCH",headers:{"content-type":"application/json",origin},body:JSON.stringify(body)});
test("staff can add and remove their own qualifications without changing school records or login",async()=>{
 const t=fixture();
 try{
  let r=await t.route.GET();assert.equal(r.status,200);assert.match(r.headers.get("cache-control"),/no-store/);
  let b=await r.json();assert.deepEqual(b.profile.qualifications,[]);assert.deepEqual(b.schoolQualifications.map(x=>x.id),["official"]);
  r=await t.route.PATCH(req());assert.equal(r.status,200,await r.clone().text());const first=(await r.json()).profile;
  assert.equal(first.phone,"+923001234567");assert.equal(first.whatsapp,"03001112222");assert.deepEqual(first.qualifications,[q]);
  assert.equal((await t.route.PATCH(req())).status,409);
  r=await t.route.PATCH(req({...fields,qualifications:[],revision:first.revision}));assert.equal(r.status,200);
  b=await (await t.route.GET()).json();assert.deepEqual(b.profile.qualifications,[]);assert.equal(b.schoolQualifications[0].degree,"School-held degree");
  assert.equal(t.sql.prepare("SELECT count(*) n FROM staff_qualifications").get().n,2);
  assert.equal(t.sql.prepare("SELECT email FROM staff WHERE id='staff'").get().email,"official@example.test");
  assert.equal(t.sql.prepare("SELECT email FROM users WHERE id='staff-user'").get().email,"sign-in@example.test");
  const audit=t.sql.prepare("SELECT metadata_json FROM audit_logs WHERE action='staff.personal_profile.update'").get().metadata_json;
  assert.doesNotMatch(audit,/staff-personal@example|0300|science|Teaching certificate/);
 }finally{t.sql.close();}
});
test("staff profile rejects unauthorized roles, foreign campus, cross-origin writes and unapproved fields",async()=>{
 const t=fixture();
 try{
  assert.equal((await t.route.PATCH(req(fields,"https://other.test"))).status,403);
  for(const b of [{...fields,staffId:"peer-staff"},{...fields,baseSalary:1},{...fields,whatsapp:"abc"},{...fields,qualifications:[{...q,verified:true}]},{...fields,qualifications:[q,q]}]){
   assert.equal((await t.route.PATCH(req(b))).status,400);
  }
  assert.equal((await t.account.PATCH(req())).status,403);
  t.setAuth({linkedStaffId:"peer-staff"});assert.equal((await t.route.PATCH(req())).status,403);
  t.setAuth({linkedStaffId:"staff",allowedCampusIds:new Set(["campus2"])});assert.equal((await t.route.GET()).status,403);
  t.setAuth({allowedCampusIds:new Set(["campus"]),personalStaff:false,personalStudent:true});assert.equal((await t.route.PATCH(req())).status,403);
  t.setAuth({personalStaff:true,personalStudent:false,mustChangePassword:true});assert.equal((await t.route.PATCH(req())).status,403);
  assert.equal(t.sql.prepare("SELECT count(*) n FROM staff_personal_profiles").get().n,0);
 }finally{t.sql.close();}
});
test("photo upload verifies the image type and updates only the staff member’s account avatar",async()=>{
 const t=fixture();
 const upload=(bytes)=>{const form=new FormData();form.set("file",new File([bytes],"profile.png",{type:"image/png"}));return new Request("https://school.test/api/account/profile",{method:"POST",body:form});};
 const image=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aTioAAAAASUVORK5CYII=","base64");
 try{
  assert.equal((await t.account.POST(upload(Buffer.from("Not a photo")))).status,400);
  assert.equal(t.stored.size,0);
  const saved=await t.account.POST(upload(image));assert.equal(saved.status,200,await saved.clone().text());
  const avatar=(await saved.json()).avatarAssetId;
  assert.equal(t.stored.size,1);
  assert.equal(t.sql.prepare("SELECT avatar_asset_id FROM users WHERE id='staff-user'").get().avatar_asset_id,avatar);
  assert.equal(t.sql.prepare("SELECT photo_asset_id FROM staff WHERE id='staff'").get().photo_asset_id,null);
  t.setAuth({linkedStaffId:"peer-staff"});assert.equal((await t.account.POST(upload(image))).status,403);
  assert.equal(t.stored.size,1);
 }finally{t.sql.close();}
});
