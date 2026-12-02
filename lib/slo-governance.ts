import { env } from "cloudflare:workers";
import { buildReadiness } from "./resilience-drills";
import { calculateSloEvaluation } from "./service-level-objectives";
import { safeMetadata } from "./security";

type Objective={id:string;objective_key:string;indicator_type:string;target_percent:number;window_days:number;threshold_value:number|null;name:string};

async function countIndicator(organizationId:string,objective:Objective,now:number){
  const since=now-objective.window_days*86_400_000;
  if(objective.indicator_type==="application_availability")return env.DB.prepare("SELECT count(*) total,sum(CASE WHEN status='ready' THEN 1 ELSE 0 END) good FROM operational_check_runs WHERE organization_id=?1 AND created_at>=?2").bind(organizationId,since).first<{total:number;good:number}>();
  if(objective.indicator_type==="database_availability")return env.DB.prepare("SELECT count(*) total,sum(CASE WHEN database_status='ready' THEN 1 ELSE 0 END) good FROM operational_check_runs WHERE organization_id=?1 AND created_at>=?2").bind(organizationId,since).first<{total:number;good:number}>();
  if(objective.indicator_type==="storage_availability")return env.DB.prepare("SELECT count(*) total,sum(CASE WHEN storage_status='ready' THEN 1 ELSE 0 END) good FROM operational_check_runs WHERE organization_id=?1 AND created_at>=?2").bind(organizationId,since).first<{total:number;good:number}>();
  if(objective.indicator_type==="api_success")return env.DB.prepare("SELECT count(*) total,sum(CASE WHEN status_code BETWEEN 200 AND 399 THEN 1 ELSE 0 END) good FROM api_performance_samples WHERE organization_id=?1 AND created_at>=?2").bind(organizationId,since).first<{total:number;good:number}>();
  if(objective.indicator_type==="api_latency")return env.DB.prepare("SELECT count(*) total,sum(CASE WHEN duration_ms<=?3 THEN 1 ELSE 0 END) good FROM api_performance_samples WHERE organization_id=?1 AND created_at>=?2").bind(organizationId,since,objective.threshold_value??1000).first<{total:number;good:number}>();
  if(objective.indicator_type==="backup_recovery"){
    const row=await env.DB.prepare("SELECT completed_at,integrity_status FROM backup_runs WHERE organization_id=?1 AND status='completed' ORDER BY completed_at DESC LIMIT 1").bind(organizationId).first<{completed_at:number|null;integrity_status:string}>();
    return{total:1,good:row?.completed_at&&row.integrity_status==="verified"&&now-row.completed_at<=24*3_600_000?1:0};
  }
  if(objective.indicator_type==="recovery_readiness"){
    const policy=await env.DB.prepare("SELECT frequency_days FROM resilience_drill_policies WHERE organization_id=?1").bind(organizationId).first<{frequency_days:number}>(),completed=await env.DB.prepare("SELECT drill_type,completed_at,result FROM resilience_drills WHERE organization_id=?1 AND status='completed' AND completed_at IS NOT NULL").bind(organizationId).all<{drill_type:string;completed_at:number;result:string}>(),score=buildReadiness(completed.results,policy?.frequency_days??90,now).score;
    return{total:100,good:score};
  }
  return{total:0,good:0};
}

async function alertStatements(organizationId:string,objective:Objective,status:string,observed:number|null,id:string,now:number){
  if(status!=="breached")return[];
  const dayStart=Math.floor(now/86_400_000)*86_400_000,eventCode=`slo.breach.${objective.objective_key}`,existing=await env.DB.prepare("SELECT count(*) value FROM user_notifications WHERE organization_id=?1 AND event_code=?2 AND created_at>=?3").bind(organizationId,eventCode,dayStart).first<{value:number}>();
  if(existing?.value)return[];
  const recipients=await env.DB.prepare("SELECT DISTINCT om.user_id FROM organization_memberships om JOIN membership_roles mr ON mr.membership_id=om.id JOIN role_permissions rp ON rp.role_id=mr.role_id JOIN permissions p ON p.id=rp.permission_id WHERE om.organization_id=?1 AND om.status='active' AND p.code='monitoring.view' LIMIT 100").bind(organizationId).all<{user_id:string}>(),body=`${objective.name} measured ${observed??"no data"}% against a ${objective.target_percent}% target.`;
  return recipients.results.map(recipient=>env.DB.prepare("INSERT INTO user_notifications (id,organization_id,user_id,event_code,title,body,entity_type,entity_id) VALUES (?1,?2,?3,?4,'Service objective breached',?5,'service_level_objective',?6)").bind(crypto.randomUUID(),organizationId,recipient.user_id,eventCode,body,objective.id));
}

export async function evaluateServiceLevelObjectives(organizationId:string,{force=false,actorUserId=null}:{force?:boolean;actorUserId?:string|null}={}){
  const settings=await env.DB.prepare("SELECT id,last_evaluated_at,next_review_at FROM slo_governance_settings WHERE organization_id=?1 AND enabled=1").bind(organizationId).first<{id:string;last_evaluated_at:number|null;next_review_at:number}>();if(!settings)return{ran:false,evaluations:[]};
  const now=Date.now();if(!force&&settings.last_evaluated_at&&now-settings.last_evaluated_at<6*3_600_000)return{ran:false,evaluations:[]};
  const claim=await env.DB.prepare("UPDATE slo_governance_settings SET last_evaluated_at=?1,updated_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3 AND (?4=1 OR last_evaluated_at IS NULL OR last_evaluated_at<=?5)").bind(now,settings.id,organizationId,force?1:0,now-6*3_600_000).run();if(!(claim.meta.changes??0))return{ran:false,evaluations:[]};
  const objectives=await env.DB.prepare("SELECT id,objective_key,indicator_type,target_percent,window_days,threshold_value,name FROM service_level_objectives WHERE organization_id=?1 AND enabled=1 ORDER BY name").bind(organizationId).all<Objective>(),evaluations=[];
  for(const objective of objectives.results){const counts=await countIndicator(organizationId,objective,now),value=calculateSloEvaluation(Number(counts?.total??0),Number(counts?.good??0),objective.target_percent),id=crypto.randomUUID(),alerts=await alertStatements(organizationId,objective,value.status,value.observedPercent,id,now);await env.DB.batch([env.DB.prepare("INSERT INTO slo_evaluations (id,organization_id,slo_id,period_start,period_end,observed_percent,sample_count,good_count,target_met,error_budget_remaining_percent,status,details_json,evaluated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?5)").bind(id,organizationId,objective.id,now-objective.window_days*86_400_000,now,value.observedPercent,value.sampleCount,value.goodCount,value.targetMet?1:0,value.errorBudgetRemainingPercent,value.status,safeMetadata({indicator:objective.indicator_type,threshold:objective.threshold_value})),...alerts]);evaluations.push({objectiveKey:objective.objective_key,...value});}
  if(settings.next_review_at<=now){const dayStart=Math.floor(now/86_400_000)*86_400_000,eventCode="continuity.review.overdue",existing=await env.DB.prepare("SELECT count(*) value FROM user_notifications WHERE organization_id=?1 AND event_code=?2 AND created_at>=?3").bind(organizationId,eventCode,dayStart).first<{value:number}>();if(!existing?.value){const recipients=await env.DB.prepare("SELECT DISTINCT om.user_id FROM organization_memberships om JOIN membership_roles mr ON mr.membership_id=om.id JOIN role_permissions rp ON rp.role_id=mr.role_id JOIN permissions p ON p.id=rp.permission_id WHERE om.organization_id=?1 AND om.status='active' AND p.code='monitoring.view' LIMIT 100").bind(organizationId).all<{user_id:string}>();if(recipients.results.length)await env.DB.batch(recipients.results.map(recipient=>env.DB.prepare("INSERT INTO user_notifications (id,organization_id,user_id,event_code,title,body,entity_type,entity_id) VALUES (?1,?2,?3,?4,'Continuity review overdue','The formal continuity governance review is overdue. Open Monitoring to record management decisions and corrective actions.','slo_governance',?5)").bind(crypto.randomUUID(),organizationId,recipient.user_id,eventCode,settings.id)));}}
  if(actorUserId)await env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,'slo.evaluate','slo_governance',?2,'success',?4)").bind(crypto.randomUUID(),organizationId,actorUserId,safeMetadata({objectiveCount:evaluations.length})).run();
  return{ran:true,evaluations};
}
