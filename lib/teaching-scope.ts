import type {D1Database} from '@cloudflare/workers-types';
type Actor={organizationId:string;organizationWide:boolean;linkedStaffId:string|null;personalStaff?:boolean};
type Row=Record<string,any>;
export const teachingOnly=(a:Actor)=>!a.organizationWide&&Boolean(a.personalStaff||a.linkedStaffId);
export async function teachingScopes(db:D1Database,a:Actor){return (await db.prepare("SELECT campus_id,academic_year_id,class_id,section_id,subject_id FROM teacher_subject_assignments WHERE organization_id=?1 AND staff_id=?2 AND status='active'").bind(a.organizationId,a.linkedStaffId||'__unlinked_staff__').all<Row>()).results;}
export function coversTeaching(scopes:Row[],row:Row){return scopes.some(s=>s.campus_id===row.campus_id&&s.academic_year_id===row.academic_year_id&&s.class_id===row.class_id&&s.subject_id===row.subject_id&&(!s.section_id||s.section_id===row.section_id));}
/** Static alias/parameter arguments are supplied only by route code. */
export function teachingPredicate(alias:string,parameter:string){return `EXISTS(SELECT 1 FROM teacher_subject_assignments ta WHERE ta.organization_id=${alias}.organization_id AND ta.staff_id=${parameter} AND ta.status='active' AND ta.campus_id=${alias}.campus_id AND ta.academic_year_id=${alias}.academic_year_id AND ta.class_id=${alias}.class_id AND ta.subject_id=${alias}.subject_id AND (ta.section_id IS NULL OR ta.section_id=${alias}.section_id))`;}
