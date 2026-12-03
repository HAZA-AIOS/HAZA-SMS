import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,read,load} from './support/assessment-fixture.mjs';
const policy=load(read('lib/teacher-permissions.ts'));
const teaching=load(read('lib/teaching-scope.ts'));
const audience=load(read('lib/learning-student-access.ts'));
function api(file,t){const deps={'cloudflare:workers':{env:t.env}};for(const prefix of ['../../../lib/','../../../../lib/','../../../../../lib/']){deps[prefix+'authorization']={authorize:async p=>!p||t.getAuth().permissions.has(p)?t.getAuth():null,canAccessCampus:(a,c)=>a.organizationWide||a.allowedCampusIds.has(c),requireCampusAccess:async(a,c)=>a.organizationWide||a.allowedCampusIds.has(c)?null:new Response('Denied',{status:403})};deps[prefix+'attendance-geofence']=load(read('lib/attendance-geofence.ts'));deps[prefix+'campus-communications']=load(read('lib/campus-communications.ts'));deps[prefix+'security']={requireSameOrigin:()=>null,enforceRateLimit:async()=>true,safeMetadata:JSON.stringify};deps[prefix+'teaching-scope']=teaching;deps[prefix+'learning-student-access']=audience;deps[prefix+'whatsapp-academic']={};deps[prefix+'whatsapp-finance']={};}
 deps['../../../../lib/email-credentials']=load(read('lib/email-credentials.ts'));
 deps['../../../../lib/email-automation']=load(read('lib/email-automation.ts'),{'./email-credentials':deps['../../../../lib/email-credentials']});
 deps['../../../../lib/whatsapp-test-fixtures']=load(read('lib/whatsapp-test-fixtures.ts'));
 for(const prefix of ['../../../lib/','../../../../lib/'])deps[prefix+'family-access']=load(read('lib/family-access.ts'));return load(read(file),deps);}
const request=(path,body)=>new Request('https://school.test'+path,body?{method:'POST',body:JSON.stringify(body)}:{});
function staff(t){for(const [id,campus]of [['staff','campus'],['other-staff','campus'],['second-staff','campus2']])t.sql.prepare("INSERT INTO staff(id,organization_id,campus_id,employee_number,first_name,phone,designation,joined_on,created_by) VALUES(?,'org',?,?,?,'TEST','Teacher','2026-01-01','teacher')").run(id,campus,id,id);}
function rights(t,...extra){t.sql.exec("UPDATE users SET status='active'");t.teacher();t.setAuth({email:'teacher@test.invalid',personalStaff:true,permissions:new Set(['assignments.view','assignments.manage',...extra])});}

test('ordinary teacher permissions remove administrative modules without changing an administrator or delegated role',()=>{
 const original=new Set(['students.view','operations.view','staff_attendance.view','staff_attendance.manage','communications.view','whatsapp.send','learning.view']);
 const p=policy.teacherPermissions(original,new Set(['teacher']),false);
 assert.deepEqual([...p].sort(),['communications.view','learning.view','staff_attendance.view']);
 assert.deepEqual(policy.teacherPermissions(original,new Set(['teacher','principal']),true),original);
 assert.deepEqual(policy.teacherPermissions(original,new Set(['teacher','attendance_officer']),false),original);
 assert.ok(original.has('students.view'),'input permission set is not mutated');
});
test('real authorization fails closed for an unlinked teacher and applies the same restrictions to direct API authorization',async()=>{
 const t=setup();try{t.sql.exec("UPDATE users SET status='active'; INSERT INTO organization_memberships(id,organization_id,user_id,status) VALUES('m','org','teacher','active'); INSERT INTO roles(id,organization_id,key,name,scope) VALUES('r','org','teacher','Teacher','class'); INSERT INTO membership_roles(membership_id,role_id,campus_id) VALUES('m','r','campus')");
 for(const code of ['students.view','operations.view','staff_attendance.view']){t.sql.prepare("INSERT OR IGNORE INTO permissions(id,code,module,action) VALUES(?,?, 'test','view')").run('p-'+code,code);t.sql.prepare('INSERT INTO role_permissions(role_id,permission_id) SELECT ?1,id FROM permissions WHERE code=?2').run('r',code);}
 const auth=load(read('lib/authorization.ts'),{'./teacher-permissions':policy,'./campus-administrator-permissions':load(read('lib/campus-administrator-permissions.ts')),'cloudflare:workers':{env:t.env},'next/headers':{cookies:async()=>({get:()=>undefined})},'./managed-auth':{getApplicationIdentity:async()=>({provider:'managed',userId:'teacher',email:'teacher@test.invalid',displayName:'Teacher',organizationId:'org',linkedStaffId:null,linkedStudentId:null,linkedGuardianId:null})},'./subscriptions':{organizationAllowsDashboard:async()=>true}});
 assert.equal(await auth.authorize('students.view'),null);assert.equal(await auth.authorize('operations.view'),null);
 const a=await auth.authorize('staff_attendance.view');assert.equal(a.personalStaff,true);assert.equal(a.linkedStaffId,'__unlinked_staff__');
 t.setAuth(a);staff(t);const r=await api('app/api/staff-attendance/route.ts',t).GET(request('/api/staff-attendance?date=2026-11-02'));assert.equal(r.status,200);assert.deepEqual((await r.json()).roster,[]);
 }finally{t.sql.close();}
});
test('staff attendance day, summary, month, corrections and leave contain only the linked employee',async()=>{
 const t=setup();try{staff(t);rights(t,'staff_attendance.view','staff_attendance.correct','staff_leave.view');
 for(const id of ['staff','other-staff','second-staff']){t.sql.prepare("INSERT INTO staff_attendance(id,organization_id,campus_id,staff_id,attendance_date,status,recorded_by) VALUES(?,'org',?,?,'2026-11-02','present','teacher')").run('at-'+id,id==='second-staff'?'campus2':'campus',id);t.sql.prepare("INSERT INTO staff_attendance_corrections(id,organization_id,attendance_id,staff_id,requested_status,reason,requested_by) VALUES(?,'org',?,?,'late','Fictional review','teacher')").run('c-'+id,'at-'+id,id);}
 const route=api('app/api/staff-attendance/route.ts',t),r=await route.GET(request('/api/staff-attendance?date=2026-11-02&month=2026-11'));
 const d=await r.json();assert.equal(d.selfService,true);assert.equal(d.canManage,false);assert.equal(d.canCorrect,false);assert.equal(d.summary.total,1);assert.equal(d.campusId,'campus');const forced=await(await route.GET(request('/api/staff-attendance?date=2026-11-02&campusId=campus2'))).json();assert.equal(forced.campusId,'campus');assert.equal(forced.roster[0].staff_id,'staff');assert.ok([d.roster,d.monthly,d.corrections].every(rows=>rows.length===1&&rows[0].staff_id==='staff'));
 assert.equal((await route.POST(request('/api/staff-attendance',{action:'request_correction',attendanceId:'at-other-staff',status:'late',reason:'Fictional attempt'}))).status,403);
 assert.equal((await route.POST(request('/api/staff-attendance',{date:'2026-11-02',entries:[{staffId:'other-staff',status:'absent'}]}))).status,403);
 const leave=await(await api('app/api/staff-leave/route.ts',t).GET()).json();assert.deepEqual(leave.staff.map(r=>r.id),['staff']);
 assert.equal((await route.POST(request('/api/staff-attendance',{action:'request_correction',attendanceId:'at-staff',status:'late',reason:'Own correction blocked'}))).status,403);
 rights(t,'staff_leave.request');
 t.sql.exec("INSERT INTO leave_types(id,organization_id,name,code,annual_allowance) VALUES('casual','org','Casual leave','CL',12); UPDATE academic_years SET is_current=1 WHERE id='year'");
 const leaveApi=api('app/api/staff-leave/route.ts',t);
 const applied=await leaveApi.POST(request('/api/staff-leave',{action:'request',startsOn:'2026-11-10',endsOn:'2026-11-11',reason:'Fictional leave test',leaveTypeId:'tampered',academicYearId:'tampered'}));
 assert.equal(applied.status,200,JSON.stringify(await applied.json()));
 const saved=t.sql.prepare('SELECT * FROM staff_leave_requests').get();assert.equal(saved.staff_id,'staff');assert.equal(saved.leave_type_id,'casual');assert.equal(saved.academic_year_id,'year');assert.equal(saved.total_days,2);assert.equal(saved.status,'pending');
 assert.equal((await leaveApi.POST(request('/api/staff-leave',{staffId:'other-staff',startsOn:'2026-11-12',endsOn:'2026-11-12',reason:'Tampered identity'}))).status,403);

 }finally{t.sql.close();}
});
test('teacher communication excludes drafts, wrong audiences, expired notices, unrelated threads and recipients',async()=>{
 const t=setup();try{rights(t,'communications.view','communications.send');
 for(const [user,student]of [['learner-user','student'],['peer-user','peer']]){
 t.sql.prepare('INSERT INTO users(id,email,display_name) VALUES(?,?,?)').run(user,user+'@test.invalid',user);
 t.sql.prepare("UPDATE users SET status='active' WHERE id=?").run(user);
 t.sql.prepare("INSERT INTO organization_memberships(id,organization_id,user_id,status) VALUES(?,'org',?,'active')").run('m-'+user,user);
 t.sql.prepare("INSERT INTO managed_accounts(id,organization_id,user_id,username,account_type,student_id,password_hash,password_salt,created_by) VALUES(?,'org',?,?,'student',?,'hash','salt','teacher')").run('a-'+user,user,user,student);
 }
 for(const [id,status,target,expiry]of [['visible','published','staff',null],['draft','draft','all',null],['wrong-audience','published','students',null],['expired','published','staff',1]])t.sql.prepare("INSERT INTO communication_announcements(id,organization_id,title,body,audience,status,expires_at,created_by) VALUES(?,'org',?,'Test',?,?,?,'teacher')").run(id,id,target,status,expiry);
 const route=api('app/api/communications/route.ts',t);const d=await(await route.GET()).json();assert.deepEqual(d.announcements.map(x=>x.id),['visible']);assert.equal(d.canViewEmail,false);assert.equal(d.canViewWhatsApp,false);assert.deepEqual(d.users.map(x=>x.id),['learner-user']);assert.equal(d.users[0].email,null);
 assert.equal((await route.POST(request('/api/communications',{action:'message',recipientUserId:'peer-user',subject:'Test',body:'No send outside scope'}))).status,400);
 assert.equal(t.sql.prepare('SELECT count(*) n FROM direct_messages').get().n,0);
 }finally{t.sql.close();}
});
test('bulk WhatsApp and email APIs reject an ordinary teacher before loading channel contacts or logs',async()=>{
 const t=setup();try{rights(t,'communications.view');for(const channel of ['email','whatsapp','whatsapp/inbox','whatsapp/academic','whatsapp/finance','whatsapp/operations'])assert.equal((await api('app/api/communications/'+channel+'/route.ts',t).GET(request('/api/communications/'+channel))).status,403);}finally{t.sql.close();}
});
test('teaching and learner scopes reject another class, section, campus and year; missing links return no learners',async()=>{
 const t=setup();try{rights(t);const scopes=await teaching.teachingScopes(t.env.DB,t.getAuth()),own={campus_id:'campus',academic_year_id:'year',class_id:'class',subject_id:'math',section_id:null};assert.equal(teaching.coversTeaching(scopes,own),true);for(const change of [{class_id:'wrong'},{campus_id:'campus2'},{academic_year_id:'elsewhere'},{subject_id:'other'}])assert.equal(teaching.coversTeaching(scopes,{...own,...change}),false);
 const narrow=[{...own,section_id:'A'}];assert.equal(teaching.coversTeaching(narrow,{...own,section_id:'B'}),false);assert.equal(teaching.coversTeaching(narrow,own),false);
 assert.deepEqual([...(await audience.learningStudentIds(t.env.DB,t.getAuth()))],['student']);t.setAuth({linkedStaffId:null});assert.deepEqual([...(await audience.learningStudentIds(t.env.DB,t.getAuth()))],[]);
 }finally{t.sql.close();}
});
test('gradebook and detailed rubric scores stay within assigned subject/class, including CSV',async()=>{
 const t=setup();try{rights(t);for(const [id,cl,st]of [['own','class','student'],['foreign','wrong','peer']]){t.sql.prepare("INSERT INTO assignments(id,organization_id,campus_id,academic_year_id,class_id,subject_id,title,assigned_on,status,created_by) VALUES(?,'org','campus','year',?,'math',?,'2026-11-02','published','teacher')").run(id,cl,id);t.sql.prepare("INSERT INTO assignment_submissions(id,organization_id,assignment_id,student_id,status) VALUES(?,'org',?,?,'submitted')").run('sub-'+id,id,st);}
 const route=api('app/api/learning/gradebook/route.ts',t),r=await route.GET(request('/api/learning/gradebook'));assert.equal(r.status,200);const d=await r.json();assert.deepEqual(d.entries.map(x=>x.student_id),['student']);assert.deepEqual(d.activities.map(x=>x.id),['own']);
 assert.equal((await route.PATCH(new Request('https://school.test/api/learning/gradebook',{method:'PATCH',body:JSON.stringify({action:'score',submissionId:'sub-foreign',scores:[]})}))).status,404);
 const csv=await(await route.GET(request('/api/learning/gradebook?format=csv'))).text();assert.ok(!csv.includes('Peer'));assert.ok(csv.includes('Fictional'));
 }finally{t.sql.close();}
});

test('teacher portfolios, comments, skills and intervention records exclude unassigned learners and reject guessed IDs',async()=>{
 const t=setup();try{rights(t);for(const [key,student]of [['own','student'],['other','peer']]){
 t.sql.prepare("INSERT INTO student_portfolios(id,organization_id,student_id,academic_year_id,title,status,created_by) VALUES(?,'org',?,'year',?,'published','teacher')").run(key,student,key);
 t.sql.prepare("INSERT INTO portfolio_entries(id,organization_id,portfolio_id,title,status) VALUES(?,'org',?,?,'approved')").run('e-'+key,key,key);
 t.sql.prepare("INSERT INTO portfolio_comments(id,organization_id,portfolio_entry_id,body) VALUES(?,'org',?,?)").run('c-'+key,'e-'+key,key);
 t.sql.prepare("INSERT INTO portfolio_skills(id,organization_id,portfolio_id,skill_name) VALUES(?,'org',?,?)").run('s-'+key,key,key);
 t.sql.prepare("INSERT INTO lms_intervention_plans(id,organization_id,student_id,title,concern,goal,strategy) VALUES(?,'org',?,?, 'Test concern','Test goal','Test strategy')").run('p-'+key,student,key);}
 const portfolio=api('app/api/learning/portfolios/route.ts',t),d=await(await portfolio.GET(request('/api/learning/portfolios'))).json();
 assert.deepEqual(d.students.map(x=>x.id),['student']);assert.deepEqual(d.portfolios.map(x=>x.id),['own']);assert.deepEqual(d.comments.map(x=>x.id),['c-own']);
 assert.equal((await portfolio.PATCH(new Request('https://school.test/api/learning/portfolios',{method:'PATCH',body:JSON.stringify({action:'skill',id:'s-other',skillName:'Denied'})}))).status,404);
 const progress=api('app/api/learning/progress/route.ts',t),p=await(await progress.GET()).json();assert.deepEqual(p.plans.map(x=>x.id),['p-own']);
 assert.equal((await progress.PATCH(new Request('https://school.test/api/learning/progress',{method:'PATCH',body:JSON.stringify({id:'p-other',title:'Denied'})}))).status,404);
 }finally{t.sql.close();}
});

test('formal assessment registers and result rosters are restricted to assigned class and subject',async()=>{
 const t=setup();try{rights(t,'examinations.view');
 t.sql.exec("INSERT INTO examination_types(id,organization_id,name,code,created_by) VALUES('type','org','Test','T','teacher')");
 for(const [id,cl]of [['own','class'],['other','wrong']])t.sql.prepare("INSERT INTO assessments(id,organization_id,campus_id,academic_year_id,class_id,subject_id,examination_type_id,title,assessment_date,maximum_marks,passing_marks,created_by) VALUES(?,'org','campus','year',?,'math','type',?,'2026-11-02',10,5,'teacher')").run(id,cl,id);
 for(const path of ['examination-schedule','examination-results']){const route=api('app/api/'+path+'/route.ts',t),r=await route.GET(request('/api/'+path));assert.equal(r.status,200);assert.deepEqual((await r.json()).assessments.map(a=>a.id),['own']);assert.equal((await route.GET(request('/api/'+path+'?assessmentId=other'))).status,404);}
 }finally{t.sql.close();}
});

test('teacher timetable exposes only own lessons and workload; missing link has no fallback',async()=>{
 const t=setup();try{staff(t);rights(t,'timetable.view');
 t.sql.exec("INSERT INTO school_schedules(id,organization_id,campus_id,name,season,starts_on,ends_on,school_starts_at,school_ends_at,break_starts_at,break_ends_at) VALUES('schedule','org','campus','Test','summer','04-01','10-01','09:00','13:00','11:00','11:30'); INSERT INTO timetable_periods(id,organization_id,campus_id,schedule_id,name,period_number,starts_at,ends_at) VALUES('period','org','campus','schedule','Lesson',1,'09:00','09:40')");
 for(const [id,cl,teacher]of [['own','class','staff'],['other','wrong','other-staff']])t.sql.prepare("INSERT INTO timetable_entries(id,organization_id,academic_year_id,campus_id,class_id,schedule_id,period_id,weekday,subject_id,staff_id,room_name,created_by) VALUES(?,'org','year','campus',?,'schedule','period',1,'math',?,'Shared room','teacher')").run(id,cl,teacher);
 const route=api('app/api/timetable/route.ts',t),d=await(await route.GET()).json();assert.deepEqual(d.entries.map(r=>r.id),['own']);assert.deepEqual(d.teachers.map(r=>r.id),['staff']);assert.deepEqual(d.workload.map(r=>r.id),['staff']);assert.deepEqual(d.classes.map(r=>r.id),['class']);assert.deepEqual(d.conflicts,[]);
 t.setAuth({linkedStaffId:null,personalStaff:true});assert.deepEqual((await(await route.GET()).json()).entries,[]);
 }finally{t.sql.close();}
});
test('student attendance options and recent-session summaries contain only class-incharge assignments',async()=>{
 const t=setup();try{rights(t,'student_attendance.view');t.sql.exec("UPDATE classes SET academic_year_id='year'; INSERT INTO class_teacher_assignments(id,organization_id,academic_year_id,campus_id,staff_id,class_id,scope_key,assigned_by) VALUES('cta','org','year','campus','staff','class','class:all','teacher')");
 for(const cl of ['class','wrong'])t.sql.prepare("INSERT INTO student_attendance_sessions(id,organization_id,academic_year_id,campus_id,class_id,scope_key,attendance_date,marked_by) VALUES(?,'org','year','campus',?,?,'2026-11-02','teacher')").run('session-'+cl,cl,cl+':all');
 const route=api('app/api/student-attendance/route.ts',t),r=await route.GET(request('/api/student-attendance'));assert.equal(r.status,200);const d=await r.json();assert.deepEqual(d.classes.map(r=>r.id),['class']);assert.deepEqual(d.recent.map(r=>r.id),['session-class']);
 assert.equal((await route.GET(request('/api/student-attendance?date=2026-11-02&academicYearId=year&campusId=campus&classId=wrong'))).status,403);
 }finally{t.sql.close();}
});

test('teacher self attendance records arrival then departure without allowing corrections, backdating or other staff',async()=>{
 const t=setup();try{staff(t);rights(t,'staff_attendance.view');const route=api('app/api/staff-attendance/route.ts',t);
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Karachi',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const send=b=>route.POST(request('/api/staff-attendance',{action:'self_record',date:day,...b}));
 assert.equal((await send({staffId:'other-staff',checkIn:'09:00'})).status,403);
 assert.equal((await send({date:'2020-01-01',checkIn:'09:00'})).status,400);
 assert.equal((await send({checkIn:'09:10',checkOut:'08:00'})).status,400);
 assert.equal((await send({checkIn:'09:10',checkOut:'13:00'})).status,400);
 assert.equal((await send({checkIn:'09:10',campusId:'campus2'})).status,200);
 let row=t.sql.prepare('SELECT * FROM staff_attendance').get();assert.equal(row.staff_id,'staff');assert.equal(row.campus_id,'campus');assert.equal(row.status,'late');assert.equal(row.check_in,'09:10');assert.equal(row.check_out,null);assert.equal(row.late_minutes,10);
 assert.equal((await send({checkIn:'09:10'})).status,200);
 assert.equal((await send({checkIn:'08:55'})).status,409);
 assert.equal((await send({checkIn:'09:10',checkOut:'13:00'})).status,200);
 row=t.sql.prepare('SELECT * FROM staff_attendance').get();assert.equal(row.check_out,'13:00');assert.equal(row.worked_minutes,230);
 assert.equal((await send({checkIn:'09:10',checkOut:'13:30'})).status,409);
 assert.equal(t.sql.prepare('SELECT count(*) n FROM staff_attendance').get().n,1);
 assert.equal(t.sql.prepare("SELECT count(*) n FROM audit_logs WHERE action='staff.attendance.self_record'").get().n,2);
 }finally{t.sql.close();}
});

test('enforced geofence prevents personal manual time-entry bypass',async()=>{const t=setup();try{staff(t);rights(t,'staff_attendance.view');t.sql.prepare("INSERT INTO campus_settings(campus_id,overrides_json)VALUES('campus',?)").run(JSON.stringify({attendanceGeofence:{mode:'enforce',latitude:30,longitude:72,radius:100,maxAccuracy:30,verified:true}}));const r=await api('app/api/staff-attendance/route.ts',t).POST(request('/api/staff-attendance',{action:'self_record',checkIn:'09:00'}));assert.equal(r.status,403);assert.match((await r.json()).error,/registered face-attendance/);assert.equal(t.sql.prepare('SELECT count(*) n FROM staff_attendance').get().n,0);}finally{t.sql.close();}});

test('office override of enforced attendance requires and audits a reason',async()=>{const t=setup();try{staff(t);t.admin();t.setAuth({permissions:new Set(['staff_attendance.manage'])});t.sql.prepare("INSERT INTO campus_settings(campus_id,overrides_json)VALUES('campus',?)").run(JSON.stringify({attendanceGeofence:{mode:'enforce',latitude:30,longitude:72,radius:100,maxAccuracy:30,verified:true}}));const body={date:'2026-11-03',entries:[{staffId:'staff',status:'present',checkIn:'09:00'}]};const route=api('app/api/staff-attendance/route.ts',t);assert.equal((await route.POST(request('/api/staff-attendance',body))).status,400);const r=await route.POST(request('/api/staff-attendance',{...body,exceptionReason:'Office verified staff presence at gate.'}));assert.equal(r.status,200,await r.clone().text());assert.equal(t.sql.prepare("SELECT count(*) n FROM audit_logs WHERE action='attendance.office_exception'").get().n,1);}finally{t.sql.close();}});

test('academic directories, timetables and exams follow Main, Hadi and All for an administrator',async()=>{
 const t=setup();
 try{
  staff(t);t.admin();
  t.setAuth({linkedStudentId:null,linkedStaffId:null,allowedCampusIds:new Set(['campus','campus2']),permissions:new Set(['academics.view','examinations.view','timetable.view'])});
  t.sql.exec("INSERT INTO examination_types(id,organization_id,name,code,created_by) VALUES('type','org','Exam','T','teacher')");
  for(const campus of ['campus','campus2']){
   t.sql.prepare("INSERT INTO assessments(id,organization_id,campus_id,academic_year_id,class_id,subject_id,examination_type_id,title,assessment_date,maximum_marks,passing_marks,created_by,status) VALUES(?,'org',?,'year','class','math','type',?,'2026-11-02',10,5,'teacher','published')").run(campus+'-assessment',campus,campus);
  }
  for(const activeCampusId of ['campus','campus2',null]){
   t.setAuth({activeCampusId});
   const ids=activeCampusId?[activeCampusId]:['campus','campus2'];
   const get=async(module)=>{const res=await api('app/api/'+module+'/route.ts',t).GET(request('/api/'+module));assert.equal(res.status,200,module);return res.json();};
   const academics=await get('academics'),timetable=await get('timetable');
   assert.deepEqual(academics.campuses.map(c=>c.id).sort(),ids);
   assert.deepEqual([...new Set(timetable.teachers.map(v=>v.campus_id))].sort(),ids);
   for(const routeName of ['examination-results','examination-schedule']){
    const d=await get(routeName);assert.deepEqual(d.assessments.map(a=>a.campus_id).sort(),ids);
   }
   const performance=await get('examination-performance');assert.equal(performance.summary.assessment_count,ids.length);
  }
 }finally{t.sql.close();}
});

test('the LMS student picker and bank exports follow the selected campus for school administrators',async()=>{
 const t=setup();
 try{
  t.admin();t.setAuth({linkedStudentId:null,activeCampusId:'campus',allowedCampusIds:new Set(['campus','campus2']),permissions:new Set(['assignments.view','assignments.manage'])});
  t.sql.exec("INSERT INTO subjects(id,organization_id,campus_id,name,code) VALUES('second-math','org','campus2','Second math','SM'); INSERT INTO lms_question_banks(id,organization_id,title,subject_id,created_by) VALUES('campus-bank','org','Second campus questions','second-math','teacher'); INSERT INTO students(id,organization_id,home_campus_id,admission_number,first_name) VALUES('second-student','org','campus2','S3','Second'); INSERT INTO enrollments(id,organization_id,student_id,academic_year_id,campus_id,class_id) VALUES('second-enrollment','org','second-student','year','campus2','second-class')");
  for(const selected of ['campus','campus2',null]){
   t.setAuth({activeCampusId:selected});
   const res=await t.route.GET(request('/api/learning/assessments')),data=await res.json();
   assert.equal(res.status,200);assert.equal(data.students.some(s=>s.id==='second-student'),selected!=='campus');assert.equal(data.students.some(s=>s.id==='student'),selected!=='campus2');
   assert.equal(data.banks.some(b=>b.id==='campus-bank'),selected!=='campus');assert.ok(data.subjects.some(s=>s.id==='math'));
   const exported=await t.route.GET(request('/api/learning/assessments?format=json&bankId=campus-bank'));
   assert.equal(exported.status,selected==='campus'?404:200);
  }
 }finally{t.sql.close();}
});
