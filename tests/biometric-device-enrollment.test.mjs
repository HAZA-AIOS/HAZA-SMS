import test from 'node:test';import assert from 'node:assert/strict';import{DatabaseSync}from'node:sqlite';import{readdirSync}from'node:fs';import{read,load}from'./support/assessment-fixture.mjs';
function fixture(){const sql=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('../drizzle',import.meta.url)).filter(f=>/^\d{4}_.*sql$/.test(f)).sort())sql.exec(read('drizzle/'+f));sql.exec("PRAGMA foreign_keys=OFF;INSERT INTO organizations(id,name,slug) VALUES('org','School','school');INSERT INTO users(id,email,display_name)VALUES('admin','a@test.invalid','Admin'),('teacher','t@test.invalid','Teacher');INSERT INTO campuses(id,organization_id,name,code)VALUES('campus','org','Main','M');INSERT INTO staff(id,organization_id,campus_id,employee_number,first_name,phone,designation,joined_on,created_by)VALUES('staff','org','campus','S1','Teacher','000','Teacher','2026-01-01','admin'),('peer','org','campus','S2','Peer','000','Teacher','2026-01-01','admin');");
let auth={organizationId:'org',userId:'admin',permissions:new Set(['staff_attendance.manage','staff_attendance.view']),organizationWide:true,attendanceDeviceAdminCampuses:new Set(['campus']),allowedCampusIds:new Set(['campus']),linkedStaffId:null,personalStaff:false,displayName:'Admin'};
const prepare=query=>{let args=[];const run=(method)=>{const values=[];const q=query.replace(/\?(\d+)/g,(_,n)=>{values.push(args[n-1]);return'?'});return sql.prepare(q)[method](...values)};return{bind(...a){args=a;return this},async first(){return run('get')||null},async all(){return{results:run('all')}},async run(){return{meta:{changes:Number(run('run').changes)}}}}};
const env={BIOMETRIC_ENCRYPTION_KEY:'fictional-test-key',DB:{prepare,async batch(stmts){sql.exec('BEGIN');try{const out=[];for(const s of stmts)out.push(await s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}}};
const api=load(read('app/api/biometrics/device-enrollment/route.ts'),{'cloudflare:workers':{env},'../../../../lib/authorization':{authorize:async p=>auth.permissions.has(p)?auth:null},'../../../../lib/security':{requireSameOrigin:()=>null,enforceRateLimit:async()=>true}});
const general=load(read('app/api/biometrics/route.ts'),{'cloudflare:workers':{env},'../../../lib/authorization':{authorize:async p=>auth.permissions.has(p)?auth:null},'../../../lib/security':{requireSameOrigin:()=>null,enforceRateLimit:async()=>true},'../../../lib/attendance-geofence':load(read('lib/attendance-geofence.ts')),'../../../lib/biometric-crypto':{},'../../../lib/biometric-liveness':{},'../../../lib/biometric-security':{}});
const student=load(read('app/api/biometrics/students/route.ts'),{
 'cloudflare:workers':{env},
 '../../../../lib/authorization':{authorize:async p=>auth.permissions.has(p)?auth:null,requireCampusAccess:async(a,id)=>a.allowedCampusIds.has(id)?null:new Response(null,{status:403})},
 '../../../../lib/security':{requireSameOrigin:()=>null,enforceRateLimit:async()=>true,safeMetadata:JSON.stringify},
 '../../../../lib/biometric-crypto':{decryptDescriptor:async()=>Array(128).fill(0)},
 '../../../../lib/biometric-liveness':{issueLivenessChallenge:async id=>({token:'fixture-'+id,challenge:'turn_left',expiresAt:Date.now()+60_000}),verifyLivenessChallenge:async(token,id)=>({ok:token==='fixture-'+id})},
 '../../../../lib/biometric-security':{assertBiometricDeviceAvailable:async()=>({ok:true}),biometricSecurityRules:async()=>({challenge_ttl_seconds:60,review_confidence_threshold:.5}),storeLivenessChallenge:async()=>{},consumeLivenessChallenge:async()=>true,recordBiometricFailure:async()=>({locked:false}),recordBiometricSuccess:async()=>{}},
 '../../../../lib/student-attendance-device':load(read('lib/student-attendance-device.ts'))
});
return{sql,env,api,general,student,setAuth:a=>auth={...auth,...a},staff:()=>auth={...auth,userId:'teacher',displayName:'Teacher',organizationWide:false,personalStaff:true,linkedStaffId:'staff',permissions:new Set(['staff_attendance.view'])}};}
const req=body=>new Request('https://school.test/api/biometrics/device-enrollment',{method:'POST',body:JSON.stringify(body),headers:{'content-type':'application/json'}});
async function invite(t){const r=await t.api.POST(req({action:'create',staffId:'staff'}));assert.equal(r.status,200);const d=await r.json();return new URL(d.url).hash.split('=')[1];}
test('QR enrollment creates a hashed single-use invite and binds device to signed-in staff',async()=>{const t=fixture();try{const token=await invite(t);assert.notEqual(t.sql.prepare('SELECT token_hash FROM biometric_device_invites').get().token_hash,token);t.staff();const r=await t.api.POST(req({action:'redeem',token,deviceIdentifier:'fictional-mobile-device-123'}));assert.equal(r.status,200,await r.clone().text());const d=t.sql.prepare('SELECT owner_staff_id,owner_user_id,campus_id FROM biometric_devices').get();assert.equal(d.owner_staff_id,'staff');assert.equal(d.owner_user_id,'teacher');assert.equal(d.campus_id,'campus');assert.equal((await t.api.POST(req({action:'redeem',token,deviceIdentifier:'fictional-mobile-device-123'}))).status,200);assert.equal((await t.api.POST(req({action:'redeem',token,deviceIdentifier:'another-mobile-device-456'}))).status,409);assert.equal(t.sql.prepare('SELECT count(*) n FROM biometric_devices').get().n,1);}finally{t.sql.close();}});
test('QR enrollment rejects wrong staff, expired token and unauthorized generator',async()=>{const t=fixture();try{const token=await invite(t);t.staff();assert.equal((await t.api.POST(req({action:'create',staffId:'staff'}))).status,403);t.setAuth({linkedStaffId:'peer'});assert.equal((await t.api.POST(req({action:'redeem',token,deviceIdentifier:'fictional-mobile-device-123'}))).status,409);t.setAuth({linkedStaffId:'staff'});t.sql.exec('UPDATE biometric_device_invites SET expires_at=0');assert.equal((await t.api.POST(req({action:'redeem',token,deviceIdentifier:'fictional-mobile-device-123'}))).status,409);}finally{t.sql.close();}});
test('QR enrollment cannot take over a shared campus device',async()=>{const t=fixture();try{const token=await invite(t);t.sql.exec("INSERT INTO biometric_devices(id,organization_id,campus_id,device_identifier,name,authorized_by)VALUES('shared','org','campus','fictional-mobile-device-123','Gate','admin')");t.staff();assert.equal((await t.api.POST(req({action:'redeem',token,deviceIdentifier:'fictional-mobile-device-123'}))).status,409);assert.equal(t.sql.prepare('SELECT owner_user_id FROM biometric_devices').get().owner_user_id,null);}finally{t.sql.close();}});

test('personal biometric workspace returns no school-wide records and rejects other devices and management',async()=>{const t=fixture();try{const token=await invite(t);t.staff();await t.api.POST(req({action:'redeem',token,deviceIdentifier:'fictional-mobile-device-123'}));const r=await t.general.GET(new Request('https://school.test/api/biometrics?campusId=foreign'));assert.equal(r.status,200);const data=await r.json();assert.equal(data.personal,true);assert.equal(data.canManage,false);assert.equal(data.staff.length,1);assert.equal(data.staff[0].id,'staff');assert.deepEqual(data.templates,[]);assert.deepEqual(data.events,[]);assert.equal(data.devices[0].device_identifier,undefined);assert.equal(data.devices[0].current_browser,0);const recognized=await t.general.GET(new Request('https://school.test/api/biometrics',{headers:{'x-biometric-device':'fictional-mobile-device-123'}}));assert.equal((await recognized.json()).devices[0].current_browser,1);assert.equal((await t.general.POST(req({action:'scan',deviceIdentifier:'other-mobile-device-456'}))).status,403);assert.equal((await t.general.POST(req({action:'authorize_device',deviceIdentifier:'fictional-mobile-device-123',name:'Forged'}))).status,403);t.sql.exec("UPDATE staff SET status='archived' WHERE id='staff'");assert.equal((await t.general.POST(req({action:'scan',deviceIdentifier:'fictional-mobile-device-123'}))).status,403);}finally{t.sql.close();}});

test('personal face scan outside enforced campus cannot record attendance',async()=>{const t=fixture();try{const token=await invite(t);t.staff();await t.api.POST(req({action:'redeem',token,deviceIdentifier:'fictional-mobile-device-123'}));t.sql.prepare("INSERT INTO campus_settings(campus_id,overrides_json)VALUES('campus',?)").run(JSON.stringify({attendanceGeofence:{mode:'enforce',latitude:30,longitude:72,radius:100,maxAccuracy:30,verified:true}}));const r=await t.general.POST(req({action:'scan',deviceIdentifier:'fictional-mobile-device-123',descriptor:Array(128).fill(0),livenessPassed:true,location:{latitude:31,longitude:72,accuracy:10,timestamp:Date.now()}}));assert.equal(r.status,403);assert.match((await r.json()).error,/Outside/);assert.equal(t.sql.prepare('SELECT count(*) n FROM staff_attendance').get().n,0);assert.equal(t.sql.prepare("SELECT count(*) n FROM audit_logs WHERE action='attendance.geofence.check' AND outcome='denied'").get().n,1);}finally{t.sql.close();}});

test('device administration requires a scoped administrator, not generic attendance editing', async () => {
 const t=fixture();
 try {
  const register=(id, campusId='campus')=>t.general.POST(req({action:'authorize_device',campusId,deviceIdentifier:id,name:'Camera tablet'}));
  const change=(id)=>t.general.PATCH(req({type:'device',id,status:'revoked'}));
  t.sql.exec("INSERT INTO campuses(id,organization_id,name,code)VALUES('second','org','Second','S')");
  t.setAuth({attendanceDeviceAdminCampuses:new Set(),allowedCampusIds:new Set(['campus','second'])});
  assert.equal((await register('fictional-student-tablet-1')).status,403);
  assert.equal((await t.api.POST(req({action:'create',staffId:'staff'}))).status,403);
  t.setAuth({attendanceDeviceAdminCampuses:new Set(['campus'])});
  assert.equal((await register('fictional-student-tablet-1')).status,200);
  assert.equal((await register('fictional-student-tablet-2')).status,200);
  assert.equal((await register('fictional-student-tablet-3','second')).status,403);
  t.setAuth({attendanceDeviceAdminCampuses:new Set(['campus','second'])});
  assert.equal((await register('fictional-student-tablet-1','second')).status,409);
  const row=t.sql.prepare("SELECT id,campus_id,status FROM biometric_devices WHERE device_identifier='fictional-student-tablet-1'").get();
  assert.equal(row.campus_id,'campus');
  t.setAuth({attendanceDeviceAdminCampuses:new Set(['second'])});
  assert.equal((await change(row.id)).status,403);
  assert.equal(t.sql.prepare("SELECT status FROM biometric_devices WHERE id=?").get(row.id).status,'active');
 } finally { t.sql.close(); }
});

test('student scanners reject personal staff phones and other campuses before camera matching', async () => {
 const t=fixture();
 try {
  t.sql.exec("INSERT INTO campuses(id,organization_id,name,code)VALUES('second','org','Second','S'); INSERT INTO biometric_devices(id,organization_id,campus_id,device_identifier,name,authorized_by,owner_staff_id,owner_user_id)VALUES('personal','org','campus','fictional-personal-phone-1','Personal','admin','staff','teacher'),('shared','org','second','fictional-other-campus-device','Shared','admin',NULL,NULL)");
  t.setAuth({organizationWide:false,permissions:new Set(['student_attendance.manage']),allowedCampusIds:new Set(['campus'])});
  for(const action of ['issue_challenge','scan'])for(const deviceIdentifier of ['fictional-personal-phone-1','fictional-other-campus-device']){
    assert.equal((await t.student.POST(req({action,deviceIdentifier,campusId:'campus'}))).status,403);
  }
  assert.equal(t.sql.prepare('SELECT count(*) n FROM biometric_student_scan_events').get().n,0);
 } finally { t.sql.close(); }
});

const studentReq=(body,cookie='')=>new Request('https://school.test/api/biometrics/students',{method:'POST',body:JSON.stringify(body),headers:{'content-type':'application/json',cookie}});
const kioskSetup=(t,campusId='campus',expectedDeviceId='',name='Front gate iPad')=>t.student.POST(studentReq({action:'configure_student_device',campusId,expectedDeviceId,name}));
const kioskScan=(t,campusId,cookie)=>t.student.POST(studentReq({action:'issue_challenge',campusId},cookie));
const kioskPointer=(t,org='org')=>t.sql.prepare("SELECT json_extract(attendance_rules_json,'$.studentAttendanceDeviceId') active FROM organization_settings WHERE organization_id=?").get(org)?.active;
function kioskAuth(t,more={}){t.setAuth({permissions:new Set(['student_attendance.manage','student_attendance.view','staff_attendance.view','staff_attendance.manage']),...more});}
test('school administrator can pair exactly one browser and explicitly replace it across campus assignments',async()=>{
 const t=fixture();
 try{
  t.sql.exec("INSERT INTO campuses(id,organization_id,name,code)VALUES('second','org','Second','S'); INSERT INTO organization_settings(organization_id,attendance_rules_json)VALUES('org','{\"unrelated\":true}'); INSERT INTO biometric_devices(id,organization_id,campus_id,device_identifier,name,authorized_by)VALUES('staff-shared','org','campus','fictional-staff-shared-device','Staff gate','admin');");
  kioskAuth(t,{organizationWide:false});assert.equal((await kioskSetup(t)).status,403);
  kioskAuth(t,{organizationWide:true,allowedCampusIds:new Set(['campus','second']),attendanceDeviceAdminCampuses:new Set(['campus','second'])});
  const first=await kioskSetup(t);assert.equal(first.status,200,await first.clone().text());
  const firstHeader=first.headers.get('set-cookie');assert.match(firstHeader,/HttpOnly; Secure; SameSite=Strict/);
  const oldCookie=firstHeader.split(';')[0], oldId=kioskPointer(t);
  assert.ok(oldId);assert.equal(JSON.parse(t.sql.prepare("SELECT attendance_rules_json FROM organization_settings WHERE organization_id='org'").get().attendance_rules_json).unrelated,true);
  assert.equal((await kioskScan(t,'campus',oldCookie)).status,200);
  assert.equal((await kioskScan(t,'second',oldCookie)).status,403);
  assert.equal((await kioskScan(t,'campus','')).status,403);
  assert.equal((await kioskSetup(t,'second')).status,409);
  const second=await kioskSetup(t,'second',oldId,'Replacement tablet');assert.equal(second.status,200,await second.clone().text());
  const newCookie=second.headers.get('set-cookie').split(';')[0];
  assert.equal((await kioskScan(t,'campus',oldCookie)).status,403);
  assert.equal((await kioskScan(t,'second',newCookie)).status,200);
  assert.equal((await kioskSetup(t,'campus',oldId)).status,409);
  assert.equal(t.sql.prepare("SELECT count(*) n FROM biometric_devices WHERE status='active' AND device_identifier LIKE 'student-kiosk:%'").get().n,1);
  assert.equal(t.sql.prepare("SELECT status FROM biometric_devices WHERE id='staff-shared'").get().status,'active');
  assert.equal(t.sql.prepare("SELECT count(*) n FROM audit_logs WHERE action LIKE 'student_attendance.device.%'").get().n,2);
  assert.equal(t.sql.prepare("SELECT count(*) n FROM biometric_devices WHERE device_identifier LIKE ?").get('%'+newCookie.split('=')[1]+'%').n,0);
  const page=await t.student.GET(new Request('https://school.test/api/biometrics/students?campusId=second',{headers:{cookie:newCookie}}));assert.equal(page.status,200,await page.clone().text());
  const data=await page.json();assert.equal(data.device.name,'Replacement tablet');assert.equal(data.kiosk.campus,'Second');assert.equal(data.canManageDevice,true);
 }finally{t.sql.close();}
});
test('each school has its own student device and an old tab cannot reuse the browser credential across schools',async()=>{
 const t=fixture();
 try{
  kioskAuth(t);
  const one=await kioskSetup(t), oldCookie=one.headers.get('set-cookie').split(';')[0];
  t.sql.exec("INSERT INTO organizations(id,name,slug)VALUES('other','Other school','other'); INSERT INTO campuses(id,organization_id,name,code)VALUES('other-campus','other','Other','O');");
  kioskAuth(t,{organizationId:'other',allowedCampusIds:new Set(['other-campus']),attendanceDeviceAdminCampuses:new Set(['other-campus'])});
  assert.equal((await kioskScan(t,'other-campus',oldCookie)).status,403);
  const two=await kioskSetup(t,'other-campus');assert.equal(two.status,200);
  const otherCookie=two.headers.get('set-cookie').split(';')[0];
  assert.notEqual(otherCookie.split('=')[0],oldCookie.split('=')[0]);
  assert.equal((await kioskScan(t,'other-campus',oldCookie+'; '+otherCookie)).status,200);
  assert.notEqual(kioskPointer(t,'org'),kioskPointer(t,'other'));
 }finally{t.sql.close();}
});

test('only the active student device can write a draft mark, including when replaced during a scan',async()=>{
 for(const replaceDuringScan of [false,true]){
  const t=fixture();
  try{
   t.sql.exec(`INSERT INTO academic_years(id,organization_id,name,starts_on,ends_on,is_current)VALUES('year','org','Current','2026-04-01','2027-03-31',1);
     INSERT INTO classes(id,organization_id,campus_id,name,code)VALUES('class','org','campus','Grade','G');
     INSERT INTO students(id,organization_id,home_campus_id,admission_number,first_name,enrollment_status)VALUES('student','org','campus','TEST-1','Fictional','active');
     INSERT INTO enrollments(id,organization_id,student_id,academic_year_id,campus_id,class_id,status)VALUES('enroll','org','student','year','campus','class','active');
     INSERT INTO biometric_student_templates(id,organization_id,campus_id,student_id,guardian_id,encrypted_descriptor,encryption_iv,consent_recorded_at,consent_recorded_by)
     VALUES('face','org','campus','student','fictional-guardian','fixture','fixture',1,'admin');`);
   kioskAuth(t);
   const pair=await kioskSetup(t);
   assert.equal(pair.status,200);
   const cookie=pair.headers.get('set-cookie').split(';')[0], activeId=kioskPointer(t);
   const challenge=await kioskScan(t,'campus',cookie);assert.equal(challenge.status,200);
   if(replaceDuringScan){
    const batch=t.env.DB.batch.bind(t.env.DB);
    t.env.DB.batch=async stmts=>{
     t.env.DB.batch=batch;
     const replacement=await kioskSetup(t,'campus',activeId,'New camera');assert.equal(replacement.status,200);
     return batch(stmts);
    };
   }
   const marked=await t.student.POST(studentReq({action:'scan',campusId:'campus',descriptor:Array(128).fill(0),livenessPassed:true,challengeToken:(await challenge.json()).token,challengeResult:'turn_left'},cookie));
   assert.equal(marked.status,replaceDuringScan?409:200,await marked.clone().text());
   assert.equal(t.sql.prepare('SELECT count(*) n FROM student_attendance_records').get().n,replaceDuringScan?0:1);
   assert.equal(t.sql.prepare("SELECT count(*) n FROM biometric_student_scan_events WHERE outcome='matched'").get().n,replaceDuringScan?0:1);
  }finally{t.sql.close();}
 }
});

test('biometric rosters, campus reports and device controls follow the selected campus',async()=>{
 const t=fixture();
 try{
  t.sql.exec("INSERT INTO campuses(id,organization_id,name,code) VALUES('h','org','Hadi','H'); INSERT INTO staff(id,organization_id,campus_id,employee_number,first_name,phone,designation,joined_on,created_by) VALUES('h1','org','h','H1','Hadi staff','000','Teacher','2026-01-01','admin');");
  t.setAuth({activeCampusId:'h',allowedCampusIds:new Set(['h','campus']),attendanceDeviceAdminCampuses:new Set(['h','campus'])});
  const view=async(query='')=>(await t.general.GET(new Request('https://school.test/api/biometrics'+query))).json();
  const selected=await view('?campusId=campus');
  assert.deepEqual(selected.staff.map(s=>s.id),['h1']);assert.deepEqual(selected.reports.map(r=>r.campus_id),['h']);assert.equal(selected.canViewAll,false);
  t.setAuth({activeCampusId:null});
  const all=await view();assert.equal(all.collective,true);assert.equal(all.canManageDevices,false);
  assert.deepEqual(all.staff.map(s=>s.id).sort(),['h1','peer','staff']);assert.equal(all.reports.length,2);
  const target=await view('?campusId=h');assert.equal(target.canManageDevices,true);assert.deepEqual(target.staff.map(s=>s.id),['h1']);
 }finally{t.sql.close();}
});
