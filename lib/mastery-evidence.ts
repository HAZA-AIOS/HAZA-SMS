import type {MasteryEvidence,MasteryAnswer} from './mastery-progression';

type Row = Record<string, unknown>;
/** Converts one saved attempt into candidate evidence, failing closed on ambiguous or unmarked records. */
export function releasedQuestionEvidence(attempt:Row, assessment:Row, responses:Row[], level=1):Omit<MasteryEvidence,'status'> | null {
 if(attempt.status!=='graded'||Number(assessment.show_result)!==1||!Number.isInteger(level)||level<1||level>5)return null;
 let snapshot:Row;try{snapshot=JSON.parse(String(attempt.snapshot_json||''));}catch{return null;}
 if(snapshot.legacy||!Array.isArray(snapshot.questions)||!snapshot.questions.length)return null;
 const answers:MasteryAnswer[]=[];let sum=0;
 for(const entry of snapshot.questions){if(!entry||typeof entry!=='object')return null;const q=entry as Row;let metadata:Row;try{metadata=JSON.parse(String(q.metadata_json||'{}'));}catch{return null;}
  const topic=String(metadata.topic||'').trim(),matches=responses.filter(r=>r.question_id===q.id);if(!topic||matches.length!==1)return null;
  const r=matches[0],max=Number(q.awarded_points),raw=q.question_type==='essay'?r.manual_score:r.auto_score;if(raw===null||raw===undefined)return null;const score=Number(raw);
  if(!Number.isFinite(max)||max<=0||!Number.isFinite(score)||score<0||score>max)return null;
  const objectiveId=typeof metadata.objectiveId==='string'?metadata.objectiveId.trim():'';answers.push({topic,...(objectiveId?{objectiveId}:{}),earned:score,maximum:max});sum+=score;
 }
 if(attempt.total_score===null||attempt.total_score===undefined)return null;const total=Number(attempt.total_score);if(!Number.isFinite(total)||Math.abs(total-sum)>0.000001)return null;
 const submittedAt=Number(attempt.submitted_at);if(!Number.isFinite(submittedAt)||submittedAt<=0)return null;
 return {id:String(attempt.id),level,released:true,legacy:false,correctedTotalOnly:false,submittedAt,answers};
}

export function assessmentEvidence(attempt:Row, assessment:Row, finalization:Row | null, responses:Row[], level:number):MasteryEvidence | null {
 if(!finalization||finalization.attempt_id!==attempt.id||!Number.isInteger(finalization.attempt_version)||!Number.isInteger(attempt.state_version)||finalization.attempt_version!==attempt.state_version)return null;
 const item=releasedQuestionEvidence(attempt,assessment,responses,level);return item?{...item,status:'finalized'}:null;
}
