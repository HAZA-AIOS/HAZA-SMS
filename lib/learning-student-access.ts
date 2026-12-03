import type {D1Database} from '@cloudflare/workers-types';
import type {AuthzContext} from './authorization';
/** Current active teaching or family links, scoped before returning learner records. */
export async function learningStudentIds(db:D1Database,a:AuthzContext,year=''):Promise<Set<string>|null>{
 if(a.organizationWide)return null;
 if(a.linkedStudentId)return new Set([a.linkedStudentId]);
 if(a.linkedGuardianId){const rows=await db.prepare("SELECT sg.student_id id FROM student_guardians sg JOIN guardians g ON g.id=sg.guardian_id AND g.organization_id=?1 AND g.status='active' JOIN students s ON s.id=sg.student_id AND s.organization_id=g.organization_id AND s.enrollment_status='active' WHERE EXISTS(SELECT 1 FROM enrollments e WHERE e.student_id=s.id AND e.organization_id=s.organization_id AND e.status='active') AND g.id=?2 AND sg.receives_academic=1").bind(a.organizationId,a.linkedGuardianId).all<{id:string}>();return new Set(rows.results.map(r=>r.id));}
 if(!a.linkedStaffId)return new Set();
 const rows=await db.prepare(`SELECT DISTINCT e.student_id id FROM enrollments e JOIN students s ON s.id=e.student_id AND s.organization_id=e.organization_id AND s.enrollment_status='active' WHERE e.organization_id=?1 AND e.status='active' AND (?3='' OR e.academic_year_id=?3) AND (?4='' OR e.campus_id=?4) AND (
 EXISTS(SELECT 1 FROM teacher_subject_assignments ta WHERE ta.organization_id=e.organization_id AND ta.staff_id=?2 AND ta.status='active' AND ta.campus_id=e.campus_id AND ta.academic_year_id=e.academic_year_id AND ta.class_id=e.class_id AND (ta.section_id IS NULL OR ta.section_id=e.section_id))
 OR EXISTS(SELECT 1 FROM class_teacher_assignments ta WHERE ta.organization_id=e.organization_id AND ta.staff_id=?2 AND ta.status='active' AND ta.campus_id=e.campus_id AND ta.academic_year_id=e.academic_year_id AND ta.class_id=e.class_id AND (ta.section_id IS NULL OR ta.section_id=e.section_id)))`).bind(a.organizationId,a.linkedStaffId,year,a.activeCampusId||'').all<{id:string}>();return new Set(rows.results.map(r=>r.id));
}
