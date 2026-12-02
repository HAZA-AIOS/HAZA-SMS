/** Deterministic mastery evaluation. No awards or student records are mutated here. */
export type MasteryLevel = { level:number; label:string; requiredTopics:string[]; requiredObjectiveIds?:string[]; minimumTopicPercent:number; minimumQuestionsPerTopic:number; cooldownHours:number };
export type MasteryPolicy = { version:number; levels:MasteryLevel[] };
export type MasteryAnswer = { topic:string; objectiveId?:string; earned:number; maximum:number };
export type MasteryEvidence = { id:string; level:number; status:string; released:boolean; legacy:boolean; correctedTotalOnly:boolean; submittedAt:number; answers:MasteryAnswer[] };
export type LevelProgress = { level:number; label:string; unlocked:boolean; completed:boolean; reasons:string[]; topics:{topic:string; percent:number|null; questions:number; complete:boolean}[]; objectives:{objectiveId:string; percent:number|null; questions:number; complete:boolean}[]; nextAttemptAt:number|null };
export function validateMasteryPolicy(policy:MasteryPolicy):string|null {
 if(!Number.isInteger(policy.version)||policy.version<1||!Array.isArray(policy.levels)||policy.levels.length!==5)return 'A versioned pathway must contain exactly five levels.';
 for(let i=0;i<5;i++) { const l=policy.levels[i]; if(!l||l.level!==i+1||typeof l.label!=='string'||!l.label.trim()||!Array.isArray(l.requiredTopics)||!l.requiredTopics.length||l.requiredTopics.length>40||l.requiredTopics.some(t=>typeof t!=='string'||!t.trim()||t.length>160)||new Set(l.requiredTopics.map(t=>t.trim().toLocaleLowerCase())).size!==l.requiredTopics.length||!Number.isFinite(l.minimumTopicPercent)||l.minimumTopicPercent<0||l.minimumTopicPercent>100||!Number.isInteger(l.minimumQuestionsPerTopic)||l.minimumQuestionsPerTopic<1||l.minimumQuestionsPerTopic>100||!Number.isInteger(l.cooldownHours)||l.cooldownHours<0||l.cooldownHours>720)return `Invalid settings for level ${i+1}.`; }
 for(const l of policy.levels)if(l.requiredObjectiveIds!==undefined&&(!Array.isArray(l.requiredObjectiveIds)||l.requiredObjectiveIds.length>40||l.requiredObjectiveIds.some(id=>typeof id!=='string'||!id.trim()||id.length>80)||new Set(l.requiredObjectiveIds).size!==l.requiredObjectiveIds.length))return `Invalid objectives for level ${l.level}.`;
 return null;
}
export function evaluateMastery(policy:MasteryPolicy,evidence:MasteryEvidence[],now:number):LevelProgress[] {
 const error=validateMasteryPolicy(policy);if(error)throw new Error(error);
 let priorComplete=true;
 return policy.levels.map(l=>{
  const eligible=evidence.filter(e=>e.level===l.level&&e.status==='finalized'&&e.released&&!e.legacy&&!e.correctedTotalOnly&&Number.isFinite(e.submittedAt));
  const topics=l.requiredTopics.map(topic=>{
   // A topic passes within one attempt; attempts are not combined to inflate coverage.
   const candidates=eligible.map(e=>{const answers=e.answers.filter(a=>a.topic.trim().toLocaleLowerCase()===topic.trim().toLocaleLowerCase()&&Number.isFinite(a.earned)&&Number.isFinite(a.maximum)&&a.maximum>0&&a.earned>=0&&a.earned<=a.maximum); const total=answers.reduce((n,a)=>n+a.maximum,0);return {questions:answers.length,percent:total?answers.reduce((n,a)=>n+a.earned,0)/total*100:null};});
   const qualified=candidates.filter(c=>c.questions>=l.minimumQuestionsPerTopic&&c.percent!==null).sort((a,b)=>Number(b.percent)-Number(a.percent));const best=qualified[0];
   return {topic,percent:best?.percent??null,questions:best?.questions??Math.max(0,...candidates.map(c=>c.questions)),complete:!!best&&Number(best.percent)>=l.minimumTopicPercent};
  });
  const objectives=(l.requiredObjectiveIds||[]).map(objectiveId=>{const candidates=eligible.map(e=>{const answers=e.answers.filter(a=>a.objectiveId===objectiveId&&Number.isFinite(a.earned)&&Number.isFinite(a.maximum)&&a.maximum>0&&a.earned>=0&&a.earned<=a.maximum);const total=answers.reduce((n,a)=>n+a.maximum,0);return {questions:answers.length,percent:total?answers.reduce((n,a)=>n+a.earned,0)/total*100:null};});const best=candidates.filter(c=>c.questions>=l.minimumQuestionsPerTopic&&c.percent!==null).sort((a,b)=>Number(b.percent)-Number(a.percent))[0];return {objectiveId,percent:best?.percent??null,questions:best?.questions??Math.max(0,...candidates.map(c=>c.questions)),complete:!!best&&Number(best.percent)>=l.minimumTopicPercent};});
  const unlocked=priorComplete,complete=unlocked&&topics.every(t=>t.complete)&&objectives.every(o=>o.complete),reasons:string[]=[];if(!unlocked)reasons.push('Complete the previous level first.');for(const t of topics)if(!t.complete)reasons.push(t.percent===null?`More graded evidence is needed for ${t.topic}.`:`${t.topic} has not reached ${l.minimumTopicPercent}%.`);if(objectives.some(o=>!o.complete))reasons.push('One or more required learning objectives need more evidence or a higher score.');
  const latest=eligible.reduce((n,e)=>Math.max(n,e.submittedAt),0),until=latest&&l.cooldownHours?latest+l.cooldownHours*3600000:null;const nextAttemptAt=until&&until>now?until:null;
  priorComplete=complete;return {level:l.level,label:l.label,unlocked,completed:complete,reasons,topics,objectives,nextAttemptAt};
 });
}
