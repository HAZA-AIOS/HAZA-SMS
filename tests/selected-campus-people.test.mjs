import test from "node:test";
import assert from "node:assert/strict";
import {load,read,setup} from "./support/assessment-fixture.mjs";

test("teacher and account directories include only the selected campus and the matching children of a shared guardian", async()=>{
  const fixture=setup();
  try{
    fixture.sql.exec(`
      INSERT INTO classes(id,organization_id,campus_id,name,code) VALUES('second-class','org','campus2','Second class','C2');
      INSERT INTO students(id,organization_id,home_campus_id,admission_number,first_name) VALUES('branch-student','org','campus2','S3','Branch learner');
      INSERT INTO enrollments(id,organization_id,student_id,academic_year_id,campus_id,class_id) VALUES('en3','org','branch-student','year','campus2','second-class');
      INSERT INTO guardians(id,organization_id,first_name,primary_phone) VALUES('shared','org','Guardian','000');
      INSERT INTO student_guardians(student_id,guardian_id,relationship) VALUES('student','shared','Parent'),('branch-student','shared','Parent');
      INSERT INTO users(id,email,display_name) VALUES('parent','parent@example.invalid','Guardian');
      INSERT INTO organization_memberships(id,organization_id,user_id) VALUES('member','org','parent');
      INSERT INTO managed_accounts(id,organization_id,user_id,username,account_type,guardian_id,password_hash,password_salt,created_by)
        VALUES('parent-login','org','parent','guardian','parent','shared','unused','unused','teacher');
      INSERT INTO staff(id,organization_id,campus_id,employee_number,first_name,phone,designation,joined_on,created_by)
        VALUES('staff','org','campus','E1','Main teacher','','Teacher','2026-01-01','teacher'),
          ('branch-staff','org','campus2','E2','Branch teacher','','Teacher','2026-01-01','teacher');
      INSERT INTO teacher_subject_assignments(id,organization_id,academic_year_id,campus_id,staff_id,subject_id,class_id,assigned_by)
        VALUES('branch-assignment','org','year','campus2','branch-staff','math','second-class','teacher');
    `);
    const source=read("app/page.tsx");
    const begin=(name)=>source.indexOf("async function "+name+"(");
    const snippet=(name,next)=>"export "+source.slice(begin(name),begin(next));
    const {loadAccessData,loadTeachersData}=load('import {env} from "cloudflare:workers";\n'+snippet("loadAccessData","loadConfigurationData")+snippet("loadTeachersData","loadStaffAttendanceData"),{"cloudflare:workers":{env:fixture.env}});
    for(const [campus,staffIds,studentCount,children] of [
      ["campus2",["branch-staff"],1,["Branch learner"]],
      ["campus",["staff"],2,["Fictional"]],
      [null,["branch-staff","staff"],3,["Branch learner","Fictional"]],
    ]){
      const access=await loadAccessData("org",true,campus);
      assert.deepEqual(access.staff.map(s=>s.id).sort(),staffIds);
      assert.equal(access.students.length,studentCount);
      assert.equal(access.users.length,1);
      assert.deepEqual(access.users[0].related_students.split(" · ").map(s=>s.trim()).sort(),children);
      const teachers=await loadTeachersData("org",campus);
      assert.deepEqual(teachers.teachers.map(s=>s.id).sort(),staffIds);
      assert.deepEqual(teachers.assignments.map(a=>a.staff_id).sort(),staffIds);
    }
  }finally{fixture.sql.close();}
});
