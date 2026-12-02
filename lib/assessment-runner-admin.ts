import type {D1Database} from '@cloudflare/workers-types';
import type {AuthzContext} from './authorization';
import {canTeach,enrolled,type Assessment as Row} from './assessment-safety';
import {parseObject,QUESTION_TYPES} from './question-types';
const fail=(error:string,status=400)=>Response.json({error},{status});
export async function runnerAdminAction(db:D1Database,a:AuthzContext,b:Row,audit:(action:string,id:string,meta?:Row)=>Promise<void>):Promise<Response>{
 if(!a.permissions.has('assignments.manage'))return fail('Management permission is required.',403);
 if(b.action==='timing_profile'){
  if(!a.organizationWide||!a.permissions.has('lms.settings.manage'))return fail('Organization-wide LMS settings permission is required.',403);
  const grade=b.gradeLevelId||null,subject=b.subjectId||null;
  if(grade&&!await db.prepare('SELECT id FROM grade_levels WHERE id=?1 AND organization_id=?2').bind(grade,a.organizationId).first()||subject&&!await db.prepare('SELECT id FROM subjects WHERE id=?1 AND organization_id=?2').bind(subject,a.organizationId).first())return fail('Invalid timing profile scope.');
  const prior=await db.prepare("SELECT * FROM lms_timing_profiles WHERE organization_id=?1 AND coalesce(grade_level_id,'')=coalesce(?2,'') AND coalesce(subject_id,'')=coalesce(?3,'')").bind(a.organizationId,grade,subject).first<Row>();
  const settings=parseObject(prior?.settings_json),seconds=b.seconds===null?null:Number(b.seconds);
  if(seconds!==null&&(!Number.isInteger(seconds)||seconds<5||seconds>7200))return fail('Time must be 5–7,200 seconds.');
  if(b.questionType){if(!QUESTION_TYPES.some(q=>q.id===b.questionType)||!['easy','medium','hard'].includes(b.difficulty))return fail('Invalid timing type or difficulty.');settings.byType=settings.byType||{};settings.byType[b.questionType]=settings.byType[b.questionType]||{};if(seconds===null)delete settings.byType[b.questionType][b.difficulty];else settings.byType[b.questionType][b.difficulty]=seconds;}
  else if(seconds===null)delete settings.defaultQuestionSeconds;else settings.defaultQuestionSeconds=seconds;
  const id=prior?.id||crypto.randomUUID();await db.prepare(`INSERT INTO lms_timing_profiles(id,organization_id,grade_level_id,subject_id,settings_json,updated_by) VALUES(?1,?2,?3,?4,?5,?6) ON CONFLICT(id) DO UPDATE SET settings_json=excluded.settings_json,status='active',updated_by=excluded.updated_by,updated_at=unixepoch()*1000`).bind(id,a.organizationId,grade,subject,JSON.stringify(settings),a.userId).run();await audit('learning.timing.profile',id,{grade,subject,type:b.questionType||null,seconds});return Response.json({ok:true});
 }
 if(!a.permissions.has('lms.review'))return fail('Review permission is required.',403);
 if(b.action==='runner_accommodation'){
  const x=await db.prepare('SELECT * FROM lms_assessments WHERE id=?1 AND organization_id=?2').bind(b.assessmentId,a.organizationId).first<Row>();
  if(!x||!await canTeach(db,a,x)||!await enrolled(db,a,x,String(b.studentId),true))return fail('Assessment or enrolled student not found.',404);
  const multiplier=Number(b.multiplier),extra=Number(b.extraAttempts??0),reason=String(b.reason||'').trim();
  if(!Number.isFinite(multiplier)||multiplier<1||multiplier>5||!Number.isInteger(extra)||extra<0||extra>20||!reason||reason.length>1000)return fail('Provide a 1–5 time multiplier, 0–20 extra attempts and a reason.');
  await db.prepare(`INSERT INTO lms_assessment_accommodations(organization_id,assessment_id,student_id,time_multiplier,untimed,extra_attempts,reason,approved_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8) ON CONFLICT(assessment_id,student_id) DO UPDATE SET time_multiplier=excluded.time_multiplier,untimed=excluded.untimed,extra_attempts=excluded.extra_attempts,reason=excluded.reason,approved_by=excluded.approved_by,updated_at=unixepoch()*1000`).bind(a.organizationId,x.id,b.studentId,multiplier,b.untimed===true?1:0,extra,reason,a.userId).run();await audit('learning.assessment.accommodation',x.id,{studentId:b.studentId,multiplier,untimed:!!b.untimed,extra});return Response.json({ok:true});
 }
 const at=await db.prepare('SELECT * FROM lms_assessment_attempts WHERE id=?1 AND organization_id=?2').bind(String(b.attemptId||''),a.organizationId).first<Row>();
 const x=at?await db.prepare('SELECT * FROM lms_assessments WHERE id=?1 AND organization_id=?2').bind(at.assessment_id,a.organizationId).first<Row>():null;
 if(!at||!x||!at.runner_version||!await canTeach(db,a,x))return fail('Runner attempt not found.',404);
 const reason=String(b.reason||'').trim(),requestId=String(b.requestId||'');if(!reason||reason.length>1000||!/^[a-f0-9-]{36}$/i.test(requestId))return fail('A reason and request identifier are required.');
 const prior=await db.prepare('SELECT * FROM lms_attempt_adjustments WHERE id=?1 AND organization_id=?2').bind(requestId,a.organizationId).first<Row>();if(prior)return prior.attempt_id===at.id&&prior.action===b.action?Response.json({ok:true,replayed:true}):fail('Adjustment identifier conflicts.',409);
 if(Number(b.expectedVersion)!==at.state_version)return fail('Attempt changed. Reload before adjusting.',409);
 const states:Record<string,string>={runner_suspend:'suspended',runner_resume:'in_progress',runner_restart:'voided'};
 const next=states[b.action];if(!next)return fail('Unsupported adjustment.');
 if(b.action==='runner_suspend'&&at.status!=='in_progress'||b.action==='runner_resume'&&at.status!=='suspended'||b.action==='runner_restart'&&!['in_progress','suspended','expired'].includes(at.status))return fail('This attempt state does not permit that adjustment.',409);
 const token=crypto.randomUUID(),stmts=[db.prepare('UPDATE lms_assessment_attempts SET status=?1,state_version=state_version+1,submission_key=?2,updated_at=?3 WHERE id=?4 AND organization_id=?5 AND state_version=?6').bind(next,token,Date.now(),at.id,a.organizationId,at.state_version)];
 stmts.push(db.prepare('INSERT INTO lms_attempt_adjustments(id,organization_id,attempt_id,action,reason,actor_user_id) SELECT ?1,?2,?3,?4,?5,?6 WHERE EXISTS(SELECT 1 FROM lms_assessment_attempts WHERE id=?3 AND submission_key=?7)').bind(requestId,a.organizationId,at.id,b.action,reason,a.userId,token));
 if(b.action==='runner_restart')stmts.push(db.prepare("UPDATE lms_attempt_questions SET status='skipped',finalized_at=?3 WHERE attempt_id=?1 AND organization_id=?2 AND status IN ('active','not_opened') AND EXISTS(SELECT 1 FROM lms_assessment_attempts WHERE id=?1 AND submission_key=?4 AND status='voided')").bind(at.id,a.organizationId,Date.now(),token));
 if(b.action==='runner_restart')stmts.push(db.prepare(`INSERT INTO lms_assessment_accommodations(organization_id,assessment_id,student_id,extra_attempts,reason,approved_by) SELECT ?1,?2,?3,1,?4,?5 WHERE EXISTS(SELECT 1 FROM lms_assessment_attempts WHERE id=?6 AND submission_key=?7) ON CONFLICT(assessment_id,student_id) DO UPDATE SET extra_attempts=extra_attempts+1,reason=excluded.reason,approved_by=excluded.approved_by,updated_at=unixepoch()*1000`).bind(a.organizationId,at.assessment_id,at.student_id,reason,a.userId,at.id,token));
 const result=await db.batch(stmts);if(!result[0].meta.changes)return fail('Attempt changed. Reload before adjusting.',409);await audit('learning.assessment.adjustment',at.id,{action:b.action,state:next});return Response.json({ok:true});
}
