import { env } from "cloudflare:workers";
import { authorize } from "../../../../lib/authorization";
import { enforceRateLimit, requireSameOrigin, safeMetadata } from "../../../../lib/security";

import { seedEmailRules, senderReady, composeEmail, processSchoolEmail, legacyEmailCampus, EMAIL_EVENTS } from "../../../../lib/email-automation";

import {schoolEmailApiKey,encryptEmailKey,emailEncryptionReady,validResendKey} from "../../../../lib/email-credentials";

export const dynamic = "force-dynamic";
const clean=(value:unknown,max=1000)=>String(value??"").trim().slice(0,max);
const validEmail=(value:string)=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const eligibleMainGuardian=`EXISTS(SELECT 1 FROM student_guardians c JOIN enrollments e ON e.student_id=c.student_id AND e.organization_id=?1 AND e.campus_id=?2 AND e.status='active' JOIN students s ON s.id=c.student_id AND s.organization_id=e.organization_id AND s.enrollment_status='active' WHERE c.guardian_id=g.id AND (c.receives_academic=1 OR c.receives_financial=1))`;
const starterTemplates=[
 ["connection_test","Connection test","account","HAZA-SMS email connection test","<p>Dear {{recipient_name}},</p><p>This test confirms that transactional email for <strong>{{school_name}}</strong> is working.</p><p>Regards,<br>{{school_name}}</p>","Dear {{recipient_name}}, this test confirms that transactional email for {{school_name}} is working."],
 ["fee_voucher","Fee voucher","financial","Fee voucher for {{student_name}}","<p>Dear Parent/Guardian,</p><p>The fee voucher for <strong>{{student_name}}</strong> is ready. Please sign in to HAZA-SMS to view the secure document.</p>","The fee voucher for {{student_name}} is ready. Please sign in to HAZA-SMS to view it."],
 ["payslip","Approved payslip","financial","Payslip ready — {{period_name}}","<p>Dear {{recipient_name}},</p><p>Your approved payslip for {{period_name}} is ready. Sign in to your school dashboard to view and print it.</p>","Your approved payslip for {{period_name}} is ready. Sign in to your school dashboard to view and print it."],
 ["assignment","Published assignment","academic","Learning assignment — {{assignment_title}}","<p>Dear {{recipient_name}},</p><p>A learning assignment is available: {{assignment_title}}. Sign in to your school dashboard for the instructions and due date.</p>","A learning assignment is available: {{assignment_title}}. Sign in to your school dashboard for the instructions and due date."],
 ["payment_receipt","Payment receipt","financial","Payment receipt — {{receipt_number}}","<p>Payment received for <strong>{{student_name}}</strong>. Receipt: {{receipt_number}}.</p>","Payment received for {{student_name}}. Receipt: {{receipt_number}}."],
 ["result_published","Examination result","academic","Result published for {{student_name}}","<p>The approved examination result for <strong>{{student_name}}</strong> is now available in HAZA-SMS.</p>","The approved examination result for {{student_name}} is now available in HAZA-SMS."],
 ["attendance_alert","Attendance alert","academic","Attendance update for {{student_name}}","<p>An attendance update for <strong>{{student_name}}</strong> has been recorded. Please sign in for details.</p>","An attendance update for {{student_name}} has been recorded. Please sign in for details."],
] as const;

async function seedTemplates(organizationId:string,userId:string){
 await env.DB.batch(starterTemplates.map(item=>env.DB.prepare("INSERT OR IGNORE INTO email_templates (id,organization_id,template_key,purpose,category,subject_template,html_template,text_template,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)").bind(crypto.randomUUID(),organizationId,...item,userId)));
}

export async function GET(){
 const auth=await authorize("communications.view");
 if(!auth)return Response.json({error:"You do not have permission to view email communication."},{status:403});
 if(!auth.organizationWide||(!auth.permissions.has("email.manage")&&!auth.permissions.has("email.send")))return Response.json({error:"School-wide email access is required."},{status:403});
 const campus=await legacyEmailCampus(env,auth.organizationId);
 if(!campus||(auth.activeCampusId&&auth.activeCampusId!==campus))return Response.json({error:"Select Main Campus to open its legacy school-wide email workspace."},{status:403});
 await seedTemplates(auth.organizationId,auth.userId);
 await seedEmailRules(env,auth.organizationId);
 const [connection,templates,preferences,guardians,staff,messages,rules,outbox]=await Promise.all([
  env.DB.prepare("SELECT * FROM email_connections WHERE organization_id=?1").bind(auth.organizationId).first(),
  env.DB.prepare("SELECT * FROM email_templates WHERE organization_id=?1 ORDER BY enabled DESC,purpose").bind(auth.organizationId).all(),
  env.DB.prepare(`SELECT p.* FROM email_recipient_preferences p WHERE p.organization_id=?1 AND ((p.subject_type='staff' AND p.subject_id IN (SELECT id FROM staff WHERE organization_id=?1 AND campus_id=?2 AND status='active')) OR (p.subject_type='guardian' AND p.subject_id IN (SELECT g.id FROM guardians g WHERE g.organization_id=?1 AND g.status='active' AND ${eligibleMainGuardian}))) ORDER BY p.updated_at DESC LIMIT 500`).bind(auth.organizationId,campus).all(),
  env.DB.prepare(`SELECT g.id,'guardian' subject_type,trim(g.first_name||' '||coalesce(g.last_name,'')) name,coalesce(g.email,'') email,g.preferred_language detail,count(DISTINCT e.student_id) linked_count FROM guardians g LEFT JOIN student_guardians sg ON sg.guardian_id=g.id LEFT JOIN enrollments e ON e.student_id=sg.student_id AND e.organization_id=?1 AND e.campus_id=?2 AND e.status='active' WHERE g.organization_id=?1 AND g.status='active' AND ${eligibleMainGuardian} GROUP BY g.id ORDER BY g.first_name,g.last_name LIMIT 500`).bind(auth.organizationId,campus).all(),
  env.DB.prepare("SELECT id,'staff' subject_type,trim(first_name||' '||coalesce(last_name,'')) name,coalesce(email,'') email,designation detail,0 linked_count FROM staff WHERE organization_id=?1 AND campus_id=?2 AND status='active' ORDER BY first_name,last_name LIMIT 500").bind(auth.organizationId,campus).all(),
  env.DB.prepare("SELECT l.*,t.purpose template_purpose FROM email_message_logs l LEFT JOIN email_templates t ON t.id=l.template_id WHERE l.organization_id=?1 AND (l.campus_id=?2 OR l.campus_id IS NULL) AND l.id NOT LIKE 'campus-email:%' ORDER BY l.created_at DESC LIMIT 100").bind(auth.organizationId,campus).all(),
  env.DB.prepare("SELECT * FROM email_automation_rules WHERE organization_id=?1 ORDER BY event_code").bind(auth.organizationId).all(),
  env.DB.prepare("SELECT id,event_code,recipient_email,subject,due_at,status,attempts,error_message,created_at FROM email_outbox WHERE organization_id=?1 AND (campus_id=?2 OR campus_id IS NULL) AND id NOT LIKE 'campus-email:%' ORDER BY created_at DESC LIMIT 100").bind(auth.organizationId,campus).all(),
 ]);
 const apiKey=await schoolEmailApiKey(env,auth.organizationId);
 return Response.json({campusId:campus,legacyAvailable:true,scoped:false,canSaveApiKey:auth.permissions.has("email.manage")&&emailEncryptionReady(env.EMAIL_CREDENTIAL_ENCRYPTION_KEY)&&env.EMAIL_SENDER_ORGANIZATION_ID===auth.organizationId,rules:rules.results,outbox:outbox.results,webhookConfigured:Boolean(env.EMAIL_WEBHOOK_SECRET),senderAuthorized:Boolean(connection&&senderReady({...env,EMAIL_API_KEY:apiKey||undefined},auth.organizationId,String(connection.sender_email))),connection,templates:templates.results,preferences:preferences.results,contacts:[...guardians.results,...staff.results],messages:messages.results,canManage:auth.organizationWide&&auth.permissions.has("email.manage"),canSend:auth.permissions.has("email.send"),secretConfigured:Boolean(apiKey)},{headers:{"cache-control":"private, no-store"}});
}



export async function POST(request:Request){
 const sameOrigin=requireSameOrigin(request);if(sameOrigin)return sameOrigin;
 const body=await request.json().catch(()=>null) as Record<string,unknown>|null,action=clean(body?.action,40);
 const required=["send_connection_test","process_queue","retry_job"].includes(action)?"email.send":"email.manage",auth=await authorize(required);
 if(!auth)return Response.json({error:"You do not have permission for this email action."},{status:403});
 if(!auth.organizationWide)return Response.json({error:"Email configuration requires organization-wide access."},{status:403});
 if(!await enforceRateLimit(auth,`email.${action}`,["send_connection_test","process_queue","retry_job"].includes(action)?10:50,300))return Response.json({error:"Email action limit reached. Please wait before trying again."},{status:429});
 const campus=await legacyEmailCampus(env,auth.organizationId);
 if(!campus||(auth.activeCampusId&&auth.activeCampusId!==campus)||(body?.expectedCampusId!==undefined&&body.expectedCampusId!==campus))
  return Response.json({error:"The selected campus changed. Reload the Main Campus legacy workspace first."},{status:409});
 const now=Date.now();
 if(action==="save_api_key"){
  const key=typeof body?.apiKey==="string"?body.apiKey.trim():"";
  if(!validResendKey(key))return Response.json({error:"Paste the complete Resend API key starting with re_."},{status:400});
  if(env.EMAIL_SENDER_ORGANIZATION_ID!==auth.organizationId||!emailEncryptionReady(env.EMAIL_CREDENTIAL_ENCRYPTION_KEY))return Response.json({error:"Protected email key storage is not configured for this school."},{status:409});
  const encrypted=await encryptEmailKey(key,env.EMAIL_CREDENTIAL_ENCRYPTION_KEY!,auth.organizationId);
  await env.DB.batch([
   env.DB.prepare("INSERT INTO email_provider_credentials (organization_id,encrypted_key,nonce,updated_by,updated_at) VALUES (?1,?2,?3,?4,?5) ON CONFLICT(organization_id) DO UPDATE SET encrypted_key=excluded.encrypted_key,nonce=excluded.nonce,updated_by=excluded.updated_by,updated_at=excluded.updated_at").bind(auth.organizationId,encrypted.encryptedKey,encrypted.nonce,auth.userId,now),
   env.DB.prepare("UPDATE email_connections SET status='configured',verified_at=NULL,updated_at=?2 WHERE organization_id=?1").bind(auth.organizationId,now),
   env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,outcome) VALUES (?1,?2,?3,'email.credential.save','email_connection','success')").bind(crypto.randomUUID(),auth.organizationId,auth.userId)
  ]);
  return Response.json({ok:true,message:"API key saved with encryption. Verify the sender, then send a connection test. The saved key cannot be displayed."});
 }
 if(action==="save_connection"){
  const senderName=clean(body?.senderName,120),senderEmail=clean(body?.senderEmail,254).toLowerCase(),replyToEmail=clean(body?.replyToEmail,254).toLowerCase(),dailyLimit=Math.max(1,Math.min(10000,Number(body?.dailyLimit)||500)),monthlyLimit=Math.max(1,Math.min(100000,Number(body?.monthlyLimit)||3000));
  if(!senderName||!validEmail(senderEmail)||(replyToEmail&&!validEmail(replyToEmail)))return Response.json({error:"Enter a sender name and valid sender/reply-to email addresses."},{status:400});
  await env.DB.batch([
   env.DB.prepare("INSERT INTO email_connections (id,organization_id,provider,sender_name,sender_email,reply_to_email,status,daily_limit,monthly_limit,created_by) VALUES (?1,?2,'resend',?3,?4,?5,'configured',?6,?7,?8) ON CONFLICT(organization_id) DO UPDATE SET sender_name=excluded.sender_name,sender_email=excluded.sender_email,reply_to_email=excluded.reply_to_email,status='configured',verified_at=NULL,daily_limit=excluded.daily_limit,monthly_limit=excluded.monthly_limit,updated_at=unixepoch()*1000").bind(crypto.randomUUID(),auth.organizationId,senderName,senderEmail,replyToEmail||null,dailyLimit,monthlyLimit,auth.userId),
   env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,outcome,metadata_json) VALUES (?1,?2,?3,'email.connection.configure','email_connection','success',?4)").bind(crypto.randomUUID(),auth.organizationId,auth.userId,safeMetadata({senderEmail,replyToEmail,dailyLimit,monthlyLimit})),
  ]);
  return Response.json({ok:true,message:"Email sender configuration saved. The API key remains protected in encrypted storage."});
 }
 if(action==="check_connection"){
  const connection=await env.DB.prepare("SELECT id,sender_email FROM email_connections WHERE organization_id=?1").bind(auth.organizationId).first<{id:string;sender_email:string}>();
  const apiKey=await schoolEmailApiKey(env,auth.organizationId);
  if(!connection)return Response.json({error:"Save sender settings before verification."},{status:400});
  const domain=connection.sender_email.split("@")[1];
  // Domain attestation is configured only after live provider verification. A sending-only key cannot list domains.
  const verified=senderReady({...env,EMAIL_API_KEY:apiKey||undefined},auth.organizationId,connection.sender_email);
  await env.DB.prepare("UPDATE email_connections SET status=?1,verified_at=?2,last_checked_at=?3,updated_at=?3 WHERE id=?4").bind(verified?"verified":"attention",verified?now:null,now,connection.id).run();
  if(!verified)return Response.json({error:!apiKey?"Save your Resend API key in Sender setup before verification.":"The protected sender domain and school binding are not configured. Ask the platform administrator to verify the domain in Resend and configure the runtime sender binding."},{status:400});
  return Response.json({ok:true,message:`Sender domain ${domain} verified successfully.`});
 }
 if(action==="save_template"){
  const id=clean(body?.id,80),templateKey=clean(body?.templateKey,60).toLowerCase().replace(/[^a-z0-9_]/g,"_"),purpose=clean(body?.purpose,120),category=["transactional","financial","academic","account","announcement"].includes(String(body?.category))?String(body?.category):"transactional",subject=clean(body?.subjectTemplate,200),html=clean(body?.htmlTemplate,12000),textBody=clean(body?.textTemplate,6000),enabled=body?.enabled?1:0;
  if(!templateKey||!purpose||!subject||!html||!textBody)return Response.json({error:"Complete the template key, purpose, subject, HTML and plain-text content."},{status:400});
  if(id){const result=await env.DB.prepare("UPDATE email_templates SET template_key=?1,purpose=?2,category=?3,subject_template=?4,html_template=?5,text_template=?6,enabled=?7,updated_at=?8 WHERE id=?9 AND organization_id=?10").bind(templateKey,purpose,category,subject,html,textBody,enabled,now,id,auth.organizationId).run();if(!result.meta.changes)return Response.json({error:"Email template not found."},{status:404})}
  else await env.DB.prepare("INSERT INTO email_templates (id,organization_id,template_key,purpose,category,subject_template,html_template,text_template,enabled,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)").bind(crypto.randomUUID(),auth.organizationId,templateKey,purpose,category,subject,html,textBody,enabled,auth.userId).run();
  return Response.json({ok:true,message:"Email template saved."});
 }
 if(action==="delete_template"){
  const id=clean(body?.id,80),template=await env.DB.prepare("SELECT template_key FROM email_templates WHERE id=?1 AND organization_id=?2").bind(id,auth.organizationId).first<{template_key:string}>();
  if(!template)return Response.json({error:"Email template not found."},{status:404});
  await env.DB.prepare("DELETE FROM email_templates WHERE id=?1").bind(id).run();
  return Response.json({ok:true,message:"Email template deleted."});
 }
 if(action==="save_preference"){
  const subjectType=body?.subjectType==="staff"?"staff":"guardian",subjectId=clean(body?.subjectId,80),email=clean(body?.email,254).toLowerCase(),status=body?.status==="disabled"?"disabled":"enabled",source=clean(body?.source,60)||"profile",notes=clean(body?.notes,1000);
  if(!subjectId||!validEmail(email))return Response.json({error:"Choose a recipient and enter a valid email address."},{status:400});
  const exists=subjectType==="guardian"?await env.DB.prepare(`SELECT g.id FROM guardians g WHERE g.organization_id=?1 AND g.id=?3 AND g.status='active' AND ${eligibleMainGuardian}`).bind(auth.organizationId,campus,subjectId).first():await env.DB.prepare("SELECT id FROM staff WHERE organization_id=?1 AND campus_id=?2 AND id=?3 AND status='active'").bind(auth.organizationId,campus,subjectId).first();
  if(!exists)return Response.json({error:"The selected guardian or staff record is not active."},{status:400});
  await env.DB.prepare("INSERT INTO email_recipient_preferences (id,organization_id,subject_type,subject_id,email,status,source,notes,recorded_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9) ON CONFLICT(organization_id,subject_type,subject_id) DO UPDATE SET email=excluded.email,status=excluded.status,source=excluded.source,notes=excluded.notes,recorded_by=excluded.recorded_by,updated_at=unixepoch()*1000").bind(crypto.randomUUID(),auth.organizationId,subjectType,subjectId,email,status,source,notes||null,auth.userId).run();
  return Response.json({ok:true,message:status==="enabled"?"Email delivery enabled for this recipient.":"Email delivery disabled for this recipient."});
 }
 if(action==="save_rule"){
  const event=String(body?.eventCode),enabled=body?.enabled===true?1:0,timing=body?.timing==="source_date"?"source_date":"event";
  if(!EMAIL_EVENTS.includes(event as typeof EMAIL_EVENTS[number]))return Response.json({error:"Select a valid automation rule."},{status:400});
  await seedEmailRules(env,auth.organizationId);
  await env.DB.batch([
   env.DB.prepare("UPDATE email_automation_rules SET enabled=?3,timing=?4,enabled_since=CASE WHEN ?3=1 AND enabled=0 THEN ?5 ELSE enabled_since END,updated_by=?6,updated_at=?5 WHERE organization_id=?1 AND event_code=?2").bind(auth.organizationId,event,enabled,timing,now,auth.userId),
   env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,'email.automation.configure','email_rule',?4,'success',?5)").bind(crypto.randomUUID(),auth.organizationId,auth.userId,event,safeMetadata({enabled,timing}))
  ]);return Response.json({ok:true,message:"Automation rule saved. Only new events after activation are collected; existing queued messages retain their schedule."});
 }
 if(action==="send_connection_test"){
  const apiKey=await schoolEmailApiKey(env,auth.organizationId);
  const connection=await env.DB.prepare("SELECT * FROM email_connections WHERE organization_id=?1 AND status='verified'").bind(auth.organizationId).first<Record<string,unknown>>();
  if(!connection||!senderReady({...env,EMAIL_API_KEY:apiKey||undefined},auth.organizationId,String(connection.sender_email))||!validEmail(auth.email))return Response.json({error:"Verify the protected sender connection first."},{status:400});
  const id=crypto.randomUUID(),message=composeEmail('connection_test',{school_name:auth.schoolName},{recipient_name:auth.displayName});
  await env.DB.prepare("INSERT INTO email_outbox (id,organization_id,event_code,source_id,recipient_type,recipient_id,recipient_email,subject,html_body,text_body,due_at,created_by) VALUES (?1,?2,'connection_test',?1,'administrator',?3,?4,?5,?6,?7,?8,?3)").bind(id,auth.organizationId,auth.userId,auth.email,message.subject,message.html,message.text,now).run();
  const result=await processSchoolEmail(env,auth.organizationId);return Response.json({ok:true,message:`Connection test queued for your signed-in administrator address (${auth.email}). ${result.sent} email(s) accepted by the provider.`,result});
 }
 if(action==="retry_job"){
  const id=clean(body?.id,80);
  const result=await env.DB.prepare("UPDATE email_outbox SET status='retry',next_attempt_at=0,error_message=NULL WHERE id=?1 AND organization_id=?2 AND status IN ('retry','failed') AND (first_attempt_at IS NULL OR first_attempt_at>?3) AND (campus_id=?4 OR campus_id IS NULL) AND id NOT LIKE 'campus-email:%'").bind(id,auth.organizationId,now-23*3600000,campus).run();
  if(!result.meta.changes)return Response.json({error:"This message cannot be safely retried. Delivery older than 23 hours requires provider review to avoid duplicates."},{status:409});
  return Response.json({ok:true,message:"Retry requested. Recipient eligibility is checked again before sending.",result:await processSchoolEmail(env,auth.organizationId)});
 }
 if(action==="process_queue")return Response.json({ok:true,message:"Email queue processed.",result:await processSchoolEmail(env,auth.organizationId)});

 return Response.json({error:"Invalid email action."},{status:400});
}
