import type {D1Database} from '@cloudflare/workers-types';
import type {AuthzContext} from './authorization';
import {assessmentAudience,canTeach,enrolled,familyStudents} from './assessment-safety';
type Row=Record<string,any>;
export async function achievementVisible(db:D1Database,a:AuthzContext,p:Row,studentId:string){
 if(a.activeCampusId&&p.campus_id!==a.activeCampusId)return false;
 const role=assessmentAudience(a),scope={...p,section_id:null};
 if(['manager','teacher'].includes(role))return a.permissions.has('assignments.manage')&&await canTeach(db,a,scope)&&(!studentId||await enrolled(db,a,scope,studentId,true));
 if(role==='student')return studentId===a.linkedStudentId&&await enrolled(db,a,scope,studentId,true);
 if(role==='parent')return (await familyStudents(db,a)).includes(studentId)&&await enrolled(db,a,scope,studentId,true);
 return false;
}
