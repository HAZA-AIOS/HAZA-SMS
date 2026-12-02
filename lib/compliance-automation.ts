import { env } from "cloudflare:workers";
import { evidenceCompleteness,evidenceStatus } from "./compliance-risk";
import { safeMetadata } from "./security";

type Control={id:string;control_key:string;source_type:string;name:string};
const SOURCES:Record<string,string>={
  access:"SELECT count(*) total,max(updated_at) latest FROM organization_memberships WHERE organization_id=?1",
  audit:"SELECT count(*) total,max(created_at) latest FROM audit_logs WHERE organization_id=?1",
  backup:"SELECT count(*) total,max(completed_at) latest FROM backup_runs WHERE organization_id=?1 AND status='completed' AND integrity_status='verified'",
  slo:"SELECT count(*) total,max(evaluated_at) latest FROM slo_evaluations WHERE organization_id=?1",
  drills:"SELECT count(*) total,max(completed_at) latest FROM resilience_drills WHERE organization_id=?1 AND status='completed'",
  incidents:"SELECT count(*) total,max(updated_at) latest FROM monitoring_incidents WHERE organization_id=?1",
  security:"SELECT count(*) total,max(created_at) latest FROM audit_logs WHERE organization_id=?1 AND (action LIKE 'security.%' OR action LIKE 'backup.%')",
  reviews:"SELECT count(*) total,max(approved_at) latest FROM continuity_governance_reviews WHERE organization_id=?1",
};

async function notify(organizationId:string,eventCode:string,title:string,body:string,entityType:string,entityId:string,now:number){
  const dayStart=Math.floor(now/86_400_000)*86_400_000,existing=await env.DB.prepare("SELECT count(*) value FROM user_notifications WHERE organization_id=?1 AND event_code=?2 AND entity_id=?3 AND created_at>=?4").bind(organizationId,eventCode,entityId,dayStart).first<{value:number}>();
  if(existing?.value)return 0;
  const recipients=await env.DB.prepare("SELECT DISTINCT om.user_id FROM organization_memberships om JOIN membership_roles mr ON mr.membership_id=om.id JOIN role_permissions rp ON rp.role_id=mr.role_id JOIN permissions p ON p.id=rp.permission_id WHERE om.organization_id=?1 AND om.status='active' AND p.code='monitoring.view' LIMIT 100").bind(organizationId).all<{user_id:string}>();
  if(recipients.results.length)await env.DB.batch(recipients.results.map(item=>env.DB.prepare("INSERT INTO user_notifications (id,organization_id,user_id,event_code,title,body,entity_type,entity_id) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)").bind(crypto.randomUUID(),organizationId,item.user_id,eventCode,title,body,entityType,entityId)));
  return recipients.results.length;
}

export async function collectComplianceEvidence(organizationId:string,{force=false,actorUserId=null,triggerType="scheduled"}:{force?:boolean;actorUserId?:string|null;triggerType?:string}={}){
  const settings=await env.DB.prepare("SELECT id,collection_interval_hours,evidence_freshness_days,last_collected_at FROM compliance_settings WHERE organization_id=?1 AND enabled=1").bind(organizationId).first<{id:string;collection_interval_hours:number;evidence_freshness_days:number;last_collected_at:number|null}>();
  if(!settings)return{ran:false,runId:null,completeness:0,alerts:0};
  const now=Date.now(),interval=settings.collection_interval_hours*3_600_000;if(!force&&settings.last_collected_at&&now-settings.last_collected_at<interval)return{ran:false,runId:null,completeness:0,alerts:0};
  const claim=await env.DB.prepare("UPDATE compliance_settings SET last_collected_at=?1,updated_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3 AND (?4=1 OR last_collected_at IS NULL OR last_collected_at<=?5)").bind(now,settings.id,organizationId,force?1:0,now-interval).run();if(!(claim.meta.changes??0))return{ran:false,runId:null,completeness:0,alerts:0};
  const controls=await env.DB.prepare("SELECT id,control_key,source_type,name FROM compliance_controls WHERE organization_id=?1 AND enabled=1 ORDER BY name").bind(organizationId).all<Control>(),runId=crypto.randomUUID(),items:{control:Control;status:"complete"|"stale"|"missing";count:number;latest:number|null}[]=[];
  for(const control of controls.results){const query=SOURCES[control.source_type],row=query?await env.DB.prepare(query).bind(organizationId).first<{total:number;latest:number|null}>():null,count=Number(row?.total??0),latest=row?.latest?Number(row.latest):null,status=evidenceStatus(count,latest,settings.evidence_freshness_days,now);items.push({control,status,count,latest});}
  const statuses=items.map(item=>item.status),completeness=evidenceCompleteness(statuses),complete=statuses.filter(value=>value==="complete").length,stale=statuses.filter(value=>value==="stale").length,missing=statuses.filter(value=>value==="missing").length,statements=[env.DB.prepare("INSERT INTO compliance_collection_runs (id,organization_id,trigger_type,status,control_count,complete_count,stale_count,missing_count,completeness_percent,collected_by,completed_at) VALUES (?1,?2,?3,'completed',?4,?5,?6,?7,?8,?9,?10)").bind(runId,organizationId,triggerType,items.length,complete,stale,missing,completeness,actorUserId,now)];
  for(const item of items)statements.push(env.DB.prepare("INSERT INTO compliance_evidence_items (id,organization_id,run_id,control_id,status,record_count,source_summary,evidence_as_of,fresh_until,details_json) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)").bind(crypto.randomUUID(),organizationId,runId,item.control.id,item.status,item.count,`${item.count} tenant-scoped record${item.count===1?"":"s"} found`,item.latest,item.latest?item.latest+settings.evidence_freshness_days*86_400_000:null,safeMetadata({source:item.control.source_type,controlKey:item.control.control_key})));
  statements.push(env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,'compliance.evidence.collect','compliance_collection_run',?4,'success',?5)").bind(crypto.randomUUID(),organizationId,actorUserId,runId,safeMetadata({completeness,complete,stale,missing,triggerType})));await env.DB.batch(statements);
  let alerts=0;for(const item of items.filter(value=>value.status!=="complete"))alerts+=await notify(organizationId,`compliance.evidence.${item.status}`,"Compliance evidence needs attention",`${item.control.name} evidence is ${item.status}. Open Monitoring to review the evidence pack.`,"compliance_control",item.control.id,now);
  const threshold=await env.DB.prepare("SELECT high_risk_threshold FROM compliance_settings WHERE organization_id=?1").bind(organizationId).first<{high_risk_threshold:number}>(),risks=await env.DB.prepare("SELECT id,title,risk_score FROM executive_risks WHERE organization_id=?1 AND status!='closed' AND risk_score>=?2").bind(organizationId,threshold?.high_risk_threshold??15).all<{id:string;title:string;risk_score:number}>();
  for(const risk of risks.results)alerts+=await notify(organizationId,"executive.risk.high","High executive risk requires review",`${risk.title} is scored ${risk.risk_score}/25 and requires an owned treatment.`,"executive_risk",risk.id,now);
  return{ran:true,runId,completeness,alerts};
}
