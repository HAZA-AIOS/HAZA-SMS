import {env} from 'cloudflare:workers';
import {authorize,canAccessCampus} from '../../../lib/authorization';
import {familyChildren} from '../../../lib/family-access';
import {teachingPredicate} from '../../../lib/teaching-scope';
import {attendancePoints,academicPoints} from '../../../lib/performance-metrics';
export const dynamic='force-dynamic';
export async function GET(request:Request){
 const a=await authorize();if(!a)return Response.json({error:'Sign in to view performance.'},{status:403});
 const requested=new URL(request.url).searchParams.get('studentId');let studentId:string|null=null,mode='overview';
 if(a.linkedStudentId&&!a.organizationWide){studentId=a.linkedStudentId;mode='student';}
 else if(a.linkedGuardianId&&!a.organizationWide){const children=await familyChildren(env.DB,a),child=children.find(c=>c.id===(requested||children[0]?.id));if(!child||child.receives_academic!==1)return Response.json({error:'Academic access is not enabled for this child.'},{status:403});studentId=child.id;mode='parent';}
 const campus=studentId?null:a.activeCampusId;
 if(!a.organizationWide&&!studentId&&!a.linkedStaffId&&!campus)return Response.json({error:"Select an authorized campus."},{status:403});
 if(studentId){const s=await env.DB.prepare('SELECT home_campus_id FROM students WHERE id=?1 AND organization_id=?2').bind(studentId,a.organizationId).first<{home_campus_id:string}>();if(!s||!canAccessCampus(a,s.home_campus_id))return Response.json({error:'Student is not available to this account.'},{status:403});}
 const selfStaff=!a.organizationWide&&!studentId?a.linkedStaffId:null;
 if(!studentId&&!selfStaff&&!a.permissions.has('students.view'))return Response.json({error:'No performance records are linked to this account.'},{status:403});
 const staff= selfStaff?await env.DB.prepare('SELECT staff_category FROM staff WHERE id=?1 AND organization_id=?2').bind(selfStaff,a.organizationId).first<{staff_category:string}>():null;
 if(selfStaff&&!staff)return Response.json({error:'Staff record not found.'},{status:403});
 if(selfStaff)mode=staff?.staff_category==='teaching'?'teacher':'staff';
 const attendanceSql=selfStaff?"SELECT substr(attendance_date,1,7) period,status,count(*) count FROM staff_attendance WHERE organization_id=?1 AND staff_id=?2 GROUP BY period,status ORDER BY period":"SELECT substr(r.attendance_date,1,7) period,r.status,count(*) count FROM student_attendance_records r JOIN students s ON s.id=r.student_id AND s.organization_id=r.organization_id WHERE r.organization_id=?1 AND (?2 IS NULL OR r.student_id=?2) AND (?3 IS NULL OR s.home_campus_id=?3) GROUP BY period,r.status ORDER BY period";
 const attendanceQuery=selfStaff?env.DB.prepare(attendanceSql).bind(a.organizationId,selfStaff):env.DB.prepare(attendanceSql).bind(a.organizationId,studentId,campus);
 const canAcademic=Boolean(studentId)||mode==='teacher'||(!selfStaff&&a.permissions.has('examinations.view'));
 const marksQuery=env.DB.prepare(`SELECT y.name period,m.obtained_marks obtained,x.maximum_marks maximum FROM assessments x JOIN assessment_marks m ON m.assessment_id=x.id AND m.organization_id=x.organization_id JOIN academic_years y ON y.id=x.academic_year_id AND y.organization_id=x.organization_id WHERE x.organization_id=?1 AND x.status='published' AND m.is_absent=0 AND (?2 IS NULL OR m.student_id=?2) AND (?3 IS NULL OR x.campus_id=?3) ${mode==='teacher'?'AND '+teachingPredicate('x','?4'):''}`);
 const [attendance,marks,legacy,leave]=await Promise.all([
 attendanceQuery.all<{period:string;status:string;count:number}>(),
 canAcademic?(mode==='teacher'?marksQuery.bind(a.organizationId,null,campus,selfStaff):marksQuery.bind(a.organizationId,studentId,campus)).all<{period:string;obtained:number;maximum:number}>():Promise.resolve({results:[]}),
 (studentId||(!selfStaff&&canAcademic))?env.DB.prepare("SELECT data_json FROM person_historical_records WHERE organization_id=?1 AND (?2 IS NULL OR student_id=?2) AND (?3 IS NULL OR campus_id=?3) AND record_type='academic_history'").bind(a.organizationId,studentId,campus).all<{data_json:string}>():Promise.resolve({results:[]}),
 selfStaff?env.DB.prepare('SELECT sum(b.allocated_days+b.carried_forward_days-b.used_days) remaining FROM staff_leave_balances b JOIN academic_years y ON y.id=b.academic_year_id AND y.organization_id=b.organization_id WHERE b.organization_id=?1 AND b.staff_id=?2 AND y.is_current=1').bind(a.organizationId,selfStaff).first<{remaining:number|null}>():Promise.resolve(null)
 ]);
 const historical=legacy.results.flatMap(r=>{try{const d=JSON.parse(r.data_json);return [{period:String(d.year_code),obtained:Number(d.obtained_marks),maximum:Number(d.maximum_marks)}]}catch{return []}});
 const months=attendancePoints(attendance.results).slice(-12),years=academicPoints([...marks.results,...historical]);
 return Response.json({mode,attendance:months,academic:years,leaveRemaining:leave?.remaining??null,importedResults:historical.length,academicAvailable:canAcademic},{headers:{'cache-control':'private, no-store'}});
}
