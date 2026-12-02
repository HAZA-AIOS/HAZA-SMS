import type {D1Database} from '@cloudflare/workers-types';
import {assessmentEvidence} from './mastery-evidence';
import {evaluateMastery,validateMasteryPolicy,type MasteryEvidence,type MasteryPolicy} from './mastery-progression';
import {canTeach} from './assessment-safety';
import {loadPublishedPlan} from './assessment-builder';
import type {AuthzContext} from './authorization';

type Row=Record<string,any>;
type DB=D1Database;
const first=(db:DB,sql:string,...args:any[])=>db.prepare(sql).bind(...args).first<Row>();
const rows=async(db:DB,sql:string,...args:any[])=>(await db.prepare(sql).bind(...args).all<Row>()).results;
const fail=(error:string,status=400)=>Response.json({error},{status});

/** Creates a fixed, versioned pathway only from five compatible, unused published assessments. */
export async function createPathway(db:DB,a:AuthzContext,input:Row){
 const policy=input.policy as MasteryPolicy,ids=input.assessmentIds;
 if(!policy||typeof policy!=='object'||validateMasteryPolicy(policy))return fail('Provide five valid level settings and required topics.');
 if(!Array.isArray(ids)||ids.length!==5||ids.some(id=>typeof id!=='string'||!id||id.length>80)||new Set(ids).size!==5)return fail('Select five different assessments.');
 const assessments:Row[]=[];
 for(let i=0;i<5;i++){
  const x=await first(db,'SELECT * FROM lms_assessments WHERE organization_id=?1 AND id=?2',a.organizationId,ids[i]);
  if(!x||!await canTeach(db,a,x))return fail('An assessment is not available in your teaching scope.',404);
  if(x.status!=='published'||x.assessment_type!=='level_challenge'||!x.runner_enabled||!x.show_result||!x.published_version||x.assignment_mode!=='class'||x.section_id||x.selection_mode!=='manual')return fail('Each level needs a published level challenge with visible results, class assignment and manual question selection.');
  if(assessments.length&&['campus_id','academic_year_id','class_id','subject_id'].some(k=>x[k]!==assessments[0][k]))return fail('All five assessments must have the same campus, year, class and subject.');
  if(await first(db,'SELECT id FROM lms_assessment_attempts WHERE organization_id=?1 AND assessment_id=?2 LIMIT 1',a.organizationId,x.id))return fail('A pathway must use assessments without existing attempts.');
  const plan=await loadPublishedPlan(db,a.organizationId,x);
  if(!plan||!Array.isArray(plan.questions)||!plan.questions.length)return fail('A published assessment snapshot is unavailable.');
  const topics=plan.questions.map((q:Row)=>{try{return String(JSON.parse(q.metadata_json||'{}').topic||'').trim().toLocaleLowerCase();}catch{return '';}});
  if(topics.some((t:string)=>!t))return fail(`Every question in level ${i+1} needs a topic.`);
  for(const topic of policy.levels[i].requiredTopics)if(topics.filter((t:string)=>t===topic.trim().toLocaleLowerCase()).length<policy.levels[i].minimumQuestionsPerTopic)return fail(`Level ${i+1} does not have enough questions for ${topic}.`);
  for(const objectiveId of policy.levels[i].requiredObjectiveIds||[]){
   const objective=await first(db,'SELECT o.id FROM learning_objectives o JOIN classes c ON c.organization_id=o.organization_id AND c.id=?3 WHERE o.organization_id=?1 AND o.id=?2 AND o.subject_id=?4 AND o.grade_level_id=c.grade_level_id',a.organizationId,objectiveId,x.class_id,x.subject_id);
   if(!objective)return fail('A required objective is outside this subject or grade.');
   const matching=plan.questions.filter((q:Row)=>{try{return JSON.parse(q.metadata_json||'{}').objectiveId===objectiveId;}catch{return false;}});
   if(matching.length<policy.levels[i].minimumQuestionsPerTopic)return fail(`Level ${i+1} does not have enough questions for a required objective.`);
  }
  assessments.push(x);
 }
 const x=assessments[0],id=crypto.randomUUID(),now=Date.now();
 const previous=await first(db,'SELECT * FROM lms_mastery_pathways WHERE organization_id=?1 AND campus_id=?2 AND academic_year_id=?3 AND class_id=?4 AND subject_id=?5 AND retired_at IS NULL',a.organizationId,x.campus_id,x.academic_year_id,x.class_id,x.subject_id);
 const replace=typeof input.replacesPathwayId==='string'?input.replacesPathwayId:'';
 if(previous&&replace!==previous.id)return fail('Select the existing pathway to replace it, or choose another class and subject.',409);
 if(!previous&&replace)return fail('The selected pathway is not active for this class and subject.',409);
 if(previous){try{policy.version=Number(JSON.parse(previous.policy_json).version)+1;}catch{return fail('Existing pathway version is invalid.',409);}}
 else policy.version=1;
 const guard=assessments.map((_,i)=>`EXISTS(SELECT 1 FROM lms_assessments WHERE organization_id=?1 AND id=?${8+i*3} AND revision_no=?${9+i*3} AND published_version=?${10+i*3} AND status='published' AND show_result=1) AND NOT EXISTS(SELECT 1 FROM lms_assessment_attempts WHERE organization_id=?1 AND assessment_id=?${8+i*3})`).join(' AND ');
 const args=[a.organizationId,id,x.campus_id,x.academic_year_id,x.class_id,x.subject_id,JSON.stringify(policy),...assessments.flatMap(v=>[v.id,v.revision_no,v.published_version]),a.userId,now,previous?.id||null];
 const noActive="NOT EXISTS(SELECT 1 FROM lms_mastery_pathway_assessments m JOIN lms_assessment_attempts at ON at.organization_id=m.organization_id AND at.assessment_id=m.assessment_id WHERE m.organization_id=?1 AND m.pathway_id=?25 AND at.status IN ('in_progress','suspended','submitting'))";
 const statements=[];
 if(previous)statements.push(db.prepare(`UPDATE lms_mastery_pathways SET retired_at=?24,state_version=state_version+1 WHERE organization_id=?1 AND id=?25 AND retired_at IS NULL AND ${noActive} AND ${guard}`).bind(...args));
 statements.push(db.prepare(`INSERT INTO lms_mastery_pathways(organization_id,id,campus_id,academic_year_id,class_id,subject_id,policy_json,created_by,created_at) SELECT ?1,?2,?3,?4,?5,?6,?7,?23,?24 WHERE ${guard} AND (?25 IS NULL OR EXISTS(SELECT 1 FROM lms_mastery_pathways WHERE organization_id=?1 AND id=?25 AND retired_at=?24))`).bind(...args));
 for(let i=0;i<5;i++)statements.push(db.prepare('INSERT INTO lms_mastery_pathway_assessments(organization_id,pathway_id,assessment_id,level,published_version) SELECT ?1,?2,?3,?4,?5 WHERE EXISTS(SELECT 1 FROM lms_mastery_pathways WHERE organization_id=?1 AND id=?2)').bind(a.organizationId,id,assessments[i].id,i+1,assessments[i].published_version));
 statements.push(db.prepare("INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json,created_at) SELECT ?1,?2,?3,?4,'learning.mastery.pathway.create','lms_mastery_pathway',?5,'success',?6,?7 WHERE EXISTS(SELECT 1 FROM lms_mastery_pathways WHERE organization_id=?2 AND id=?5)").bind(crypto.randomUUID(),a.organizationId,x.campus_id,a.userId,id,JSON.stringify({version:policy.version,assessmentIds:ids}),now));
 try{const result=await db.batch(statements);if(!result[previous?1:0]?.meta.changes)return fail('An assessment changed, or the previous pathway has an active attempt. Reload and try again.',409);}catch{return fail('Pathway conflicts with another change or existing pathway.',409);}
 return Response.json({ok:true,id});
}

/** Rebuild from the current versions of finalized attempts; no stale calculated record is trusted. */
export async function pathwayProgress(db:DB,organizationId:string,pathwayId:string,studentId:string,now:number){
 const pathway=await first(db,'SELECT * FROM lms_mastery_pathways WHERE organization_id=?1 AND id=?2',organizationId,pathwayId);
 if(!pathway)throw new Error('Pathway not found.');
 let policy:MasteryPolicy;try{policy=JSON.parse(pathway.policy_json);}catch{throw new Error('Invalid saved mastery policy.');}
 const error=validateMasteryPolicy(policy);if(error)throw new Error(error);
 const mappings=await rows(db,'SELECT * FROM lms_mastery_pathway_assessments WHERE organization_id=?1 AND pathway_id=?2 ORDER BY level',organizationId,pathwayId);
 if(mappings.length!==5||mappings.some((m,i)=>m.level!==i+1))throw new Error('Pathway is incomplete.');
 const attempts=await rows(db,`SELECT at.*,m.level,x.show_result,x.published_version current_published_version,m.published_version mapped_published_version,
   f.attempt_version finalized_version,v.attempt_id voided_attempt FROM lms_mastery_pathway_assessments m
   JOIN lms_assessments x ON x.organization_id=m.organization_id AND x.id=m.assessment_id
   JOIN lms_assessment_attempts at ON at.organization_id=m.organization_id AND at.assessment_id=m.assessment_id
   LEFT JOIN lms_mastery_finalizations f ON f.organization_id=at.organization_id AND f.attempt_id=at.id AND f.attempt_version=at.state_version
   LEFT JOIN lms_mastery_voids v ON v.organization_id=at.organization_id AND v.attempt_id=at.id
   WHERE m.organization_id=?1 AND m.pathway_id=?2 AND at.student_id=?3 ORDER BY at.started_at`,organizationId,pathwayId,studentId);
 const evidence:MasteryEvidence[]=[];
 for(const at of attempts){
  if(at.voided_attempt||at.current_published_version!==at.mapped_published_version)continue;
  const responses=await rows(db,'SELECT * FROM lms_assessment_responses WHERE organization_id=?1 AND attempt_id=?2',organizationId,at.id);
  const finalized=at.finalized_version===null?null:{attempt_id:at.id,attempt_version:at.finalized_version};
  const item=assessmentEvidence(at,{show_result:at.show_result},finalized,responses,at.level);if(item)evidence.push(item);
 }
 const progress=evaluateMastery(policy,evidence,now);
 // Cooldowns count submitted or expired attempts even if they are not finalized or released.
 for(const level of progress){
  const hours=policy.levels[level.level-1].cooldownHours;
  const last=attempts.filter(a=>a.level===level.level&&['submitted','graded','expired'].includes(a.status)).reduce((max,a)=>Math.max(max,Number(a.submitted_at)||0),0);
  const until=last&&hours?last+hours*3600000:null;
  level.nextAttemptAt=until&&until>now?until:null;
 }
 return {pathway,mappings,progress,evidenceRefs:evidence.map(e=>({attemptId:e.id,level:e.level,submittedAt:e.submittedAt}))};
}
