import { env } from "cloudflare:workers";
import { buildReadiness, DAY_MS } from "./resilience-drills";

export async function evaluateResilienceReadiness(organizationId:string){
  const policy=await env.DB.prepare("SELECT id,enabled,frequency_days,reminder_days,last_evaluated_at FROM resilience_drill_policies WHERE organization_id=?1 AND enabled=1").bind(organizationId).first<{id:string;enabled:number;frequency_days:number;reminder_days:number;last_evaluated_at:number|null}>();
  if(!policy)return{ran:false,alerts:0};
  const now=Date.now();
  if(policy.last_evaluated_at&&now-policy.last_evaluated_at<6*60*60*1000)return{ran:false,alerts:0};
  const claim=await env.DB.prepare("UPDATE resilience_drill_policies SET last_evaluated_at=?1,updated_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3 AND (last_evaluated_at IS NULL OR last_evaluated_at<=?4)").bind(now,policy.id,organizationId,now-6*60*60*1000).run();
  if(!(claim.meta.changes??0))return{ran:false,alerts:0};
  const completed=await env.DB.prepare("SELECT drill_type,completed_at,result FROM resilience_drills WHERE organization_id=?1 AND status='completed' AND completed_at IS NOT NULL ORDER BY completed_at DESC").bind(organizationId).all<{drill_type:string;completed_at:number;result:string}>(),readiness=buildReadiness(completed.results,policy.frequency_days,now);
  const due=readiness.statuses.filter(item=>item.status==="missing"||item.status==="overdue"||item.dueAt-now<=policy.reminder_days*DAY_MS);
  if(!due.length)return{ran:true,alerts:0};
  const dayStart=Math.floor(now/DAY_MS)*DAY_MS,eventCode="resilience.drill.due";
  const existing=await env.DB.prepare("SELECT count(*) value FROM user_notifications WHERE organization_id=?1 AND event_code=?2 AND entity_type='resilience_drill_policy' AND created_at>=?3").bind(organizationId,eventCode,dayStart).first<{value:number}>();
  if(existing?.value)return{ran:true,alerts:0};
  const recipients=await env.DB.prepare("SELECT DISTINCT om.user_id FROM organization_memberships om JOIN membership_roles mr ON mr.membership_id=om.id JOIN role_permissions rp ON rp.role_id=mr.role_id JOIN permissions p ON p.id=rp.permission_id WHERE om.organization_id=?1 AND om.status='active' AND p.code='monitoring.view' LIMIT 100").bind(organizationId).all<{user_id:string}>();
  const labels=due.map(item=>item.label).join(", "),body=`Recovery readiness needs attention: ${labels}. Open Monitoring to schedule or complete the guided drills.`;
  if(recipients.results.length)await env.DB.batch(recipients.results.map(recipient=>env.DB.prepare("INSERT INTO user_notifications (id,organization_id,user_id,event_code,title,body,entity_type,entity_id) VALUES (?1,?2,?3,?4,'Recovery drill reminder',?5,'resilience_drill_policy',?6)").bind(crypto.randomUUID(),organizationId,recipient.user_id,eventCode,body,policy.id)));
  return{ran:true,alerts:recipients.results.length};
}
