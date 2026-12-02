/** Ordinary teaching roles do not grant school administration or bulk delivery access. */
export function teacherPermissions(source:Set<string>,roles:Set<string>,organizationWide:boolean){
 const result=new Set(source);
 const standardTeacher=!organizationWide&&roles.has('teacher')&&[...roles].every(r=>['teacher','staff'].includes(r));
 if(standardTeacher)for(const permission of ['staff_attendance.correct','result_cards.print','student_attendance.correct','timetable.manage','examinations.manage','events.manage','assessments.manage','grading.manage','students.view','students.export','guardians.view','operations.view','operations.manage','staff.view','staff.financial','staff_attendance.manage','staff_leave.approve','leave_types.manage','payroll.view','users.view','users.create','users.edit','roles.view','roles.manage','announcements.manage','notifications.manage','email.manage','email.send','whatsapp.manage','whatsapp.send'])result.delete(permission);
 return result;
}

/** A student account never inherits staff registers, school reports or administration. */
export function studentPermissions(source:Set<string>,roles:Set<string>,organizationWide:boolean,linkedStudent=false){
 if(organizationWide||(!roles.has('student')&&!linkedStudent))return new Set(source);
 const allowed=new Set(['organization.view','academic_years.view','learning.view','assignments.view','portal.view','portal.student','communications.view','communications.send','assets.download']);
 return new Set([...source].filter(p=>allowed.has(p)));
}

/** Parent access is restricted to linked-family views and private communication. */
export function parentPermissions(source:Set<string>,roles:Set<string>,organizationWide:boolean,linkedGuardian=false){
 if(organizationWide||(!roles.has('parent')&&!linkedGuardian))return new Set(source);
 const allowed=new Set(['organization.view','learning.view','assignments.view','portal.view','portal.family','communications.view','communications.send']);
 return new Set([...source].filter(p=>allowed.has(p)));
}
