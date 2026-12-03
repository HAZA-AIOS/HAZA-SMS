import type { D1Database } from '@cloudflare/workers-types';
import type { AuthzContext } from './authorization';

type DB = D1Database;
export type Assessment = Record<string, any>;
export type Audience = 'manager' | 'teacher' | 'student' | 'parent' | 'denied';
export function assessmentAudience(a: AuthzContext): Audience {
  // Linked learner identities stay learners even if a membership was given broad campus scope.
  if (a.linkedStudentId) return 'student';
  if (a.linkedGuardianId) return 'parent';
  if (a.organizationWide) return 'manager';
  if (a.linkedStaffId) return 'teacher';
  return a.permissions.has('assignments.manage') ? 'manager' : 'denied';
}
export function assessmentCampus(a: AuthzContext, campus: string | null) {
  return !!campus && (!a.activeCampusId || a.activeCampusId===campus) && (a.organizationWide || a.allowedCampusIds.has(campus));
}
export async function enrolled(db: DB, a: AuthzContext, x: Assessment, studentId: string, ignoreAssignment=false) {
  if (!assessmentCampus(a, x.campus_id)) return false;
  if(!ignoreAssignment&&x.assignment_mode==='students'&&!await db.prepare('SELECT student_id FROM lms_assessment_assignments WHERE organization_id=?1 AND assessment_id=?2 AND student_id=?3').bind(a.organizationId,x.id,studentId).first())return false;
  return !!await db.prepare(`SELECT e.id FROM enrollments e JOIN students s ON s.id=e.student_id AND s.organization_id=e.organization_id
    WHERE e.organization_id=?1 AND e.student_id=?2 AND e.status='active' AND s.enrollment_status='active'
    AND e.campus_id=?3 AND (?4 IS NULL OR e.academic_year_id=?4) AND (?5 IS NULL OR e.class_id=?5)
    AND (?6 IS NULL OR e.section_id=?6) LIMIT 1`).bind(a.organizationId, studentId, x.campus_id, x.academic_year_id, x.class_id, x.section_id).first();
}
export async function canTeach(db: DB, a: AuthzContext, x: Assessment) {
  if (!assessmentCampus(a, x.campus_id)) return false;
  if (a.organizationWide) return true;
  if (!a.linkedStaffId) return assessmentAudience(a)==='manager';
  // Teacher access follows the current academic assignment, not just authorship.
  return !!await db.prepare(`SELECT id FROM teacher_subject_assignments WHERE organization_id=?1 AND staff_id=?2
    AND campus_id=?3 AND academic_year_id=?4 AND class_id=?5 AND subject_id=?6 AND status='active'
    AND (section_id IS NULL OR section_id=?7) LIMIT 1`).bind(a.organizationId,a.linkedStaffId,x.campus_id,x.academic_year_id,x.class_id,x.subject_id,x.section_id).first();
}
export async function familyStudents(db: DB, a: AuthzContext) {
  if (!a.linkedGuardianId) return [] as string[];
  const rows=await db.prepare(`SELECT s.id FROM student_guardians sg JOIN guardians g ON g.id=sg.guardian_id
    JOIN students s ON s.id=sg.student_id WHERE sg.guardian_id=?1 AND g.organization_id=?2 AND s.organization_id=?2
    AND g.status='active' AND s.enrollment_status='active' AND EXISTS(SELECT 1 FROM enrollments e WHERE e.student_id=s.id AND e.organization_id=s.organization_id AND e.status='active') AND sg.receives_academic=1`).bind(a.linkedGuardianId,a.organizationId).all<{id:string}>();
  return rows.results.map(x=>x.id);
}
export async function visibleAssessment(db: DB, a: AuthzContext, x: Assessment, family: string[]=[]) {
  const audience=assessmentAudience(a);
  if (x.organization_id!==a.organizationId || !assessmentCampus(a,x.campus_id)) return false;
  if (audience==='manager' || audience==='teacher') return canTeach(db,a,x);
  if (!['published','closed'].includes(x.status)) return false;
  if (audience==='student') return enrolled(db,a,x,a.linkedStudentId!);
  if (audience==='parent') {for(const id of family) if(await enrolled(db,a,x,id)) return true;}
  return false;
}
export function releasedAttempt(at: Assessment, x: Assessment, learner: boolean) {
  if (!learner || (x.show_result && at.status==='graded')) return at;
  const {auto_score,manual_score,total_score,percentage,teacher_feedback,reviewed_by,reviewed_at, ...safe}=at;
  return {...safe,auto_score:null,manual_score:null,total_score:null,percentage:null,teacher_feedback:null};
}
export function validScore(value: unknown, max: number) {
  if (value===null || value===undefined || value==='') return null;
  const n=Number(value);return Number.isFinite(n)&&n>=0&&n<=max?n:null;
}
export function available(x: Assessment, now: number) {
  return x.status==='published' && (!x.opens_at || now>=x.opens_at) && (!x.closes_at || now<x.closes_at);
}
export function attemptDeadline(x: Assessment, now: number) {
  const duration=Number(x.duration_minutes);
  if (!Number.isFinite(duration)||duration<1) throw new Error('Assessment duration is invalid.');
  if(x.timer_mode==='none')return x.closes_at?Number(x.closes_at):null;
  return Math.min(now+duration*60000,x.closes_at?Number(x.closes_at):Infinity);
}
