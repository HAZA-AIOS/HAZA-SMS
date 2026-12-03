import {loadReportIdentity,reportOrientations} from "../../../../../lib/report-identity";
import {renderReport,reportTable} from "../../../../../lib/report-layout";
import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../../../lib/authorization";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ studentId: string }> }) {
  const auth = await authorize("result_cards.print");
  if (!auth) return new Response("You do not have permission to print result cards.", { status: 403 });
  const { studentId } = await context.params;
  const url = new URL(request.url), assessmentId = url.searchParams.get("assessmentId")?.slice(0, 80) || "";
  const assessment = await env.DB.prepare("SELECT * FROM assessments WHERE id=?1 AND organization_id=?2 AND status='published'").bind(assessmentId, auth.organizationId).first<Record<string, unknown>>();
  if (!assessment || (auth.activeCampusId && assessment.campus_id !== auth.activeCampusId)) return new Response("Published result not found.", { status: 404 });
  const denied = await requireCampusAccess(auth, String(assessment.campus_id), "result_cards.print"); if (denied) return denied;
  const student = await env.DB.prepare(`SELECT s.*,(SELECT trim(gu.first_name||' '||coalesce(gu.last_name,'')) FROM student_guardians sg JOIN guardians gu ON gu.id=sg.guardian_id AND gu.organization_id=s.organization_id WHERE sg.student_id=s.id ORDER BY sg.is_primary DESC,gu.id LIMIT 1) guardian_name,e.roll_number,c.name campus_name,cl.name class_name,se.name section_name,y.name academic_year_name,t.name term_name
    FROM students s JOIN enrollments e ON e.student_id=s.id AND e.organization_id=s.organization_id JOIN campuses c ON c.id=e.campus_id JOIN classes cl ON cl.id=e.class_id LEFT JOIN sections se ON se.id=e.section_id JOIN academic_years y ON y.id=e.academic_year_id LEFT JOIN academic_terms t ON t.id=?5
    WHERE s.id=?1 AND s.organization_id=?2 AND e.campus_id=?3 AND e.academic_year_id=?4 AND e.class_id=?6 AND (?7 IS NULL OR e.section_id=?7) AND e.status='active' ORDER BY e.updated_at DESC,e.id LIMIT 1`)
    .bind(studentId, auth.organizationId, assessment.campus_id, assessment.academic_year_id, assessment.term_id || "",assessment.class_id,assessment.section_id||null).first<Record<string, unknown>>();
  if (!student) return new Response("Student result not found.", { status: 404 });
  const selfScoped = await env.DB.prepare("SELECT r.key FROM membership_roles mr JOIN roles r ON r.id=mr.role_id WHERE mr.membership_id=?1 AND r.key IN ('parent','student')").bind(auth.membershipId).all<{ key: string }>();
  if (selfScoped.results.some((v) => v.key === "student") && (auth.linkedStudentId ? auth.linkedStudentId !== studentId : String(student.email || "").toLowerCase() !== auth.email.toLowerCase())) return new Response("You may view only your own result card.", { status: 403 });
  if (selfScoped.results.some((v) => v.key === "parent")) {
    const linked = await env.DB.prepare("SELECT 1 ok FROM guardians g JOIN student_guardians sg ON sg.guardian_id=g.id WHERE sg.student_id=?1 AND (?2 IS NOT NULL AND g.id=?2 OR ?2 IS NULL AND lower(g.email)=lower(?3)) LIMIT 1").bind(studentId, auth.linkedGuardianId, auth.email).first();
    if (!linked) return new Response("You may view result cards only for your linked children.", { status: 403 });
  }
  const rows = await env.DB.prepare(`SELECT a.title,s.name subject_name,a.maximum_marks,m.obtained_marks,m.percentage,m.grade_label,m.grade_point,m.is_passing,m.is_absent,m.teacher_remarks
    FROM assessments a JOIN subjects s ON s.id=a.subject_id JOIN assessment_marks m ON m.assessment_id=a.id AND m.student_id=?3 AND m.organization_id=a.organization_id
    WHERE a.organization_id=?1 AND a.campus_id=?2 AND a.academic_year_id=?4 AND a.class_id=?5 AND coalesce(a.section_id,'')=coalesce(?6,'') AND coalesce(a.term_id,'')=coalesce(?7,'') AND a.status='published' ORDER BY s.name,a.assessment_date`)
    .bind(auth.organizationId, assessment.campus_id, studentId, assessment.academic_year_id, assessment.class_id, assessment.section_id || "", assessment.term_id || "").all<Record<string, unknown>>();
  const scored = rows.results.filter((v) => !v.is_absent), total = scored.reduce((n, v) => n + Number(v.maximum_marks || 0), 0), obtained = scored.reduce((n, v) => n + Number(v.obtained_marks || 0), 0), percentage = total ? Math.round(obtained / total * 10000) / 100 : 0;
  await env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'result.card.print','student',?5,'success',?6)").bind(crypto.randomUUID(), auth.organizationId, assessment.campus_id, auth.userId, studentId, JSON.stringify({ assessmentId, subjects: rows.results.length })).run();
  const identity=await loadReportIdentity(env.DB,auth.organizationId,String(assessment.campus_id));
  const html=renderReport({identity,layout:url.searchParams.get("orientation")==="portrait"?"student":"student-wide",title:"Student Result Card",
    values:[["Marks",obtained+" / "+total],["Overall",total?percentage+"%":""],["Term",String(student.term_name||"")],["Academic year",String(student.academic_year_name||"")]],
    facts:[["Admission no.",student.admission_number],["Student name",[student.first_name,student.last_name].filter(Boolean).join(" ")],["Guardian name",student.guardian_name],
      ["Class",[student.class_name,student.section_name].filter(Boolean).join(" / ")],["Roll no.",student.roll_number]],
    photoId:String(student.photo_asset_id||""),orientationLinks:reportOrientations(request),
    content:reportTable(["Subject","Assessment","Marks","%","Grade","Status","Teacher remarks"],rows.results.map(v=>[v.subject_name,v.title,
      v.is_absent?"Absent":[v.obtained_marks,v.maximum_marks].join(" / "),v.is_absent||v.percentage==null?"":v.percentage+"%",v.grade_label,v.is_absent?"Absent":v.is_passing?"Pass":"Not passing",v.teacher_remarks]))+
      '<div style="display:flex;justify-content:space-between;margin:18mm 2mm 2mm"><span>Class Teacher</span><span>Principal</span></div>'});
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store", "content-security-policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'self'" } });
}
