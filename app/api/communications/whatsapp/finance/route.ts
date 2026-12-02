import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../../../lib/authorization";
import { enforceRateLimit, requireSameOrigin, safeMetadata } from "../../../../../lib/security";
import { queueFinancialWhatsApp, type FinancialWhatsAppEvent } from "../../../../../lib/whatsapp-finance";

export const dynamic = "force-dynamic";
const clean=(value:unknown,max=200)=>String(value??"").trim().slice(0,max);
const events:FinancialWhatsAppEvent[]=["fee_voucher","payment_receipt","fee_due_reminder","fee_overdue_reminder"];
const graph=()=>`https://graph.facebook.com/${env.WHATSAPP_GRAPH_VERSION||"v23.0"}`;

export async function GET(){
 const auth=await authorize("communications.view");
 if(!auth)return Response.json({error:"You do not have permission to view financial messaging."},{status:403});
 if((!auth.organizationWide||!auth.campuses?.some(c=>c.isMain===1&&(!auth.activeCampusId||c.id===auth.activeCampusId)))||(!auth.permissions.has("whatsapp.manage")&&!auth.permissions.has("whatsapp.send")))return Response.json({error:"School-wide WhatsApp access is required."},{status:403});const campusId=auth.activeCampusId??auth.campuses.find(c=>c.isMain===1)?.id;
 if(!campusId)return Response.json({error:"Select an active campus."},{status:400});
 const denied=await requireCampusAccess(auth,campusId,"communications.view");if(denied)return denied;
 const [rules,queue,summary,candidates]=await Promise.all([
  env.DB.prepare("SELECT * FROM whatsapp_financial_rules WHERE organization_id=?1 AND (campus_id=?2 OR campus_id IS NULL) ORDER BY event_code,campus_id DESC").bind(auth.organizationId,campusId).all(),
  env.DB.prepare(`SELECT q.*,trim(s.first_name||' '||coalesce(s.last_name,'')) student_name,s.admission_number,trim(g.first_name||' '||coalesce(g.last_name,'')) guardian_name,i.invoice_number,p.receipt_number
   FROM whatsapp_financial_queue q JOIN students s ON s.id=q.student_id LEFT JOIN guardians g ON g.id=q.guardian_id LEFT JOIN fee_invoices i ON i.id=q.invoice_id LEFT JOIN fee_payments p ON p.id=q.payment_id
   WHERE q.organization_id=?1 AND q.campus_id=?2 ORDER BY q.created_at DESC LIMIT 250`).bind(auth.organizationId,campusId).all(),
  env.DB.prepare("SELECT status,count(*) total FROM whatsapp_financial_queue WHERE organization_id=?1 AND campus_id=?2 GROUP BY status").bind(auth.organizationId,campusId).all(),
  env.DB.prepare(`SELECT i.id invoice_id,i.student_id,i.invoice_number,i.balance_amount,i.due_on,trim(s.first_name||' '||coalesce(s.last_name,'')) student_name,s.admission_number,
   CASE WHEN i.due_on<date('now') THEN 'fee_overdue_reminder' ELSE 'fee_due_reminder' END event_code,
   (SELECT wc.id FROM student_guardians sg JOIN whatsapp_consents wc ON wc.subject_id=sg.guardian_id AND wc.organization_id=i.organization_id AND wc.subject_type='guardian' AND wc.status='opted_in' WHERE sg.student_id=i.student_id ORDER BY sg.is_primary DESC LIMIT 1) consent_id
   FROM fee_invoices i JOIN students s ON s.id=i.student_id WHERE i.organization_id=?1 AND i.campus_id=?2 AND i.status IN ('unpaid','partial') AND i.balance_amount>0 AND i.due_on<=date('now','+7 day') ORDER BY i.due_on LIMIT 300`).bind(auth.organizationId,campusId).all(),
 ]);
 return Response.json({rules:rules.results,queue:queue.results,summary:summary.results,candidates:candidates.results,campusId,canManage:auth.permissions.has("whatsapp.manage"),canSend:auth.permissions.has("whatsapp.send")},{headers:{"cache-control":"private, no-store"}});
}

export async function POST(request:Request){
 const same=requireSameOrigin(request);if(same)return same;
 const auth=await authorize();if(!auth)return Response.json({error:"Authentication required."},{status:401});if((!auth.organizationWide||!auth.campuses?.some(c=>c.isMain===1&&(!auth.activeCampusId||c.id===auth.activeCampusId))))return Response.json({error:"Use the campus WhatsApp workspace for this campus."},{status:403});
 if(!(await enforceRateLimit(auth,"whatsapp.finance",60,300)))return Response.json({error:"Too many messaging changes. Try again later."},{status:429});
 const body=await request.json().catch(()=>null) as Record<string,unknown>|null,action=clean(body?.action,40),campusId=auth.activeCampusId??auth.campuses.find(c=>c.isMain===1)?.id;
 if(!campusId)return Response.json({error:"Select an active campus."},{status:400});
 const permission=action==="send"?"whatsapp.send":"whatsapp.manage";
 if(!auth.permissions.has(permission))return Response.json({error:"You do not have permission for this action."},{status:403});
 const denied=await requireCampusAccess(auth,campusId,permission);if(denied)return denied;
 if(action==="save_rule"){
  const eventCode=clean(body?.eventCode,40) as FinancialWhatsAppEvent,templateKey=clean(body?.templateKey,80),enabled=body?.enabled===true,autoQueue=body?.autoQueue===true,daysOffset=Math.max(-60,Math.min(60,Number(body?.daysOffset)||0));
  if(!events.includes(eventCode)||!templateKey)return Response.json({error:"Choose a valid financial event and template."},{status:400});
  await env.DB.prepare("INSERT INTO whatsapp_financial_rules (id,organization_id,campus_id,event_code,template_key,enabled,auto_queue,days_offset,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9) ON CONFLICT(organization_id,campus_id,event_code) DO UPDATE SET template_key=excluded.template_key,enabled=excluded.enabled,auto_queue=excluded.auto_queue,days_offset=excluded.days_offset,updated_at=unixepoch()*1000").bind(crypto.randomUUID(),auth.organizationId,campusId,eventCode,templateKey,enabled?1:0,autoQueue?1:0,daysOffset,auth.userId).run();
  return Response.json({ok:true,message:"Financial message rule saved."});
 }
 if(action==="queue_reminders"){
  const ids=Array.isArray(body?.invoiceIds)?[...new Set(body.invoiceIds.map(value=>clean(value)).filter(Boolean))].slice(0,300):[];
  if(!ids.length)return Response.json({error:"Select at least one due or overdue voucher."},{status:400});
  let queued=0;
  for(const id of ids){const row=await env.DB.prepare("SELECT id,student_id,invoice_number,balance_amount,due_on FROM fee_invoices WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND status IN ('unpaid','partial') AND balance_amount>0").bind(id,auth.organizationId,campusId).first<{id:string;student_id:string;invoice_number:string;balance_amount:number;due_on:string}>();if(!row)continue;const eventCode:FinancialWhatsAppEvent=row.due_on<new Date().toISOString().slice(0,10)?"fee_overdue_reminder":"fee_due_reminder";await queueFinancialWhatsApp({organizationId:auth.organizationId,campusId,eventCode,studentId:row.student_id,invoiceId:row.id,amount:row.balance_amount,dueOn:row.due_on,referenceNumber:`${eventCode}:${row.invoice_number}`,documentPath:`/api/fees/vouchers/${row.id}`,userId:auth.userId});queued++;}
  return Response.json({ok:true,message:`${queued} reminder${queued===1?"":"s"} reviewed and queued without duplicates.`});
 }
 if(action==="cancel"||action==="retry"){
  const id=clean(body?.id,80),status=action==="cancel"?"cancelled":"ready";
  await env.DB.prepare("UPDATE whatsapp_financial_queue SET status=?1,block_reason=NULL,updated_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3 AND campus_id=?4 AND status NOT IN ('sent')").bind(status,id,auth.organizationId,campusId).run();
  return Response.json({ok:true,message:action==="cancel"?"Message cancelled.":"Message returned to the ready queue."});
 }
 if(action==="send"){
  const id=clean(body?.id,80),row=await env.DB.prepare(`SELECT q.*,t.meta_template_name,t.language_code,s.first_name||' '||coalesce(s.last_name,'') student_name FROM whatsapp_financial_queue q JOIN whatsapp_templates t ON t.id=q.template_id JOIN students s ON s.id=q.student_id WHERE q.id=?1 AND q.organization_id=?2 AND q.campus_id=?3 AND q.status='ready' AND q.consent_id IS NOT NULL`).bind(id,auth.organizationId,campusId).first<Record<string,unknown>>(),connection=await env.DB.prepare("SELECT phone_number_id FROM whatsapp_connections WHERE organization_id=?1 AND status='connected'").bind(auth.organizationId).first<{phone_number_id:string}>();
  if(!row)return Response.json({error:"This item is not ready. Check consent and approved template status."},{status:400});
  if(!connection||!env.WHATSAPP_ACCESS_TOKEN)return Response.json({error:"Connect and verify Meta before sending financial messages."},{status:400});
  const values=row.event_code==="payment_receipt"?[row.student_name,row.reference_number,row.amount]:[row.reference_number,row.student_name,row.due_on,row.amount],payload={messaging_product:"whatsapp",to:String(row.phone_number),type:"template",template:{name:String(row.meta_template_name),language:{code:String(row.language_code)},components:[{type:"body",parameters:values.map(value=>({type:"text",text:String(value??"")}))}]}};
  const response=await fetch(`${graph()}/${connection.phone_number_id}/messages`,{method:"POST",headers:{authorization:`Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,"content-type":"application/json"},body:JSON.stringify(payload)}),result=await response.json() as {messages?:{id:string}[];error?:{code?:number;message?:string}},logId=crypto.randomUUID(),now=Date.now(),status=response.ok?"sent":"failed";
  await env.DB.batch([env.DB.prepare("INSERT INTO whatsapp_message_logs (id,organization_id,campus_id,direction,message_type,template_id,recipient_type,recipient_id,phone_number,meta_message_id,status,error_code,error_message,payload_json,sent_by,sent_at,failed_at) VALUES (?1,?2,?3,'outbound','financial_template',?4,'guardian',?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)").bind(logId,auth.organizationId,campusId,row.template_id,row.guardian_id,row.phone_number,result.messages?.[0]?.id||null,status,result.error?.code?String(result.error.code):null,clean(result.error?.message,500)||null,safeMetadata({eventCode:row.event_code,reference:row.reference_number,documentPath:row.document_path}),auth.userId,response.ok?now:null,response.ok?null:now),env.DB.prepare("UPDATE whatsapp_financial_queue SET status=?1,message_log_id=?2,attempt_count=attempt_count+1,last_attempt_at=?3,block_reason=?4,updated_at=unixepoch()*1000 WHERE id=?5").bind(status,logId,now,response.ok?null:clean(result.error?.message,500)||"Meta rejected the message.",id)]);
  if(!response.ok)return Response.json({error:clean(result.error?.message,250)||"Meta rejected the financial message."},{status:400});
  return Response.json({ok:true,message:"Financial message accepted by WhatsApp."});
 }
 return Response.json({error:"Invalid financial messaging action."},{status:400});
}
