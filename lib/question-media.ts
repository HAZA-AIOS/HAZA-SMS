import type {D1Database} from '@cloudflare/workers-types';
import type {AuthzContext} from './authorization';
import {assessmentAudience,assessmentCampus,enrolled} from './assessment-safety';
import {parseObject} from './question-types';
type Row=Record<string,any>;
export function questionMediaType(bytes:Uint8Array,mime:string){
 const ascii=(start:number,n:number)=>String.fromCharCode(...bytes.slice(start,start+n));
 if(mime==='image/png'&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))return 'image';
 if(mime==='image/jpeg'&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image';
 if(mime==='image/webp'&&ascii(0,4)==='RIFF'&&ascii(8,4)==='WEBP')return 'image';
 if(['audio/wav','audio/x-wav'].includes(mime)&&ascii(0,4)==='RIFF'&&ascii(8,4)==='WAVE')return 'audio';
 if(mime==='audio/ogg'&&ascii(0,4)==='OggS')return 'audio';
 if(mime==='audio/mpeg'&&(ascii(0,3)==='ID3'||bytes[0]===255&&(bytes[1]&224)===224))return 'audio';
 return null;
}
export async function mediaBankAccess(db:D1Database,a:AuthzContext,bankId:string){
 if(!a.permissions.has('assignments.manage')||!['manager','teacher'].includes(assessmentAudience(a)))return false;
 const bank=await db.prepare('SELECT b.*,s.campus_id subject_campus_id FROM lms_question_banks b LEFT JOIN subjects s ON s.id=b.subject_id AND s.organization_id=b.organization_id WHERE b.organization_id=?1 AND b.id=?2').bind(a.organizationId,bankId).first<Row>();
 if(!bank||(bank.subject_campus_id&&!assessmentCampus(a,bank.subject_campus_id)))return false;if(a.organizationWide||bank.created_by===a.userId)return true;
 if(!a.linkedStaffId||!bank.subject_id)return false;
 const scopes=(await db.prepare("SELECT campus_id FROM teacher_subject_assignments WHERE organization_id=?1 AND staff_id=?2 AND subject_id=?3 AND status='active'").bind(a.organizationId,a.linkedStaffId,bank.subject_id).all<Row>()).results;
 return scopes.some(x=>assessmentCampus(a,x.campus_id)&&(!a.activeCampusId||a.activeCampusId===x.campus_id));
}
export async function mayReadQuestionMedia(db:D1Database,a:AuthzContext,media:Row){
 if(await mediaBankAccess(db,a,media.bank_id))return true;
 if(!a.permissions.has('assignments.view')||assessmentAudience(a)!=='student'||!a.linkedStudentId)return false;
 const attempts=(await db.prepare("SELECT at.* FROM lms_assessment_attempts at WHERE at.organization_id=?1 AND at.student_id=?2 AND at.status='in_progress' AND EXISTS(SELECT 1 FROM json_each(at.snapshot_json,'$.questions') q WHERE json_extract(json_extract(q.value,'$.response_spec_json'),'$.media.id')=?3)").bind(a.organizationId,a.linkedStudentId,media.id).all<Row>()).results;
 for(const at of attempts){
  if(at.deadline_at!==null&&at.deadline_at<=Date.now())continue;
  const x=await db.prepare("SELECT * FROM lms_assessments WHERE organization_id=?1 AND id=?2 AND status='published'").bind(a.organizationId,at.assessment_id).first<Row>();
  if(!x||a.activeCampusId&&a.activeCampusId!==x.campus_id||!await enrolled(db,a,x,a.linkedStudentId))continue;
  const snap=parseObject(at.snapshot_json);
  for(const q of snap.questions||[]){
   if(parseObject(q.response_spec_json).media?.id!==media.id)continue;
   if(!at.runner_version)return true;
   const active=await db.prepare("SELECT question_id FROM lms_attempt_questions WHERE organization_id=?1 AND attempt_id=?2 AND question_id=?3 AND status='active' AND (deadline_at IS NULL OR deadline_at>?4) AND (section_deadline_at IS NULL OR section_deadline_at>?4)").bind(a.organizationId,at.id,q.id,Date.now()).first();
   if(active)return true;
  }
 }
 return false;
}
export function mediaRange(header:string|null,size:number){
 if(!header)return null;const match=/^bytes=(\d*)-(\d*)$/.exec(header);if(!match||!match[1]&&!match[2])throw Error('Invalid range');
 const offset=match[1]?Number(match[1]):Math.max(0,size-Number(match[2])),end=match[1]?(match[2]?Number(match[2]):size-1):size-1;
 if(!Number.isSafeInteger(offset)||!Number.isSafeInteger(end)||offset<0||offset>=size||end<offset||!match[1]&&Number(match[2])===0)throw Error('Invalid range');
 return {offset,length:Math.min(end,size-1)-offset+1};
}
