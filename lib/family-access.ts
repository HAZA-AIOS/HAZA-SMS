import type {D1Database} from '@cloudflare/workers-types';
import type {AuthzContext} from './authorization';
export type FamilyChild={id:string;first_name:string;last_name:string|null;admission_number:string;receives_academic:number;receives_financial:number};
export async function familyChildren(db:D1Database,a:AuthzContext):Promise<FamilyChild[]>{
 if(!a.linkedGuardianId||a.organizationWide||a.linkedStaffId||a.linkedStudentId)return [];
 return (await db.prepare("SELECT DISTINCT s.id,s.first_name,s.last_name,s.admission_number,sg.receives_academic,sg.receives_financial FROM student_guardians sg JOIN guardians g ON g.id=sg.guardian_id AND g.organization_id=?1 AND g.status='active' JOIN students s ON s.id=sg.student_id AND s.organization_id=g.organization_id AND s.enrollment_status='active' WHERE EXISTS(SELECT 1 FROM enrollments e WHERE e.organization_id=s.organization_id AND e.student_id=s.id AND e.status='active') AND g.id=?2 AND (sg.receives_academic=1 OR sg.receives_financial=1) ORDER BY s.first_name,s.last_name,s.id").bind(a.organizationId,a.linkedGuardianId).all<FamilyChild>()).results;
}
