import { env } from "cloudflare:workers";
import { authorize } from "../../../../lib/authorization";
import { buildReadiness, drillScore, DRILL_TEMPLATES, DRILL_TYPES, type DrillType } from "../../../../lib/resilience-drills";
import { enforceRateLimit, requireSameOrigin, safeMetadata } from "../../../../lib/security";

export const dynamic="force-dynamic";
const clean=(value:unknown,max=1000)=>String(value??"").trim().slice(0,max);
const csv=(value:unknown)=>`"${String(value??"").replaceAll('"','""')}"`;

type DrillRow={id:string;drill_type:string;status:string;title:string;scenario:string;scheduled_for:number;coordinator_user_id:string;coordinator_name:string;result:string|null;readiness_score:number|null;summary:string|null;lessons_learned:string|null;next_actions:string|null;started_at:number|null;completed_at:number|null;created_at:number};
type StepRow={id:string;organization_id:string;drill_id:string;step_key:string;title:string;instructions:string;position:number;is_critical:number;status:string;evidence_note:string|null;completed_at:number|null};

async function readPayload(organizationId:string,canManage:boolean){
  const [policy,drills,steps]=await Promise.all([
    env.DB.prepare("SELECT enabled,frequency_days,reminder_days,last_evaluated_at FROM resilience_drill_policies WHERE organization_id=?1").bind(organizationId).first<{enabled:number;frequency_days:number;reminder_days:number;last_evaluated_at:number|null}>(),
    env.DB.prepare("SELECT d.*,u.display_name coordinator_name FROM resilience_drills d JOIN users u ON u.id=d.coordinator_user_id WHERE d.organization_id=?1 ORDER BY CASE d.status WHEN 'in_progress' THEN 0 WHEN 'planned' THEN 1 ELSE 2 END,d.scheduled_for DESC LIMIT 100").bind(organizationId).all<DrillRow>(),
    env.DB.prepare("SELECT id,organization_id,drill_id,step_key,title,instructions,position,is_critical,status,evidence_note,completed_at FROM resilience_drill_steps WHERE organization_id=?1 ORDER BY drill_id,position LIMIT 1000").bind(organizationId).all<StepRow>(),
  ]);
  const resolvedPolicy=policy??{enabled:1,frequency_days:90,reminder_days:14,last_evaluated_at:null};
  const completed=drills.results.filter(item=>item.status==="completed"&&item.completed_at).map(item=>({drill_type:item.drill_type,completed_at:Number(item.completed_at),result:item.result??"failed"}));
  return{policy:resolvedPolicy,readiness:buildReadiness(completed,resolvedPolicy.frequency_days),templates:DRILL_TYPES.map(type=>({type,...DRILL_TEMPLATES[type],steps:DRILL_TEMPLATES[type].steps.length})),drills:drills.results.map(drill=>({...drill,steps:steps.results.filter(step=>step.drill_id===drill.id)})),canManage};
}

export async function GET(request:Request){
  const auth=await authorize("monitoring.view");
  if(!auth||!auth.organizationWide)return Response.json({error:"You do not have permission to view resilience drills."},{status:403});
  const payload=await readPayload(auth.organizationId,auth.permissions.has("monitoring.manage"));
  if(new URL(request.url).searchParams.get("format")==="csv"){
    const rows=[["HAZA-SMS Resilience Drill Register"],["Readiness score",payload.readiness.score],["Overdue or missing",payload.readiness.overdueCount],[],["Type","Title","Status","Scheduled","Completed","Result","Score","Coordinator","Summary"],...payload.drills.map(item=>[item.drill_type,item.title,item.status,new Date(item.scheduled_for).toISOString(),item.completed_at?new Date(item.completed_at).toISOString():"",item.result??"",item.readiness_score??"",item.coordinator_name,item.summary??""])];
    return new Response(rows.map(row=>row.map(csv).join(",")).join("\r\n"),{headers:{"content-type":"text/csv; charset=utf-8","content-disposition":'attachment; filename="haza-resilience-drills.csv"',"cache-control":"private, no-store"}});
  }
  return Response.json(payload,{headers:{"cache-control":"private, no-store"}});
}

export async function POST(request:Request){
  const sameOrigin=requireSameOrigin(request);if(sameOrigin)return sameOrigin;
  const auth=await authorize("monitoring.manage");
  if(!auth||!auth.organizationWide)return Response.json({error:"You do not have permission to manage resilience drills."},{status:403});
  if(!(await enforceRateLimit(auth,"resilience.change",60,300)))return Response.json({error:"Too many drill changes. Try again shortly."},{status:429});
  const body=await request.json().catch(()=>null) as Record<string,unknown>|null,action=clean(body?.action,40);
  if(action==="update_policy"){
    const enabled=body?.enabled===true?1:0,frequencyDays=Number(body?.frequencyDays),reminderDays=Number(body?.reminderDays);
    if(![30,60,90,180].includes(frequencyDays)||![3,7,14,30].includes(reminderDays)||reminderDays>=frequencyDays)return Response.json({error:"Choose a supported frequency and a shorter reminder period."},{status:400});
    await env.DB.batch([
      env.DB.prepare("INSERT INTO resilience_drill_policies (id,organization_id,enabled,frequency_days,reminder_days,updated_by) VALUES (?1,?2,?3,?4,?5,?6) ON CONFLICT(organization_id) DO UPDATE SET enabled=excluded.enabled,frequency_days=excluded.frequency_days,reminder_days=excluded.reminder_days,updated_by=excluded.updated_by,updated_at=unixepoch()*1000").bind(crypto.randomUUID(),auth.organizationId,enabled,frequencyDays,reminderDays,auth.userId),
      env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,'resilience.policy.update','resilience_drill_policy',?2,'success',?4)").bind(crypto.randomUUID(),auth.organizationId,auth.userId,safeMetadata({enabled:Boolean(enabled),frequencyDays,reminderDays})),
    ]);return Response.json({ok:true});
  }
  if(action==="create_drill"){
    const type=clean(body?.drillType,40) as DrillType,title=clean(body?.title,180),scenario=clean(body?.scenario,2000),scheduledFor=Date.parse(clean(body?.scheduledFor,60));
    if(!DRILL_TYPES.includes(type)||!title||!scenario||!Number.isFinite(scheduledFor))return Response.json({error:"Enter a title, scenario, date and supported drill type."},{status:400});
    const id=crypto.randomUUID(),statements=[env.DB.prepare("INSERT INTO resilience_drills (id,organization_id,drill_type,title,scenario,scheduled_for,coordinator_user_id,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?7)").bind(id,auth.organizationId,type,title,scenario,scheduledFor,auth.userId)];
    statements.push(env.DB.prepare("INSERT INTO resilience_drill_policies (id,organization_id,enabled,frequency_days,reminder_days,updated_by) VALUES (?1,?2,1,90,14,?3) ON CONFLICT(organization_id) DO NOTHING").bind(crypto.randomUUID(),auth.organizationId,auth.userId));
    DRILL_TEMPLATES[type].steps.forEach((step,position)=>statements.push(env.DB.prepare("INSERT INTO resilience_drill_steps (id,organization_id,drill_id,step_key,title,instructions,position,is_critical) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)").bind(crypto.randomUUID(),auth.organizationId,id,step.key,step.title,step.instructions,position,step.critical?1:0)));
    statements.push(env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,'resilience.drill.create','resilience_drill',?4,'success',?5)").bind(crypto.randomUUID(),auth.organizationId,auth.userId,id,safeMetadata({type,scheduledFor})));
    await env.DB.batch(statements);return Response.json({ok:true,id});
  }
  const id=clean(body?.id,80);if(!id)return Response.json({error:"A drill record is required."},{status:400});
  const drill=await env.DB.prepare("SELECT id,status FROM resilience_drills WHERE id=?1 AND organization_id=?2").bind(id,auth.organizationId).first<{id:string;status:string}>();
  if(!drill)return Response.json({error:"Drill not found."},{status:404});
  if(action==="start_drill"){
    if(drill.status!=="planned")return Response.json({error:"Only a planned drill can be started."},{status:409});
    await env.DB.batch([env.DB.prepare("UPDATE resilience_drills SET status='in_progress',started_at=unixepoch()*1000,updated_at=unixepoch()*1000 WHERE id=?1 AND organization_id=?2").bind(id,auth.organizationId),env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,'resilience.drill.start','resilience_drill',?4,'success')").bind(crypto.randomUUID(),auth.organizationId,auth.userId,id)]);return Response.json({ok:true});
  }
  if(action==="update_step"){
    if(drill.status!=="in_progress")return Response.json({error:"Start the drill before recording evidence."},{status:409});
    const stepId=clean(body?.stepId,80),status=clean(body?.status,20),evidence=clean(body?.evidenceNote,1200);
    if(!["pending","completed","blocked"].includes(status))return Response.json({error:"Choose a valid checklist status."},{status:400});
    const result=await env.DB.prepare("UPDATE resilience_drill_steps SET status=?1,evidence_note=?2,completed_by=CASE WHEN ?1='completed' THEN ?3 ELSE NULL END,completed_at=CASE WHEN ?1='completed' THEN unixepoch()*1000 ELSE NULL END,updated_at=unixepoch()*1000 WHERE id=?4 AND drill_id=?5 AND organization_id=?6").bind(status,evidence||null,auth.userId,stepId,id,auth.organizationId).run();
    if(!(result.meta.changes??0))return Response.json({error:"Checklist item not found."},{status:404});
    await env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,'resilience.step.update','resilience_drill',?4,'success',?5)").bind(crypto.randomUUID(),auth.organizationId,auth.userId,id,safeMetadata({stepId,status})).run();return Response.json({ok:true});
  }
  if(action==="complete_drill"){
    if(drill.status!=="in_progress")return Response.json({error:"Only an active drill can be completed."},{status:409});
    const result=clean(body?.result,20),summary=clean(body?.summary,2000),lessons=clean(body?.lessonsLearned,2000),nextActions=clean(body?.nextActions,2000);
    if(!["passed","partial","failed"].includes(result)||!summary)return Response.json({error:"Choose a result and enter a completion summary."},{status:400});
    const steps=await env.DB.prepare("SELECT status,is_critical FROM resilience_drill_steps WHERE drill_id=?1 AND organization_id=?2").bind(id,auth.organizationId).all<{status:string;is_critical:number}>(),score=drillScore(steps.results,result);
    await env.DB.batch([env.DB.prepare("UPDATE resilience_drills SET status='completed',result=?1,readiness_score=?2,summary=?3,lessons_learned=?4,next_actions=?5,completed_at=unixepoch()*1000,updated_at=unixepoch()*1000 WHERE id=?6 AND organization_id=?7").bind(result,score,summary,lessons||null,nextActions||null,id,auth.organizationId),env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,'resilience.drill.complete','resilience_drill',?4,'success',?5)").bind(crypto.randomUUID(),auth.organizationId,auth.userId,id,safeMetadata({result,score}))]);return Response.json({ok:true,score});
  }
  return Response.json({error:"Unsupported drill action."},{status:400});
}
