import {env} from 'cloudflare:workers';
import {authorize} from '../../../../../lib/authorization';
import {resolveCampusCommunication} from '../../../../../lib/campus-communications';
import {enforceRateLimit,requireSameOrigin} from '../../../../../lib/security';
import {campusEmailConnection,campusEmailStorageReady,ensureCampusEmailSchema,openCampusEmailSecret,scopedEmailJobId,sealCampusEmailSecret} from '../../../../../lib/email-campus-storage';
import {composeEmail,EMAIL_EVENTS,type EmailEvent} from '../../../../../lib/email-automation';
import {processCampusEmail,resolveCampusEmailSender} from '../../../../../lib/email-campus-dispatch';
import {validResendKey} from '../../../../../lib/email-credentials';
export const dynamic='force-dynamic';
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'cache-control':'private, no-store'}});
const fail=(error:string,status=400)=>reply({error},status);
const clean=(value:unknown,max=1000)=>typeof value==='string'?value.trim().slice(0,max):'';
const validAddress=(value:string)=>/^[^\s@<>,]+@(?:[a-z0-9-]+\.)+[a-z0-9-]+$/i.test(value)&&!/[\r\n]/.test(value);
const eligibleTestAddress=(value:string)=>validAddress(value)&&!value.toLowerCase().endsWith('.invalid');
const senderFields='id,sender_name,sender_email,reply_to_email,status,daily_limit,monthly_limit,verified_at,last_checked_at';
const starters=[
 ['fee_voucher','Fee voucher','financial','Fee voucher ready for {{student_name}}','<p>The fee voucher is ready. Sign in to HAZA-SMS to view it.</p>','The fee voucher is ready. Sign in to HAZA-SMS to view it.'],
 ['payslip','Approved payslip','financial','Payslip ready: {{period_name}}','<p>Sign in to HAZA-SMS to view your approved payslip.</p>','Sign in to HAZA-SMS to view your approved payslip.'],
 ['assignment','Published assignment','academic','Learning assignment: {{assignment_title}}','<p>A learning assignment is available. Sign in to HAZA-SMS for details.</p>','A learning assignment is available. Sign in to HAZA-SMS for details.'],
] as const;
const guardians=`FROM guardians g JOIN student_guardians sg ON sg.guardian_id=g.id JOIN students s ON s.id=sg.student_id AND s.organization_id=g.organization_id AND s.enrollment_status='active'
 JOIN enrollments e ON e.student_id=s.id AND e.organization_id=g.organization_id AND e.campus_id=?2 AND e.status='active'
 WHERE g.organization_id=?1 AND g.status='active' AND (sg.receives_academic=1 OR sg.receives_financial=1)`;
const staff="FROM staff WHERE organization_id=?1 AND campus_id=?2 AND status='active'";
async function seed(org:string,campus:string){
 await env.DB.batch([
 ...starters.map(entry=>env.DB.prepare('INSERT OR IGNORE INTO email_campus_templates (id,organization_id,campus_id,template_key,purpose,category,subject_template,html_template,text_template) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)').bind(crypto.randomUUID(),org,campus,...entry)),
 ...EMAIL_EVENTS.map(event=>env.DB.prepare('INSERT OR IGNORE INTO email_campus_rules (organization_id,campus_id,event_code) VALUES (?1,?2,?3)').bind(org,campus,event))
 ]);
}
const audit=(org:string,campus:string,actor:string,action:string)=>env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,outcome) VALUES (?1,?2,?3,?4,?5,'email_connection','success')").bind(crypto.randomUUID(),org,campus,actor,action);
export async function GET(request:Request){
 const auth=await authorize("communications.view"),scope=resolveCampusCommunication(auth,'email');
 if(!auth||!scope)return fail('Campus email access is required.',403);
 const org=auth.organizationId,campus=scope.campusId;
 await ensureCampusEmailSchema(env);
 if(scope.canManage)await seed(org,campus);
 const [meta,connection,templates,preferences,guardianRows,staffRows,messages,rules,outbox]=await Promise.all([
 campusEmailConnection(env,org,campus),
 env.DB.prepare(`SELECT ${senderFields} FROM email_campus_connections WHERE organization_id=?1 AND campus_id=?2`).bind(org,campus).first(),
 env.DB.prepare("SELECT * FROM email_campus_templates WHERE organization_id=?1 AND campus_id=?2 ORDER BY enabled DESC,purpose").bind(org,campus).all(),
 env.DB.prepare(`SELECT p.* FROM email_campus_preferences p WHERE p.organization_id=?1 AND p.campus_id=?2 AND
   ((p.subject_type='guardian' AND p.subject_id IN (SELECT g.id ${guardians})) OR (p.subject_type='staff' AND p.subject_id IN (SELECT id ${staff})))
   ORDER BY p.updated_at DESC LIMIT 500`).bind(org,campus).all(),
 env.DB.prepare(`SELECT g.id,'guardian' subject_type,trim(g.first_name||' '||coalesce(g.last_name,'')) name,coalesce(g.email,'') email,
  g.preferred_language detail,count(DISTINCT s.id) linked_count ${guardians} GROUP BY g.id ORDER BY g.first_name,g.last_name LIMIT 500`).bind(org,campus).all(),
 env.DB.prepare(`SELECT id,'staff' subject_type,trim(first_name||' '||coalesce(last_name,'')) name,coalesce(email,'') email,designation detail,0 linked_count ${staff} ORDER BY first_name,last_name LIMIT 500`).bind(org,campus).all(),
 env.DB.prepare("SELECT id,recipient_email,subject,recipient_type,status,created_at,error_message FROM email_message_logs WHERE organization_id=?1 AND campus_id=?2 AND id LIKE 'campus-email:%' ORDER BY created_at DESC LIMIT 100").bind(org,campus).all(),
 env.DB.prepare("SELECT * FROM email_campus_rules WHERE organization_id=?1 AND campus_id=?2 ORDER BY event_code").bind(org,campus).all(),
 env.DB.prepare("SELECT id,event_code,recipient_email,subject,due_at,status,attempts,error_message,created_at FROM email_outbox WHERE organization_id=?1 AND campus_id=?2 AND id LIKE 'campus-email:%' ORDER BY created_at DESC LIMIT 100").bind(org,campus).all(),
 ]);
 const secretConfigured=Boolean(meta&&await openCampusEmailSecret(env,org,campus,'resend',meta.encrypted_key,meta.key_nonce));
 const webhookConfigured=Boolean(meta&&await openCampusEmailSecret(env,org,campus,'webhook',meta.encrypted_webhook,meta.webhook_nonce));
 const webhookUrl=meta?.id?new URL('/api/communications/email/webhook?connection='+encodeURIComponent(meta.id),request.url).toString():null;
 return reply({campusId:campus,campusName:scope.campusName,scoped:true,legacyAvailable:scope.legacyWorkspace,canManage:scope.canManage,canSend:scope.canSend,
 canSelfTest:eligibleTestAddress(auth.email),canSaveApiKey:scope.canManage&&campusEmailStorageReady(env),connection,templates:templates.results,preferences:preferences.results,
 contacts:[...guardianRows.results,...staffRows.results],messages:messages.results,rules:rules.results,outbox:outbox.results,webhookConfigured,webhookUrl,
 senderAuthorized:secretConfigured&&meta?.status==='verified',secretConfigured});
}
const limit=(value:unknown,fallback:number,max:number)=>Number.isInteger(Number(value))&&Number(value)>0?Math.min(Number(value),max):fallback;
export async function POST(request:Request){
 const origin=requireSameOrigin(request);if(origin)return origin;
 const auth=await authorize('communications.view'),scope=resolveCampusCommunication(auth,'email');
 if(!auth||!scope)return fail('Campus email access is required.',403);
 const b=await request.json().catch(()=>null) as Record<string,unknown>|null,action=clean(b?.action,50),sending=['send_connection_test','process_queue','retry','retry_job'].includes(action);
 if(b?.expectedCampusId!==scope.campusId)return fail('The selected campus changed. Reload this panel before continuing.',409);
 if(sending?!scope.canSend:!scope.canManage)return fail('You cannot perform this campus email action.',403);
 if(!await enforceRateLimit(auth,`email.campus.${action}`,sending?8:30,300))return fail('Campus email action limit reached. Try again later.',429);
 const org=auth.organizationId,campus=scope.campusId,now=Date.now();
 await ensureCampusEmailSchema(env);
 if(action==='save_connection'){
  const sender=clean(b?.senderEmail,254).toLowerCase(),name=clean(b?.senderName,120),replyTo=clean(b?.replyToEmail,254).toLowerCase();
  if(!name||/[<>\r\n]/.test(name)||!validAddress(sender)||(replyTo&&!validAddress(replyTo)))return fail('Enter a sender name and valid sender / reply-to addresses.');
  const day=limit(b?.dailyLimit,500,10000),month=limit(b?.monthlyLimit,3000,100000);
  await env.DB.batch([
   env.DB.prepare(`INSERT INTO email_campus_connections(id,organization_id,campus_id,sender_name,sender_email,reply_to_email,daily_limit,monthly_limit)
    VALUES (?1,?2,?3,?4,?5,?6,?7,?8) ON CONFLICT(organization_id,campus_id) DO UPDATE SET sender_name=excluded.sender_name,sender_email=excluded.sender_email,
    reply_to_email=excluded.reply_to_email,daily_limit=excluded.daily_limit,monthly_limit=excluded.monthly_limit,status='configured',verified_at=NULL,revision=revision+1`).bind(crypto.randomUUID(),org,campus,name,sender,replyTo||null,day,month),
   audit(org,campus,auth.userId,'email.campus.sender.configure')
  ]);return reply({ok:true,message:'Campus sender settings saved. Verify the sender domain before sending.'});
 }
 if(action==='save_api_key'||action==='save_webhook_secret'){
  const kind=action==='save_api_key'?'resend':'webhook',value=clean(kind==='resend'?b?.apiKey:b?.webhookSecret,500);
  if(kind==='resend'?!validResendKey(value):!/^whsec_[A-Za-z0-9+/=_-]{12,400}$/.test(value))return fail(kind==='resend'?'Enter a complete Resend API key.':'Enter the Resend webhook signing secret starting with whsec_.');
  if(!campusEmailStorageReady(env))return fail('Protected campus credential storage must be enabled by the platform administrator.',409);
  const {ciphertext,nonce}=await sealCampusEmailSecret(env,org,campus,kind,value);
  const fields=kind==='resend'?['encrypted_key','key_nonce']:['encrypted_webhook','webhook_nonce'];
  const reset=kind==='resend'?",status='configured',verified_at=NULL,revision=revision+1":"";
  await env.DB.batch([
   env.DB.prepare(`INSERT INTO email_campus_connections(id,organization_id,campus_id,${fields[0]},${fields[1]}) VALUES (?1,?2,?3,?4,?5)
     ON CONFLICT(organization_id,campus_id) DO UPDATE SET ${fields[0]}=excluded.${fields[0]},${fields[1]}=excluded.${fields[1]}${reset}`).bind(crypto.randomUUID(),org,campus,ciphertext,nonce),
   audit(org,campus,auth.userId,kind==='resend'?'email.campus.key.save':'email.campus.webhook.save')
  ]);return reply({ok:true,message:'Campus credential saved encrypted. It cannot be displayed.'});
 }
 if(action==='check_connection'){
  const connection=await campusEmailConnection(env,org,campus);
  if(!connection?.sender_email)return fail('Save campus sender settings before verification.');
  const apiKey=await openCampusEmailSecret(env,org,campus,'resend',connection.encrypted_key,connection.key_nonce);
  if(!validResendKey(apiKey))return fail('Save the protected Resend API key first.');
  const temporary=clean(b?.verificationKey,220);
  if(temporary&&!validResendKey(temporary))return fail('Enter a complete temporary Resend verification key.');
  const domain=connection.sender_email.split('@')[1].toLowerCase();
  let verified=false;
  try{
   // Server-to-server provider verification. Never follow redirects or accept a caller-supplied endpoint.
   const response=await fetch('https://api.resend.com/domains?limit=100',{headers:{authorization:`Bearer ${temporary||apiKey}`},redirect:'manual',signal:AbortSignal.timeout(8000)});
   const payload=await response.json().catch(()=>({})) as {data?:{name?:string;status?:string;capabilities?:{sending?:string}}[]};
   verified=Boolean(response.ok&&Array.isArray(payload.data)&&payload.data.some(d=>d.name?.toLowerCase()===domain&&d.status==='verified'&&d.capabilities?.sending!=='disabled'));
  }catch{return fail('Resend could not be reached. Try again without changing the key.',502);}
  const result=await env.DB.prepare("UPDATE email_campus_connections SET status=?3,verified_at=?4,last_checked_at=?5 WHERE organization_id=?1 AND campus_id=?2 AND revision=?6").bind(org,campus,verified?'verified':'attention',verified?now:null,now,connection.revision).run();
  if(!result.meta.changes)return fail('Sender settings changed while verifying. Refresh and verify again.',409);
  if(!verified)return fail('Resend did not confirm that this exact sender domain is verified for sending. Check the domain and use a key that can list domains.');
  return reply({ok:true,message:`Campus sender domain ${domain} verified by Resend. No test email was sent.`});
 }
 if(action==='save_template'){
  const id=clean(b?.id,80),key=clean(b?.templateKey,60).toLowerCase().replace(/[^a-z0-9_]/g,'_'),purpose=clean(b?.purpose,120),category=clean(b?.category,25),subject=clean(b?.subjectTemplate,200),html=clean(b?.htmlTemplate,12000),body=clean(b?.textTemplate,6000);
  if(!key||!purpose||!subject||!html||!body||!['transactional','financial','academic','account','announcement'].includes(category))return fail('Complete the campus email template.');
  try{
   if(id){const result=await env.DB.prepare('UPDATE email_campus_templates SET template_key=?4,purpose=?5,category=?6,subject_template=?7,html_template=?8,text_template=?9,enabled=?10,updated_at=?11 WHERE organization_id=?1 AND campus_id=?2 AND id=?3').bind(org,campus,id,key,purpose,category,subject,html,body,b?.enabled?1:0,now).run();if(!result.meta.changes)return fail('Campus template not found.',404);}
   else await env.DB.prepare('INSERT INTO email_campus_templates (organization_id,campus_id,id,template_key,purpose,category,subject_template,html_template,text_template,enabled,updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)').bind(org,campus,crypto.randomUUID(),key,purpose,category,subject,html,body,b?.enabled?1:0,now).run();
  }catch{return fail('This template key must be unique in the selected campus.',409);}
  return reply({ok:true,message:'Campus email template saved.'});
 }
 if(action==='delete_template'){
  const result=await env.DB.prepare("DELETE FROM email_campus_templates WHERE organization_id=?1 AND campus_id=?2 AND id=?3 AND template_key NOT IN ('fee_voucher','payslip','assignment')").bind(org,campus,clean(b?.id,80)).run();
  return result.meta.changes?reply({ok:true,message:'Campus template deleted.'}):fail('Template not found or required for automation. Disable built-in templates instead.',404);
 }
 if(action==='save_preference'){
  const type=b?.subjectType==='staff'?'staff':b?.subjectType==='guardian'?'guardian':null,id=clean(b?.subjectId,80),address=clean(b?.email,254).toLowerCase(),status=b?.status==='disabled'?'disabled':'enabled';
  if(!type||!id||!validAddress(address))return fail('Choose an active campus recipient and enter a valid email address.');
  const permitTest=b?.testAllowed===true;
  if(permitTest&&(type!=='staff'||status!=='enabled'))return fail('An enabled staff profile is required for test consent.');
  if(permitTest&&!await env.DB.prepare(`SELECT 1 ${staff} AND id=?3 AND lower(email)=?4`).bind(org,campus,id,address).first())
   return fail('Test consent can only use the staff member’s email from their active campus profile.');
  const query=type==='staff'?`SELECT 1 ${staff} AND id=?3`:`SELECT 1 ${guardians} AND g.id=?3`;
  if(!await env.DB.prepare(query).bind(org,campus,id).first())return fail('The contact is not available in this campus.',404);
  await env.DB.prepare(`INSERT INTO email_campus_preferences(id,organization_id,campus_id,subject_type,subject_id,email,status,source,notes,test_allowed,recorded_by,updated_at)
   VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12) ON CONFLICT(organization_id,campus_id,subject_type,subject_id) DO UPDATE SET email=excluded.email,
   status=excluded.status,source=excluded.source,notes=excluded.notes,test_allowed=excluded.test_allowed,recorded_by=excluded.recorded_by,updated_at=excluded.updated_at`).bind(crypto.randomUUID(),org,campus,type,id,address,status,clean(b?.source,60)||'profile',clean(b?.notes,1000)||null,permitTest?1:0,auth.userId,now).run();
  return reply({ok:true,message:'Campus recipient preference saved.'});
 }
 if(action==='save_rule'){
  const event=String(b?.eventCode) as EmailEvent,enabled=b?.enabled===true?1:0,timing=b?.timing==='source_date'?'source_date':'event';
  if(!EMAIL_EVENTS.includes(event))return fail('Select a valid campus automation rule.');
  if(enabled&&scope.isMain&&await env.DB.prepare('SELECT 1 FROM email_automation_rules WHERE organization_id=?1 AND event_code=?2 AND enabled=1').bind(org,event).first())
   return fail('Disable the corresponding legacy automatic rule first to avoid duplicate Main Campus emails.',409);
  if(enabled&&!await resolveCampusEmailSender(env,org,campus))return fail('Verify the campus sender before enabling automated email.',409);
  await seed(org,campus);
  await env.DB.batch([env.DB.prepare('UPDATE email_campus_rules SET enabled=?4,timing=?5,enabled_since=CASE WHEN ?4=1 AND enabled=0 THEN ?6 ELSE enabled_since END,updated_by=?7,updated_at=?6 WHERE organization_id=?1 AND campus_id=?2 AND event_code=?3').bind(org,campus,event,enabled,timing,now,auth.userId),audit(org,campus,auth.userId,'email.campus.rule.configure')]);
  return reply({ok:true,message:'Campus rule saved. It applies only to eligible new records in this campus.'});
 }
 if(action==='send_connection_test'){
  const staffId=clean(b?.testStaffId,80);
  const opted=staffId?await env.DB.prepare(`SELECT p.email,s.first_name name FROM email_campus_preferences p JOIN staff s ON s.id=p.subject_id AND s.organization_id=p.organization_id AND s.campus_id=p.campus_id AND s.status='active'
    WHERE p.organization_id=?1 AND p.campus_id=?2 AND p.subject_type='staff' AND p.subject_id=?3 AND p.status='enabled' AND p.test_allowed=1 AND lower(s.email)=lower(p.email)`)
    .bind(org,campus,staffId).first<{email:string;name:string}>():null;
  const address=staffId?opted?.email:auth.email;
  if(!address||!eligibleTestAddress(address))return fail('Select a consenting active campus staff member with a deliverable profile email, or use your own verified administrator email.',409);
  if(!await resolveCampusEmailSender(env,org,campus))return fail('Verify the campus sender first.',409);
  const id=scopedEmailJobId(),message=composeEmail('connection_test',{school_name:`${auth.schoolName} · ${scope.campusName}`},{recipient_name:opted?.name??auth.displayName});
  await env.DB.prepare("INSERT INTO email_outbox (id,organization_id,campus_id,event_code,source_id,recipient_type,recipient_id,recipient_email,subject,html_body,text_body,due_at,created_by) VALUES (?1,?2,?3,'connection_test',?1,?4,?5,?6,?7,?8,?9,?10,?11)").bind(id,org,campus,staffId?'staff_test':'administrator',staffId||auth.userId,address,message.subject,message.html,message.text,now,auth.userId).run();
  const result=await processCampusEmail(env,org,campus,now,fetch,id);
  return reply({ok:true,message:result.sent?'Resend accepted the campus test email.':'Campus test queued; review its delivery status before trying again.',result});
 }
 if(action==='retry_job'||action==='retry'){
  const id=clean(b?.id,100);
  const result=await env.DB.prepare("UPDATE email_outbox SET status='retry',next_attempt_at=0,error_message=NULL WHERE organization_id=?1 AND campus_id=?2 AND id=?3 AND id LIKE 'campus-email:%' AND status IN ('retry','failed') AND (first_attempt_at IS NULL OR first_attempt_at>?4)").bind(org,campus,id,now-23*3600000).run();
  if(!result.meta.changes)return fail('No eligible campus email to retry.',409);
  const dispatched=await processCampusEmail(env,org,campus,now,fetch,id);
  return dispatched.blocked?fail(dispatched.blocked,409):reply({ok:true,message:'Campus retry processed; review delivery.',result:dispatched});
 }
 if(action==='process_queue'){
  const result=await processCampusEmail(env,org,campus,now);
  return result.blocked?fail(result.blocked,409):reply({ok:true,message:'Campus email queue processed.',result});
 }
 return fail('Invalid campus email action.');
}
