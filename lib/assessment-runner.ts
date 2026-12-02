import type {D1Database} from '@cloudflare/workers-types';
import type {AuthzContext} from './authorization';
import {assessmentAudience,enrolled,type Assessment as Row} from './assessment-safety';
import {evaluateQuestion,publicQuestion} from './question-types';
const fail=(error:string,status=400)=>Response.json({error},{status});
const terminal=(s:string)=>['submitted','graded','expired','voided','cancelled'].includes(s);
const minDeadline=(...values:(number|null|undefined)[])=>{const defined=values.filter(v=>v!==null&&v!==undefined) as number[];return defined.length?Math.min(...defined):null;};
export async function runnerAction(db:D1Database,a:AuthzContext,b:Row,audit:(action:string,id:string,meta?:Row)=>Promise<void>):Promise<Response>{
 if(assessmentAudience(a)!=='student')return fail('A linked student account is required.',403);
 const get=async()=>db.prepare('SELECT * FROM lms_assessment_attempts WHERE id=?1 AND organization_id=?2 AND student_id=?3').bind(String(b.attemptId||''),a.organizationId,a.linkedStudentId).first<Row>();
 const at=await get();if(!at||!at.runner_version)return fail('Timed runner attempt not found.',404);
 const x=await db.prepare('SELECT * FROM lms_assessments WHERE id=?1 AND organization_id=?2').bind(at.assessment_id,a.organizationId).first<Row>();
 if(!x||!await enrolled(db,a,x,a.linkedStudentId!))return fail('Attempt not found.',404);
 const snap=JSON.parse(at.snapshot_json),timing=snap.timing,questions=snap.questions as Row[],now=Date.now(),action=String(b.action);
 const states=(await db.prepare('SELECT * FROM lms_attempt_questions WHERE attempt_id=?1 AND organization_id=?2 ORDER BY position').bind(at.id,a.organizationId).all<Row>()).results;
 const statePayload=async()=>{
  const current=await get();if(!current)return fail('Attempt not found.',404);const rows=(await db.prepare('SELECT * FROM lms_attempt_questions WHERE attempt_id=?1 AND organization_id=?2 ORDER BY position').bind(at!.id,a.organizationId).all<Row>()).results;
  const active=rows.find(r=>r.status==='active'),next=rows.find(r=>r.status==='not_opened'),q=active?questions.find(q=>q.id===active.question_id):null,released=!!x.show_result&&current.status==='graded';
  return {ok:true,attemptId:current.id,status:current.status,stateVersion:current.state_version,serverNow:Date.now(),deadlineAt:current.deadline_at,timerMode:timing.mode,total:rows.length,completed:rows.filter(r=>['submitted','timed_out','skipped'].includes(r.status)).length,nextPosition:next?.position??null,nextAllowanceSeconds:next&&['question','combined','practice'].includes(timing.mode)?timing.allowances[next.position]:null,nextGroupSeconds:next&&timing.mode==='section'?timing.sectionSeconds:null,current:active&&q?{position:active.position,question:publicQuestion(q),options:q.options.map((o:Row)=>({id:o.id,question_id:q.id,option_text:o.option_text,sort_order:o.sort_order})),startedAt:active.started_at,deadlineAt:active.deadline_at,sectionDeadlineAt:active.section_deadline_at,guideDeadline:timing.mode==='practice'?active.started_at+timing.allowances[active.position]*1000:null,answer:active.answer_json?JSON.parse(active.answer_json):null,answerVersion:active.answer_version,savedAt:active.saved_at}:null,progress:rows.map(r=>({position:r.position,status:r.status,section:r.section_no})),resultReleased:released,...(released?{percentage:current.percentage,totalScore:current.total_score,passed:Number(current.percentage)>=Number(snap.assessment.pass_mark??60)}:{})};
 };
 if(terminal(at.status)||at.status==='suspended')return Response.json(await statePayload(),{headers:{'cache-control':'private, no-store'}});
 if(at.status!=='in_progress')return fail('Attempt is not accepting answers.',409);
 const globalExpired=at.deadline_at!==null&&now>=Number(at.deadline_at)||x.status!=='published';
 const expired=states.filter(s=>['active','not_opened'].includes(s.status)&&(globalExpired||s.deadline_at!==null&&now>=s.deadline_at||s.section_deadline_at!==null&&now>=s.section_deadline_at));
 const mutating=action!=='runner_state';
 if(mutating&&Number(b.expectedVersion)!==Number(at.state_version))return fail('Attempt changed in another tab. Reload the saved state.',409);
 const current=states.find(s=>s.status==='active'),next=states.find(s=>s.status==='not_opened');
 let opening:Row|null=null,saving:Row|null=null,answerJson:string|null=null,sectionDeadline:number|null=null;
 const finals=new Map<string,string>(expired.map(s=>[s.question_id,'timed_out']));
 const response=b.response;
 if(!globalExpired&&!expired.length){
  if(action==='runner_open'){
   if(current)return Response.json(await statePayload());if(!next)return fail('No unopened question remains.',409);opening=next;
   if(timing.mode==='section')sectionDeadline=next.section_deadline_at??now+Number(timing.sectionSeconds)*1000;
  }else if(['runner_save','runner_next','runner_finish'].includes(action)){
   if(current){if(b.questionId!==current.question_id)return fail('Only the active question can be changed.',409);saving=current;if(response!==undefined){if(!response||typeof response!=='object'||Array.isArray(response)||response.questionId!==current.question_id)return fail('Invalid response.');try{evaluateQuestion(questions[current.position],response);}catch(e){return fail(e instanceof Error?e.message:'Invalid response.');}answerJson=JSON.stringify(response);if(answerJson.length>10000)return fail('Response exceeds 10,000 characters.');}}
   else if(action!=='runner_finish')return fail('Open the next question before answering.',409);
   if(action==='runner_next'&&current)finals.set(current.question_id,b.skip===true?'skipped':'submitted');
   if(action==='runner_finish')for(const state of states)if(['active','not_opened'].includes(state.status))finals.set(state.question_id,state.status==='active'?'submitted':'skipped');
  }else if(action!=='runner_state')return fail('Unsupported runner action.');
 }
 if(!opening&&!saving&&!finals.size)return Response.json(await statePayload(),{headers:{'cache-control':'private, no-store'}});
 const token=crypto.randomUUID(),stmts=[db.prepare("UPDATE lms_assessment_attempts SET state_version=state_version+1,submission_key=?1,updated_at=?2 WHERE id=?3 AND organization_id=?4 AND student_id=?5 AND state_version=?6 AND status='in_progress'").bind(token,now,at.id,a.organizationId,a.linkedStudentId,at.state_version)];
 const guard="EXISTS(SELECT 1 FROM lms_assessment_attempts WHERE id=?1 AND organization_id=?2 AND submission_key=?9 AND status='in_progress')";
 if(opening){const deadline=minDeadline(at.deadline_at,['question','combined'].includes(timing.mode)?now+Number(timing.allowances[opening.position])*1000:null,timing.mode==='section'?sectionDeadline:null);
  if(timing.mode==='section')stmts.push(db.prepare('UPDATE lms_attempt_questions SET section_deadline_at=?3 WHERE attempt_id=?1 AND organization_id=?2 AND section_no=?4 AND section_deadline_at IS NULL AND EXISTS(SELECT 1 FROM lms_assessment_attempts WHERE id=?1 AND submission_key=?5)').bind(at.id,a.organizationId,sectionDeadline,opening.section_no,token));
  stmts.push(db.prepare(`UPDATE lms_attempt_questions SET status='active',started_at=?3,deadline_at=?4 WHERE attempt_id=?1 AND organization_id=?2 AND question_id=?5 AND status='not_opened' AND EXISTS(SELECT 1 FROM lms_assessment_attempts WHERE id=?1 AND submission_key=?6)`).bind(at.id,a.organizationId,now,deadline,opening.question_id,token));
 }
 if(saving&&answerJson!==null&&!finals.has(saving.question_id))stmts.push(db.prepare(`UPDATE lms_attempt_questions SET answer_json=?3,answer_version=answer_version+1,saved_at=?4 WHERE attempt_id=?1 AND organization_id=?2 AND question_id=?5 AND status='active' AND EXISTS(SELECT 1 FROM lms_assessment_attempts WHERE id=?1 AND submission_key=?6)`).bind(at.id,a.organizationId,answerJson,now,saving.question_id,token));
 const scored:Row[]=[];
 for(const [qid,status] of finals){const state=states.find(s=>s.question_id===qid)!,q=questions[state.position];const acknowledged=!globalExpired&&!expired.length&&saving?.question_id===qid&&answerJson!==null?answerJson:state.answer_json;
  const input=status==='skipped'?{}:acknowledged?JSON.parse(acknowledged):{};const evaluation=evaluateQuestion(q,input);scored.push({questionId:qid,...evaluation});
  const answer=typeof input.answer==='string'?input.answer:input.answer===null||input.answer===undefined?null:JSON.stringify(input.answer),selected=Array.isArray(input.selectedOptionIds)?input.selectedOptionIds:[];
  stmts.push(db.prepare(`UPDATE lms_attempt_questions SET status=?3,finalized_at=?4,elapsed_ms=?5,answer_json=?6,answer_version=answer_version+?7,saved_at=?8 WHERE attempt_id=?1 AND organization_id=?2 AND question_id=?10 AND ${guard}`).bind(at.id,a.organizationId,status,now,state.started_at?Math.max(0,Math.min(now,state.deadline_at??now)-state.started_at):0,acknowledged,saving?.question_id===qid&&answerJson!==null?1:0,saving?.question_id===qid&&answerJson!==null?now:state.saved_at,token,qid));
  stmts.push(db.prepare(`INSERT INTO lms_assessment_responses(id,organization_id,attempt_id,question_id,answer_text,selected_option_ids_json,is_correct,auto_score) SELECT ?3,?2,?1,?4,?5,?6,?7,?8 WHERE ${guard}`).bind(at.id,a.organizationId,crypto.randomUUID(),qid,answer,JSON.stringify(selected),evaluation.isCorrect,evaluation.score,token));
 }
 const done=states.every(s=>finals.has(s.question_id)||['submitted','timed_out','skipped'].includes(s.status));
 if(done){const previous=(await db.prepare('SELECT auto_score FROM lms_assessment_responses WHERE attempt_id=?1 AND organization_id=?2').bind(at.id,a.organizationId).all<Row>()).results,score=previous.reduce((n,r)=>n+Number(r.auto_score),0)+scored.reduce((n,r)=>n+Number(r.score),0),max=questions.reduce((n,q)=>n+Number(q.awarded_points),0),pending=questions.some(q=>q.question_type==='essay');
  stmts.push(db.prepare("UPDATE lms_assessment_attempts SET status=?3,submitted_at=?4,auto_score=?5,total_score=?5,percentage=?6 WHERE id=?1 AND organization_id=?2 AND submission_key=?7 AND status='in_progress'").bind(at.id,a.organizationId,pending?'submitted':'graded',now,score,max?score/max*100:0,token));
 }
 const result=await db.batch(stmts);if(!result[0].meta.changes){if(action==='runner_state')return Response.json(await statePayload());return fail('Attempt changed in another tab. Reload the saved state.',409);}
 if(finals.size||done)await audit('learning.assessment.runner.progress',at.id,{finalized:finals.size,complete:done,expired:expired.length,positions:states.filter(s=>finals.has(s.question_id)).map(s=>s.position)});
 return Response.json({...await statePayload(),discardedLateAnswer:mutating&&expired.length>0},{headers:{'cache-control':'private, no-store'}});
}
