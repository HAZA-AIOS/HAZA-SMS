import { env } from "cloudflare:workers";
import { authorize } from "../../../../lib/authorization";
import { enforceRateLimit, requireSameOrigin, safeMetadata } from "../../../../lib/security";

import {testBodyParameters} from '../../../../lib/whatsapp-test-fixtures';

export const dynamic = "force-dynamic";
const clean=(value:unknown,max=500)=>String(value??"").trim().slice(0,max);
const phone=(value:unknown)=>clean(value,30).replace(/[^0-9]/g,"");
const legacyContactScope=(type:string,id:string,campus:string,org:string)=>type==="staff"
 ? env.DB.prepare("SELECT id FROM staff WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND status='active'").bind(id,org,campus).first()
 : env.DB.prepare(`SELECT g.id FROM guardians g WHERE g.id=?1 AND g.organization_id=?2 AND g.status='active' AND EXISTS(
   SELECT 1 FROM student_guardians sg JOIN enrollments e ON e.student_id=sg.student_id AND e.organization_id=g.organization_id
   JOIN students s ON s.id=e.student_id AND s.organization_id=e.organization_id
   WHERE sg.guardian_id=g.id AND e.campus_id=?3 AND e.status='active' AND s.enrollment_status='active')`).bind(id,org,campus).first();
const legacyGuardianScope=` AND EXISTS(SELECT 1 FROM student_guardians m JOIN enrollments e ON e.student_id=m.student_id AND e.organization_id=g.organization_id
  JOIN students s ON s.id=e.student_id AND s.organization_id=e.organization_id
  WHERE m.guardian_id=g.id AND e.campus_id=?2 AND e.status='active' AND s.enrollment_status='active')`;

const graph=()=>`https://graph.facebook.com/${env.WHATSAPP_GRAPH_VERSION||"v23.0"}`;
const starterTemplates=[
  ["fee_voucher","haza_fee_voucher","Fee voucher","Your fee voucher {{1}} for {{2}} is ready. Due date: {{3}}. Amount: PKR {{4}}."],
  ["payment_receipt","haza_payment_receipt","Payment receipt","Payment received for {{1}}. Receipt {{2}}. Amount: PKR {{3}}. Thank you."],
  ["homework_published","haza_homework_published","Homework","New homework for {{1}} — {{2}}. Due: {{3}}. Please check the attached instructions."],
  ["assignment_published","haza_assignment_published","Assignment","New assignment for {{1}} — {{2}}. Due: {{3}}. Please review the attached work."],
  ["result_published","haza_result_published","Examination result","The approved examination result for {{1}} is now available. Please review the attached result card."],
  ["attendance_alert","haza_attendance_alert","Attendance alert","{{1}} was marked {{2}} on {{3}}. Please contact the school if this needs correction."],
  ["connection_test","haza_connection_test","Connection test","This is a test message from دی منٹور سکول. Your HAZA-SMS WhatsApp connection is working."],
] as const;

async function seedTemplates(organizationId:string,userId:string){
  await env.DB.batch(starterTemplates.map(item=>env.DB.prepare("INSERT OR IGNORE INTO whatsapp_templates (id,organization_id,template_key,meta_template_name,category,language_code,body_preview,purpose,meta_status,created_by) VALUES (?1,?2,?3,?4,'utility','en',?5,?6,'draft',?7)").bind(crypto.randomUUID(),organizationId,item[0],item[1],item[3],item[2],userId)));
}

export async function GET(){
  const auth=await authorize("communications.view");
  if(!auth)return Response.json({error:"You do not have permission to view WhatsApp communication."},{status:403});
 if((!auth.organizationWide||!auth.campuses?.some(c=>c.isMain===1&&(!auth.activeCampusId||c.id===auth.activeCampusId)))||(!auth.permissions.has("whatsapp.manage")&&!auth.permissions.has("whatsapp.send")))return Response.json({error:"School-wide whatsapp access is required."},{status:403});
  const campus=auth.campuses.find(c=>c.isMain===1)?.id;
  if(!campus)return Response.json({error:"Select Main Campus."},{status:403});
  await seedTemplates(auth.organizationId,auth.userId);
  const [connection,templates,consents,guardians,staff,messages]=await Promise.all([
    env.DB.prepare("SELECT id,business_account_id,phone_number_id,display_phone_number,verified_name,quality_rating,status,connected_at,last_checked_at FROM whatsapp_connections WHERE organization_id=?1").bind(auth.organizationId).first(),
    env.DB.prepare("SELECT * FROM whatsapp_templates WHERE organization_id=?1 ORDER BY enabled DESC,purpose").bind(auth.organizationId).all(),
    env.DB.prepare(`SELECT w.* FROM whatsapp_consents w WHERE w.organization_id=?1 AND (
      (w.subject_type='staff' AND EXISTS(SELECT 1 FROM staff s WHERE s.id=w.subject_id AND s.organization_id=?1 AND s.campus_id=?2 AND s.status='active'))
      OR (w.subject_type='guardian' AND EXISTS(SELECT 1 FROM guardians g WHERE g.id=w.subject_id AND g.organization_id=?1 AND g.status='active'${legacyGuardianScope}))
    ) ORDER BY w.updated_at DESC LIMIT 250`).bind(auth.organizationId,campus).all(),
    env.DB.prepare(`SELECT g.id,'guardian' subject_type,trim(g.first_name||' '||coalesce(g.last_name,'')) name,g.primary_phone phone,g.preferred_language detail,count(DISTINCT sg.student_id) linked_count FROM guardians g LEFT JOIN student_guardians sg ON sg.guardian_id=g.id JOIN enrollments e ON e.student_id=sg.student_id AND e.organization_id=g.organization_id AND e.campus_id=?2 AND e.status='active' WHERE g.organization_id=?1 AND g.status='active'${legacyGuardianScope} GROUP BY g.id ORDER BY g.first_name,g.last_name LIMIT 500`).bind(auth.organizationId,campus).all(),
    env.DB.prepare("SELECT id,'staff' subject_type,trim(first_name||' '||coalesce(last_name,'')) name,phone,designation detail,0 linked_count FROM staff WHERE organization_id=?1 AND campus_id=?2 AND status='active' ORDER BY first_name,last_name LIMIT 500").bind(auth.organizationId,campus).all(),
    env.DB.prepare("SELECT l.*,t.purpose template_purpose FROM whatsapp_message_logs l LEFT JOIN whatsapp_templates t ON t.id=l.template_id WHERE l.organization_id=?1 ORDER BY l.created_at DESC LIMIT 50").bind(auth.organizationId).all(),
  ]);
  return Response.json({connection,templates:templates.results,consents:consents.results,contacts:[...guardians.results,...staff.results],messages:messages.results,canManage:auth.organizationWide&&auth.permissions.has("whatsapp.manage"),canSend:auth.permissions.has("whatsapp.send"),secretConfigured:Boolean(env.WHATSAPP_ACCESS_TOKEN),webhookConfigured:Boolean(env.WHATSAPP_WEBHOOK_VERIFY_TOKEN&&env.WHATSAPP_APP_SECRET)},{headers:{"cache-control":"private, no-store"}});
}

export async function POST(request:Request){
  const sameOrigin=requireSameOrigin(request);if(sameOrigin)return sameOrigin;
  const body=await request.json().catch(()=>null) as Record<string,unknown>|null,action=clean(body?.action,40);
  const required=action==="send_test"?"whatsapp.send":"whatsapp.manage",auth=await authorize(required);
  if(!auth)return Response.json({error:"You do not have permission for this WhatsApp action."},{status:403});
  if((!auth.organizationWide||!auth.campuses?.some(c=>c.isMain===1&&(!auth.activeCampusId||c.id===auth.activeCampusId))))return Response.json({error:"Use the campus WhatsApp workspace for this campus."},{status:403});
  if(!await enforceRateLimit(auth,`whatsapp.${action}`,action==="send_test"?10:40,300))return Response.json({error:"WhatsApp action limit reached. Please wait before trying again."},{status:429});
  const now=Date.now(),campus=auth.campuses.find(c=>c.isMain===1)?.id;
  if(!campus)return Response.json({error:"Select Main Campus."},{status:403});
  if(action==="save_connection"){
    const businessAccountId=clean(body?.businessAccountId,100),phoneNumberId=clean(body?.phoneNumberId,100),displayPhoneNumber=clean(body?.displayPhoneNumber,40);
    if(!/^\d+$/.test(businessAccountId)||!/^\d+$/.test(phoneNumberId))return Response.json({error:"Enter valid numeric Meta Business Account and Phone Number IDs."},{status:400});
    const campusTable=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='campus_whatsapp_connections'").first();
    if(campusTable&&await env.DB.prepare("SELECT id FROM campus_whatsapp_connections WHERE phone_number_id=?1").bind(phoneNumberId).first())
      return Response.json({error:"This sender is already configured in another WhatsApp workspace."},{status:409});
    await env.DB.batch([
      env.DB.prepare("INSERT INTO whatsapp_connections (id,organization_id,business_account_id,phone_number_id,display_phone_number,status,created_by) VALUES (?1,?2,?3,?4,?5,'configured',?6) ON CONFLICT(organization_id) DO UPDATE SET business_account_id=excluded.business_account_id,phone_number_id=excluded.phone_number_id,display_phone_number=excluded.display_phone_number,status='configured',updated_at=unixepoch()*1000").bind(crypto.randomUUID(),auth.organizationId,businessAccountId,phoneNumberId,displayPhoneNumber||null,auth.userId),
      env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,outcome,metadata_json) VALUES (?1,?2,?3,'whatsapp.connection.configure','whatsapp_connection','success',?4)").bind(crypto.randomUUID(),auth.organizationId,auth.userId,safeMetadata({businessAccountId,phoneNumberId,displayPhoneNumber})),
    ]);
    return Response.json({ok:true,message:"Connection identifiers saved. Access tokens remain protected in runtime secrets."});
  }
  if(action==="check_connection"){
    const connection=await env.DB.prepare("SELECT id,phone_number_id FROM whatsapp_connections WHERE organization_id=?1").bind(auth.organizationId).first<{id:string;phone_number_id:string}>();
    if(!connection||!env.WHATSAPP_ACCESS_TOKEN)return Response.json({error:"Save the Meta identifiers and configure the protected access token before checking the connection."},{status:400});
    const response=await fetch(`${graph()}/${connection.phone_number_id}?fields=display_phone_number,verified_name,quality_rating`,{headers:{authorization:`Bearer ${env.WHATSAPP_ACCESS_TOKEN}`}}),result=await response.json() as Record<string,unknown>;
    if(!response.ok){await env.DB.prepare("UPDATE whatsapp_connections SET status='attention',last_checked_at=?1,updated_at=?1 WHERE id=?2").bind(now,connection.id).run();return Response.json({error:"Meta rejected the connection check. Verify the phone ID, token and permissions."},{status:400})}
    await env.DB.prepare("UPDATE whatsapp_connections SET display_phone_number=?1,verified_name=?2,quality_rating=?3,status='connected',connected_at=coalesce(connected_at,?4),last_checked_at=?4,updated_at=?4 WHERE id=?5").bind(clean(result.display_phone_number,40),clean(result.verified_name,120),clean(result.quality_rating,30),now,connection.id).run();
    return Response.json({ok:true,message:"Phone API access verified. Use Check API account & subscription to verify incoming-message setup."});
  }
  if(action==="save_template"){
    const id=clean(body?.id,80),templateKey=clean(body?.templateKey,60).toLowerCase().replace(/[^a-z0-9_]/g,"_"),metaName=clean(body?.metaTemplateName,120).toLowerCase(),purpose=clean(body?.purpose,100),preview=clean(body?.bodyPreview,2000),language=clean(body?.languageCode,15)||"en",category=["utility","authentication","marketing"].includes(String(body?.category))?String(body?.category):"utility",status=["draft","pending","approved","rejected","paused","disabled"].includes(String(body?.metaStatus))?String(body?.metaStatus):"draft",enabled=body?.enabled?1:0;
    if(!templateKey||!metaName||!purpose||!preview||!/^[a-z0-9_]+$/.test(metaName))return Response.json({error:"Complete the template key, Meta name, purpose and message preview."},{status:400});
    if(id){const result=await env.DB.prepare("UPDATE whatsapp_templates SET template_key=?1,meta_template_name=?2,category=?3,language_code=?4,body_preview=?5,purpose=?6,meta_status=?7,enabled=?8,updated_at=?9 WHERE id=?10 AND organization_id=?11").bind(templateKey,metaName,category,language,preview,purpose,status,enabled,now,id,auth.organizationId).run();if(!result.meta.changes)return Response.json({error:"Template not found."},{status:404})}
    else await env.DB.prepare("INSERT INTO whatsapp_templates (id,organization_id,template_key,meta_template_name,category,language_code,body_preview,purpose,meta_status,enabled,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)").bind(crypto.randomUUID(),auth.organizationId,templateKey,metaName,category,language,preview,purpose,status,enabled,auth.userId).run();
    return Response.json({ok:true,message:"WhatsApp template saved."});
  }
  if(action==="save_consent"){
    const subjectType=body?.subjectType==="staff"?"staff":"guardian",subjectId=clean(body?.subjectId,80),status=body?.status==="opted_out"?"opted_out":"opted_in",source=clean(body?.source,80)||"written_form",proofNotes=clean(body?.proofNotes,1000),number=phone(body?.phoneNumber);
    if(!subjectId||number.length<10)return Response.json({error:"Choose a contact and enter a valid WhatsApp number including country code."},{status:400});
    const exists=await legacyContactScope(subjectType,subjectId,campus,auth.organizationId);
    if(!exists)return Response.json({error:"The selected guardian or staff record is not active."},{status:400});
    await env.DB.batch([
      env.DB.prepare("INSERT INTO whatsapp_consents (id,organization_id,subject_type,subject_id,phone_number,status,source,proof_notes,consented_at,withdrawn_at,recorded_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11) ON CONFLICT(organization_id,subject_type,subject_id) DO UPDATE SET phone_number=excluded.phone_number,status=excluded.status,source=excluded.source,proof_notes=excluded.proof_notes,consented_at=excluded.consented_at,withdrawn_at=excluded.withdrawn_at,recorded_by=excluded.recorded_by,updated_at=unixepoch()*1000").bind(crypto.randomUUID(),auth.organizationId,subjectType,subjectId,number,status,source,proofNotes||null,status==="opted_in"?now:null,status==="opted_out"?now:null,auth.userId),
      env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,'whatsapp.consent.record','whatsapp_consent',?4,'success',?5)").bind(crypto.randomUUID(),auth.organizationId,auth.userId,subjectId,safeMetadata({subjectType,status,source})),
    ]);
    return Response.json({ok:true,message:status==="opted_in"?"WhatsApp consent recorded.":"WhatsApp opt-out recorded."});
  }
  if(action==="send_test"){
    const consentId=clean(body?.consentId,80),templateId=clean(body?.templateId,80),consent=await env.DB.prepare("SELECT * FROM whatsapp_consents WHERE id=?1 AND organization_id=?2 AND status='opted_in'").bind(consentId,auth.organizationId).first<Record<string,unknown>>(),template=await env.DB.prepare("SELECT * FROM whatsapp_templates WHERE id=?1 AND organization_id=?2 AND enabled=1 AND meta_status='approved'").bind(templateId,auth.organizationId).first<Record<string,unknown>>(),connection=await env.DB.prepare("SELECT * FROM whatsapp_connections WHERE organization_id=?1 AND status='connected'").bind(auth.organizationId).first<Record<string,unknown>>();
    if(!consent||!await legacyContactScope(String(consent.subject_type),String(consent.subject_id),campus,auth.organizationId))return Response.json({error:"Select a Main Campus contact with active WhatsApp consent."},{status:400});
    if(!template)return Response.json({error:"Select an enabled template whose Meta status is Approved."},{status:400});
    if(!connection||!env.WHATSAPP_ACCESS_TOKEN)return Response.json({error:"Verify the Meta connection and protected access token before sending."},{status:400});
    const requestId=clean(body?.requestId,80);if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId))return Response.json({error:"Reload and start a new controlled test."},{status:400});
    let values:string[];try{values=testBodyParameters(String(template.template_key),String(template.body_preview),body?.fictionalFinancialTest===true);}catch(error){return Response.json({error:(error as Error).message},{status:400});}
    if(values.length&&(consent.subject_type!=='staff'||!/test/i.test(String(consent.proof_notes||''))))return Response.json({error:"Financial tests require a staff recipient with recorded test-message consent."},{status:400});
    const logId=`wa-test:${auth.organizationId}:${requestId}`,metadata=safeMetadata({template:String(template.meta_template_name),language:String(template.language_code),fictional:values.length>0,values});
    const claim=await env.DB.prepare("INSERT OR IGNORE INTO whatsapp_message_logs(id,organization_id,direction,message_type,template_id,recipient_type,recipient_id,phone_number,status,payload_json,sent_by) VALUES(?1,?2,'outbound','template',?3,?4,?5,?6,'sending',?7,?8)").bind(logId,auth.organizationId,templateId,String(consent.subject_type),String(consent.subject_id),String(consent.phone_number),metadata,auth.userId).run();
    if(!claim.meta.changes)return Response.json({error:"This test was already attempted. Review its delivery log before starting another test."},{status:409});
    const payload={messaging_product:"whatsapp",to:String(consent.phone_number),type:"template",template:{name:String(template.meta_template_name),language:{code:String(template.language_code)},...(values.length?{components:[{type:"body",parameters:values.map(text=>({type:"text",text}))}]}:{})}};
    let response:Response,result:{messages?:{id:string}[];error?:{code?:number;message?:string}};
    try{response=await fetch(`${graph()}/${connection.phone_number_id}/messages`,{method:"POST",headers:{authorization:`Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,"content-type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000)});result=await response.json();}catch{await env.DB.prepare("UPDATE whatsapp_message_logs SET status='uncertain',error_message='Delivery outcome uncertain. Do not retry automatically.' WHERE id=?1 AND organization_id=?2").bind(logId,auth.organizationId).run();return Response.json({error:"Delivery outcome is uncertain. Check the delivery log before another attempt."},{status:502});}
    const metaId=result.messages?.[0]?.id||null,status=response.ok&&metaId?"sent":"failed";
    await env.DB.batch([
      env.DB.prepare("UPDATE whatsapp_message_logs SET meta_message_id=?1,status=?2,error_code=?3,error_message=?4,sent_at=?5,failed_at=?6 WHERE id=?7 AND organization_id=?8").bind(metaId,status,result.error?.code?String(result.error.code):null,clean(result.error?.message,500)||null,status==='sent'?now:null,status==='failed'?now:null,logId,auth.organizationId),
      env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,'whatsapp.test.send','whatsapp_message',?4,?5,?6)").bind(crypto.randomUUID(),auth.organizationId,auth.userId,logId,response.ok?"success":"failure",safeMetadata({templateId,consentId,status})),
    ]);
    if(status!=="sent")return Response.json({error:`Meta did not accept the test message${result.error?.message?`: ${clean(result.error.message,200)}`:"."}`},{status:400});
    return Response.json({ok:true,message:"Test message accepted by WhatsApp. Delivery status will update through the webhook.",id:logId});
  }
  return Response.json({error:"Invalid WhatsApp action."},{status:400});
}
