import {canEditChildContact} from "../../../lib/parent-child-contact";
import {familyChildren} from '../../../lib/family-access';
import {env} from 'cloudflare:workers';
import {authorize,canAccessCampus} from '../../../lib/authorization';
export const dynamic='force-dynamic';
type Row=Record<string,any>;
export async function GET(request:Request){
 const a=await authorize('portal.view');
 if(!a?.linkedGuardianId || a.organizationWide || a.linkedStaffId || a.linkedStudentId)return Response.json({error:'A linked parent account is required.'},{status:403});
 const q=new URL(request.url).searchParams;
 const children=await familyChildren(env.DB,a);
 const selected=q.get('studentId')||children[0]?.id;
 const child=children.find(c=>c.id===selected);
 if(!child)return Response.json({error:'This child is not linked to your active parent account.'},{status:403});
 const canAcademic=child.receives_academic===1,canFinancial=child.receives_financial===1;
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Karachi',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),month=q.get('month')||today.slice(0,7);
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return Response.json({error:'Choose a valid month.'},{status:400});
 const profile=await env.DB.prepare("SELECT s.id,s.admission_number,s.first_name,s.last_name,e.id enrollment_id,e.roll_number,e.campus_id,e.class_id,e.section_id,e.academic_year_id,c.name campus_name,cl.name class_name,se.name section_name,y.name academic_year_name FROM students s JOIN enrollments e ON e.student_id=s.id AND e.organization_id=s.organization_id JOIN campuses c ON c.id=e.campus_id AND c.organization_id=e.organization_id JOIN classes cl ON cl.id=e.class_id AND cl.organization_id=e.organization_id LEFT JOIN sections se ON se.id=e.section_id AND se.organization_id=e.organization_id JOIN academic_years y ON y.id=e.academic_year_id AND y.organization_id=e.organization_id WHERE s.organization_id=?1 AND s.id=?2 AND s.enrollment_status='active' AND e.status='active' ORDER BY y.is_current DESC,y.starts_on DESC,e.created_at DESC LIMIT 1").bind(a.organizationId,child.id).first<Row>();
 if(!profile)return Response.json({error:'No active student enrollment is linked to this account. Contact the school office.'},{status:404});
 const [records,results,timetable,exams,resources,fees,assignments,grades,portfolios,onlineExams,historicalResults]=await Promise.all([
  canAcademic?env.DB.prepare("SELECT attendance_date,status,remarks FROM student_attendance_records WHERE organization_id=?1 AND student_id=?2 AND substr(attendance_date,1,7)=?3 ORDER BY attendance_date DESC").bind(a.organizationId,profile.id,month).all<Row>():Promise.resolve({results:[] as Row[]}),
  canAcademic?env.DB.prepare("SELECT x.id,x.title,x.assessment_date,x.maximum_marks,s.name subject_name,m.obtained_marks,m.percentage,m.grade_label,m.is_absent FROM assessments x JOIN assessment_marks m ON m.assessment_id=x.id AND m.organization_id=x.organization_id JOIN subjects s ON s.id=x.subject_id AND s.organization_id=x.organization_id WHERE x.organization_id=?1 AND m.student_id=?2 AND x.status='published' ORDER BY x.assessment_date DESC").bind(a.organizationId,profile.id).all<Row>():Promise.resolve({results:[] as Row[]}),
  canAcademic?env.DB.prepare("SELECT x.id,x.weekday,x.room_name,s.name subject_name,p.name period_name,p.starts_at,p.ends_at,trim(st.first_name||' '||coalesce(st.last_name,'')) teacher_name FROM timetable_entries x JOIN timetable_periods p ON p.id=x.period_id AND p.organization_id=x.organization_id LEFT JOIN subjects s ON s.id=x.subject_id AND s.organization_id=x.organization_id LEFT JOIN staff st ON st.id=x.staff_id AND st.organization_id=x.organization_id WHERE x.organization_id=?1 AND x.campus_id=?2 AND x.academic_year_id=?3 AND x.class_id=?4 AND (x.section_id IS NULL OR x.section_id=?5) AND x.status='active' ORDER BY x.weekday,p.starts_at").bind(a.organizationId,profile.campus_id,profile.academic_year_id,profile.class_id,profile.section_id).all<Row>():Promise.resolve({results:[] as Row[]}),
  canAcademic?env.DB.prepare("SELECT x.id,x.exam_name title,x.exam_date,x.starts_at,x.ends_at,x.room_name,s.name subject_name FROM examination_timetable_entries x JOIN subjects s ON s.id=x.subject_id AND s.organization_id=x.organization_id WHERE x.organization_id=?1 AND x.campus_id=?2 AND x.academic_year_id=?3 AND x.class_id=?4 AND (x.section_id IS NULL OR x.section_id=?5) AND x.status!='cancelled' ORDER BY x.exam_date,x.starts_at").bind(a.organizationId,profile.campus_id,profile.academic_year_id,profile.class_id,profile.section_id).all<Row>():Promise.resolve({results:[] as Row[]}),
  canAcademic?env.DB.prepare("SELECT id,title,description,resource_type,external_url,asset_id FROM learning_resources WHERE organization_id=?1 AND status='published' AND (campus_id IS NULL OR campus_id=?2) AND (academic_year_id IS NULL OR academic_year_id=?3) AND (class_id IS NULL OR class_id=?4) AND (section_id IS NULL OR section_id=?5) ORDER BY published_at DESC LIMIT 100").bind(a.organizationId,profile.campus_id,profile.academic_year_id,profile.class_id,profile.section_id).all<Row>():Promise.resolve({results:[] as Row[]}),
  canFinancial?env.DB.prepare("SELECT id,invoice_number,billing_month,due_on,total_amount,paid_amount,balance_amount,status FROM fee_invoices WHERE organization_id=?1 AND student_id=?2 ORDER BY due_on DESC LIMIT 100").bind(a.organizationId,child.id).all<Row>():Promise.resolve({results:[] as Row[]}),
  canAcademic ? env.DB.prepare(`
    SELECT x.id,x.title,x.kind,x.activity_type,x.instructions,x.due_at,x.max_points,s.name subject_name,
      sub.status submission_status,sub.submitted_at
    FROM assignments x
    LEFT JOIN subjects s ON s.id=x.subject_id AND s.organization_id=x.organization_id
    LEFT JOIN assignment_submissions sub ON sub.id=(
      SELECT a.id FROM assignment_submissions a WHERE a.organization_id=x.organization_id
        AND a.assignment_id=x.id AND a.student_id=?6 AND a.status!='draft'
      ORDER BY a.attempt_no DESC LIMIT 1)
    WHERE x.organization_id=?1 AND x.status IN ('published','closed') AND x.is_template=0
      AND (x.available_from IS NULL OR x.available_from<=?7)
      AND (sub.id IS NOT NULL OR (x.campus_id=?2 AND x.academic_year_id=?3 AND x.class_id=?4
        AND (x.section_id IS NULL OR x.section_id=?5) AND (x.target_student_id IS NULL OR x.target_student_id=?6)
        AND (NOT EXISTS(SELECT 1 FROM assignment_targets t WHERE t.organization_id=x.organization_id AND t.assignment_id=x.id)
          OR EXISTS(SELECT 1 FROM assignment_targets t WHERE t.organization_id=x.organization_id AND t.assignment_id=x.id
            AND t.campus_id=?2 AND t.class_id=?4 AND (t.section_id IS NULL OR t.section_id=?5) AND (t.student_id IS NULL OR t.student_id=?6)))))
    ORDER BY x.due_at DESC,x.title
  `).bind(a.organizationId,profile.campus_id,profile.academic_year_id,profile.class_id,profile.section_id,child.id,Date.now()).all<Row>() : Promise.resolve({results:[] as Row[]}),
  canAcademic?env.DB.prepare("SELECT g.id,x.title,g.raw_score,g.override_score,g.percentage,g.letter_grade,x.max_points FROM lms_gradebook_entries g JOIN assignments x ON x.id=g.assignment_id AND x.organization_id=g.organization_id WHERE g.organization_id=?1 AND g.student_id=?2 AND g.status='published' ORDER BY g.updated_at DESC LIMIT 100").bind(a.organizationId,child.id).all<Row>():Promise.resolve({results:[] as Row[]}),
  canAcademic?env.DB.prepare("SELECT e.id,e.title,e.description,e.reflection,e.entry_type,e.evidence_date,p.title portfolio_title FROM portfolio_entries e JOIN student_portfolios p ON p.id=e.portfolio_id AND p.organization_id=e.organization_id WHERE e.organization_id=?1 AND p.student_id=?2 AND p.status='published' AND e.status='approved' AND p.visibility IN ('guardians','school') AND e.visibility IN ('guardians','school') ORDER BY e.updated_at DESC LIMIT 100").bind(a.organizationId,child.id).all<Row>():Promise.resolve({results:[] as Row[]}),
  canAcademic ? env.DB.prepare(`
    SELECT x.id,x.title,s.name subject_name,x.opens_at,x.closes_at,at.status attempt_status,
      CASE WHEN x.show_result=1 AND at.status='graded' THEN at.percentage END percentage
    FROM lms_assessments x LEFT JOIN subjects s ON s.id=x.subject_id AND s.organization_id=x.organization_id
    LEFT JOIN lms_assessment_attempts at ON at.id=(SELECT t.id FROM lms_assessment_attempts t
      WHERE t.assessment_id=x.id AND t.organization_id=x.organization_id AND t.student_id=?6
      ORDER BY t.attempt_no DESC LIMIT 1)
    WHERE x.organization_id=?1 AND x.status IN ('published','closed') AND (
      at.id IS NOT NULL OR (x.campus_id=?2 AND (x.academic_year_id IS NULL OR x.academic_year_id=?3)
      AND (x.class_id IS NULL OR x.class_id=?4) AND (x.section_id IS NULL OR x.section_id=?5)
      AND (x.assignment_mode!='students' OR EXISTS(SELECT 1 FROM lms_assessment_assignments t
        WHERE t.organization_id=x.organization_id AND t.assessment_id=x.id AND t.student_id=?6))))
    ORDER BY x.opens_at DESC,x.title
  `).bind(a.organizationId,profile.campus_id,profile.academic_year_id,profile.class_id,profile.section_id,child.id).all<Row>() : Promise.resolve({results:[] as Row[]}),
  canAcademic ? env.DB.prepare(`
    SELECT id,json_extract(data_json,'$.assessment_name') title,json_extract(data_json,'$.subject_code') subject,
      json_extract(data_json,'$.year_code') year,json_extract(data_json,'$.obtained_marks') marks,
      json_extract(data_json,'$.maximum_marks') maximum FROM person_historical_records
    WHERE organization_id=?1 AND student_id=?2 AND record_type='academic_history'
    ORDER BY year DESC,title,subject
  `).bind(a.organizationId,child.id).all<Row>() : Promise.resolve({results:[] as Row[]}),
 ]);
 const summary={marked:records.results.length,present:0,absent:0,late:0,leave:0,half_day:0};for(const r of records.results)if(r.status in summary && r.status!=='marked')summary[r.status as keyof typeof summary]++;
 const canEditContact=canAcademic&&await canEditChildContact(env.DB,a,child.id);
 return Response.json({children,canAcademic,canFinancial,canEditContact,canApplyLeave:canAcademic&&a.permissions.has("communications.send"),fees:fees.results,assignments:assignments.results,grades:grades.results,portfolios:portfolios.results,profile,today,month,records:records.results,summary,results:results.results,onlineExams:onlineExams.results,historicalResults:historicalResults.results,timetable:timetable.results,exams:exams.results,resources:resources.results},{headers:{'cache-control':'private, no-store'}});
}
