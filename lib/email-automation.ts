import {schoolEmailApiKey} from './email-credentials';
import type { D1Database } from '@cloudflare/workers-types';
export type EmailEnv={DB:D1Database;EMAIL_API_KEY?:string;EMAIL_CREDENTIAL_ENCRYPTION_KEY?:string;EMAIL_SENDER_DOMAIN?:string;EMAIL_SENDER_ORGANIZATION_ID?:string;EMAIL_WEBHOOK_SECRET?:string};
export const EMAIL_EVENTS=['fee_voucher','payslip','assignment'] as const;
export type EmailEvent=typeof EMAIL_EVENTS[number];
export type EmailRow=Record<string,string|number|null>;
type Row=EmailRow;
export const escapeEmailHtml=(value:unknown)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function emailDueAt(event:EmailEvent,timing:string,source:Row,now:number){
 if(event==='assignment'){const assigned=Date.parse(String(source.assigned_on)+'T00:00:00+05:00');return Math.max(now,Number(source.available_from)||0,Number.isFinite(assigned)?assigned:0);}
 if(timing!=='source_date')return now;
 const date=String(event==='payslip'?source.pay_date:source.due_on);
 const parsed=/^\d{4}-\d{2}-\d{2}$/.test(date)?Date.parse(`${date}T09:00:00+05:00`):NaN;
 return Number.isFinite(parsed)?Math.max(now,parsed):now;
}
export function retryEmailAt(attempt:number,now:number){return now+Math.min(3600000,60000*2**Math.max(0,attempt-1));}
export function senderReady(env:EmailEnv,org:string,sender:string){return Boolean(env.EMAIL_API_KEY&&env.EMAIL_SENDER_DOMAIN&&env.EMAIL_SENDER_ORGANIZATION_ID===org&&sender.split('@')[1]?.toLowerCase()===env.EMAIL_SENDER_DOMAIN.toLowerCase());}
export function emailTransportDiagnostic(error:unknown){
 const name=error instanceof Error?error.name:'',detail=error instanceof Error?error.message.toLowerCase():'';
 const code=name==='TimeoutError'||name==='AbortError'?'EMAIL_TIMEOUT':/redirect/.test(detail)?'EMAIL_REDIRECT_MODE':/header|invalid character/.test(detail)?'EMAIL_REQUEST_FORMAT':/dns|resolve|enotfound/.test(detail)?'EMAIL_DNS':/tls|certificate|ssl/.test(detail)?'EMAIL_TLS':/d1|sqlite|constraint|bind/.test(detail)?'EMAIL_STORAGE':/illegal invocation/.test(detail)?'EMAIL_FETCH_BINDING':'EMAIL_TRANSPORT';
 const reasons:Record<string,string>={EMAIL_TIMEOUT:'The provider request timed out.',EMAIL_REDIRECT_MODE:'The runtime rejected redirect handling.',EMAIL_REQUEST_FORMAT:'The provider request format was rejected.',EMAIL_DNS:'The provider hostname could not be resolved.',EMAIL_TLS:'The secure provider connection failed.',EMAIL_STORAGE:'The delivery record could not be saved.',EMAIL_FETCH_BINDING:'The runtime could not invoke the provider request.',EMAIL_TRANSPORT:'The provider connection was interrupted.'};
 return `${reasons[code]} [${code}] Retry uses the same idempotency key.`;
}
export async function seedEmailRules(env:EmailEnv,org:string){await env.DB.batch(EMAIL_EVENTS.map(event=>env.DB.prepare('INSERT OR IGNORE INTO email_automation_rules (organization_id,event_code) VALUES (?1,?2)').bind(org,event)));}
export const sourceSql={
 fee_voucher:`SELECT f.*,trim(s.first_name||' '||coalesce(s.last_name,'')) student_name,o.name school_name FROM fee_invoices f JOIN students s ON s.id=f.student_id AND s.organization_id=f.organization_id JOIN organizations o ON o.id=f.organization_id WHERE f.organization_id=?1 AND f.status NOT IN ('void','cancelled')`,
 payslip:`SELECT i.*,p.name period_name,p.pay_date,p.approved_at,p.created_by,o.name school_name FROM payroll_items i JOIN payroll_periods p ON p.id=i.payroll_period_id AND p.organization_id=i.organization_id JOIN organizations o ON o.id=i.organization_id WHERE i.organization_id=?1 AND p.status='approved' AND i.status IN ('approved','paid')`,
 assignment:`SELECT a.*,o.name school_name FROM assignments a JOIN organizations o ON o.id=a.organization_id WHERE a.organization_id=?1 AND a.status='published' AND a.is_template=0`
};
export async function emailSource(env:EmailEnv,org:string,event:EmailEvent,id:string){const alias=event==='fee_voucher'?'f':event==='payslip'?'i':'a';return env.DB.prepare(sourceSql[event]+` AND ${alias}.id=?2`).bind(org,id).first<Row>();}
// Explicit targets override the fallback class. Every join remains tenant, campus and year scoped.
const assignmentEnrollment=`e.organization_id=a.organization_id AND e.academic_year_id=a.academic_year_id AND e.status='active' AND
 ((EXISTS(SELECT 1 FROM assignment_targets t WHERE t.organization_id=a.organization_id AND t.assignment_id=a.id) AND EXISTS(SELECT 1 FROM assignment_targets t WHERE t.organization_id=a.organization_id AND t.assignment_id=a.id AND t.campus_id=e.campus_id AND t.class_id=e.class_id AND (t.section_id IS NULL OR t.section_id=e.section_id) AND (t.student_id IS NULL OR t.student_id=e.student_id)))
 OR (NOT EXISTS(SELECT 1 FROM assignment_targets t WHERE t.organization_id=a.organization_id AND t.assignment_id=a.id) AND e.campus_id=a.campus_id AND e.class_id=a.class_id AND (a.section_id IS NULL OR a.section_id=e.section_id) AND (a.target_student_id IS NULL OR a.target_student_id=e.student_id)))`;
export async function emailRecipients(env:EmailEnv,org:string,event:EmailEvent,id:string,campus?:string,scopedPreferences=false):Promise<Row[]>{
 const table=scopedPreferences?'email_campus_preferences':'email_recipient_preferences';
 const pScope=scopedPreferences?' AND p.campus_id=?3':'';
 const scope=(column:string)=>campus?' AND '+column+'=?3':'';
 const args=campus?[org,id,campus]:[org,id];
 if(event==='payslip')return (await env.DB.prepare(`SELECT p.subject_type recipient_type,p.subject_id recipient_id,p.email recipient_email,s.first_name recipient_name FROM payroll_items i JOIN staff s ON s.id=i.staff_id AND s.organization_id=i.organization_id AND s.status='active' JOIN ${table} p ON p.organization_id=i.organization_id AND p.subject_type='staff' AND p.subject_id=s.id AND p.status='enabled'${pScope} WHERE i.organization_id=?1 AND i.id=?2${scope("i.campus_id")} AND s.campus_id=i.campus_id`).bind(...args).all<Row>()).results;
 if(event==='fee_voucher')return (await env.DB.prepare(`SELECT DISTINCT p.subject_type recipient_type,p.subject_id recipient_id,p.email recipient_email,g.first_name recipient_name FROM fee_invoices f JOIN students s ON s.id=f.student_id AND s.organization_id=f.organization_id AND s.enrollment_status='active' JOIN student_guardians sg ON sg.student_id=s.id AND sg.receives_financial=1 JOIN guardians g ON g.id=sg.guardian_id AND g.organization_id=f.organization_id AND g.status='active' JOIN ${table} p ON p.organization_id=f.organization_id AND p.subject_type='guardian' AND p.subject_id=g.id AND p.status='enabled'${pScope} WHERE f.organization_id=?1 AND f.id=?2${scope("f.campus_id")}`).bind(...args).all<Row>()).results;
 const guardians=await env.DB.prepare(`SELECT DISTINCT p.subject_type recipient_type,p.subject_id recipient_id,p.email recipient_email,g.first_name recipient_name FROM assignments a JOIN enrollments e ON ${assignmentEnrollment} JOIN students s ON s.id=e.student_id AND s.organization_id=e.organization_id AND s.enrollment_status='active' JOIN student_guardians sg ON sg.student_id=s.id AND sg.receives_academic=1 JOIN guardians g ON g.id=sg.guardian_id AND g.organization_id=a.organization_id AND g.status='active' JOIN ${table} p ON p.organization_id=a.organization_id AND p.subject_type='guardian' AND p.subject_id=g.id AND p.status='enabled'${pScope} WHERE a.organization_id=?1 AND a.id=?2${scope("e.campus_id")}`).bind(...args).all<Row>();
 const staff=await env.DB.prepare(`SELECT DISTINCT p.subject_type recipient_type,p.subject_id recipient_id,p.email recipient_email,s.first_name recipient_name FROM assignments a JOIN teacher_subject_assignments t ON t.organization_id=a.organization_id AND t.academic_year_id=a.academic_year_id AND t.subject_id=a.subject_id AND t.status='active' AND ((EXISTS(SELECT 1 FROM assignment_targets x WHERE x.organization_id=a.organization_id AND x.assignment_id=a.id) AND EXISTS(SELECT 1 FROM assignment_targets x WHERE x.organization_id=a.organization_id AND x.assignment_id=a.id AND x.campus_id=t.campus_id AND x.class_id=t.class_id AND (x.section_id IS NULL OR t.section_id IS NULL OR x.section_id=t.section_id))) OR (NOT EXISTS(SELECT 1 FROM assignment_targets x WHERE x.organization_id=a.organization_id AND x.assignment_id=a.id) AND t.campus_id=a.campus_id AND t.class_id=a.class_id AND (a.section_id IS NULL OR t.section_id IS NULL OR a.section_id=t.section_id))) JOIN staff s ON s.id=t.staff_id AND s.organization_id=t.organization_id AND s.status='active' JOIN ${table} p ON p.organization_id=a.organization_id AND p.subject_type='staff' AND p.subject_id=s.id AND p.status='enabled'${pScope} WHERE a.organization_id=?1 AND a.id=?2${scope("t.campus_id")} AND s.campus_id=t.campus_id`).bind(...args).all<Row>();
 return [...guardians.results,...staff.results];
}
export function composeEmail(event:string,source:Row,recipient:Row){
 const school=String(source.school_name||'School'),name=String(recipient.recipient_name||'School community member');
 const invitation=event==='account_invite',title=invitation?`You are invited to ${school}`:event==='fee_voucher'?`Fee voucher ${source.invoice_number}`:event==='payslip'?`Payslip ready — ${source.period_name}`:event==='assignment'?`Learning assignment — ${source.title}`:'HAZA-SMS email connection test';
 const detail=invitation?`You have been invited to access ${school} as ${String(source.role_name||'a school user')}${source.campus_name?` for ${String(source.campus_name)}`:''}. Sign in with this verified email address to accept the invitation.`:event==='fee_voucher'?'Your fee voucher is ready.':event==='payslip'?'Your approved payslip is ready.':event==='assignment'?'A published learning assignment is available for your class.':'This confirms that the school email connection is working.';
 const loginUrl=String(source.login_url||'https://thementorschools.com/login');
 // No public financial document URLs, salary amounts, student IDs or bearer links in emails.
 const action=invitation?`\nContinue with your verified email: ${loginUrl}`:'\nSign in to your school dashboard to view the complete details and print the document.';
 const text=`Dear ${name},\n\n${detail}\n${title}${action}\n\nRegards,\n${school}`;
 const actionHtml=invitation?`<p><a href="${escapeEmailHtml(loginUrl)}" style="display:inline-block;background:#145c50;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:bold">Continue with verified email</a></p>`:'<p>Sign in to your school dashboard to view the complete details and print the document.</p>';
 return {subject:`${school} — ${title}`.slice(0,200),text,html:`<div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;padding:24px;border:1px solid #cedbd8;border-radius:12px"><h1 style="color:#145c50;font-size:24px">${escapeEmailHtml(school)}</h1><p>Dear ${escapeEmailHtml(name)},</p><h2 style="font-size:19px">${escapeEmailHtml(title)}</h2><p>${escapeEmailHtml(detail)}</p>${actionHtml}<p>Regards,<br>${escapeEmailHtml(school)}</p></div>`};
}
export async function legacyEmailCampus(env:EmailEnv,org:string){
 // Never reinterpret the only *active* branch as Main when a primary campus was archived.
 const rows=(await env.DB.prepare("SELECT id,is_main,status FROM campuses WHERE organization_id=?1 ORDER BY is_main DESC,id LIMIT 2").bind(org).all<{id:string;is_main:number;status:string}>()).results;
 const primary=rows[0];
 return primary?.status==='active'&&(primary.is_main===1||rows.length===1)?primary.id:null;
}
export async function collectEmailEvents(env:EmailEnv,org:string,now=Date.now()){
 const campus=await legacyEmailCampus(env,org);
 if(!campus)return 0;
 const rules=(await env.DB.prepare('SELECT * FROM email_automation_rules WHERE organization_id=?1 AND enabled=1 AND enabled_since IS NOT NULL').bind(org).all<Row>()).results;
 let queued=0;
 for(const rule of rules){const event=rule.event_code as EmailEvent;
 const template=await env.DB.prepare('SELECT * FROM email_templates WHERE organization_id=?1 AND template_key=?2 AND enabled=1').bind(org,event).first<Row>();if(!template)continue;
 const alias=event==='fee_voucher'?'f':event==='payslip'?'i':'a',stamp=event==='fee_voucher'?'f.created_at':event==='payslip'?'p.approved_at':'a.published_at';
 const sources=await env.DB.prepare(sourceSql[event]+` AND ${stamp}>=?2 AND ${alias}.campus_id=?4 AND NOT EXISTS(SELECT 1 FROM email_automation_events x WHERE x.organization_id=?1 AND x.event_code=?3 AND x.source_id=${alias}.id) ORDER BY ${stamp},${alias}.id LIMIT 40`).bind(org,rule.enabled_since,event,campus).all<Row>();
 for(const source of sources.results){const sourceId=String(source.id),recipients=await emailRecipients(env,org,event,sourceId,campus);
 for(let start=0;start<recipients.length;start+=50){const rows=recipients.slice(start,start+50);await env.DB.batch(rows.map(recipient=>{const values={school_name:source.school_name,recipient_name:recipient.recipient_name,student_name:source.student_name,period_name:source.period_name,assignment_title:source.title,reference_number:source.invoice_number,due_date:source.due_on};
 const render=(value:unknown,html=false)=>String(value||'').replace(/{{\s*([a-z0-9_]+)\s*}}/gi,(_,key:string)=>html?escapeEmailHtml(values[key as keyof typeof values]||''):String(values[key as keyof typeof values]||''));
 const message={subject:render(template.subject_template).slice(0,200),html:render(template.html_template,true),text:render(template.text_template)};return env.DB.prepare(`INSERT OR IGNORE INTO email_outbox (id,organization_id,campus_id,event_code,source_id,recipient_type,recipient_id,recipient_email,subject,html_body,text_body,due_at,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)`).bind(crypto.randomUUID(),org,source.campus_id,event,sourceId,recipient.recipient_type,recipient.recipient_id,recipient.recipient_email,message.subject,message.html,message.text,emailDueAt(event,String(rule.timing),source,now),source.created_by)}));queued+=rows.length;}
 await env.DB.prepare('INSERT OR IGNORE INTO email_automation_events (id,organization_id,event_code,source_id) VALUES (?1,?2,?3,?4)').bind(crypto.randomUUID(),org,event,sourceId).run();
 }}return queued;
}
export async function processSchoolEmail(env:EmailEnv,org:string,now=Date.now(),send:typeof fetch=fetch){
 const campus=await legacyEmailCampus(env,org);
 if(!campus)return {queued:0,sent:0,blocked:'No primary campus is available.'};
 const connection=await env.DB.prepare("SELECT * FROM email_connections WHERE organization_id=?1 AND status='verified'").bind(org).first<Row>();
 const apiKey=await schoolEmailApiKey(env,org);
 if(!connection||!senderReady({...env,EMAIL_API_KEY:apiKey||undefined},org,String(connection.sender_email)))return {queued:0,sent:0,blocked:'Sender connection is not ready.'};
 const token=crypto.randomUUID();
 const lock=await env.DB.prepare('INSERT INTO email_dispatch_locks (organization_id,token,expires_at) VALUES (?1,?2,?3) ON CONFLICT(organization_id) DO UPDATE SET token=excluded.token,expires_at=excluded.expires_at WHERE email_dispatch_locks.expires_at<?4').bind(org,token,now+300000,now).run();
 if(!lock.meta.changes)return {queued:0,sent:0,blocked:'Another dispatcher is running.'};
 let queued=0,sent=0;const started=Date.now();
 try{
 queued=await collectEmailEvents(env,org,now);
 // A lost response may have been accepted. Same idempotency key is safe for 24h only.
 await env.DB.prepare("UPDATE email_outbox SET status=CASE WHEN first_attempt_at<?2 THEN 'review' ELSE 'retry' END,error_message='Interrupted delivery; checking with the same idempotency key.',updated_at=?3 WHERE organization_id=?1 AND status='sending' AND updated_at<?4 AND (campus_id=?5 OR campus_id IS NULL) AND id NOT LIKE 'campus-email:%'").bind(org,now-23*3600000,now,now-300000,campus).run();
 const jobs=(await env.DB.prepare("SELECT * FROM email_outbox WHERE organization_id=?1 AND status IN ('ready','retry') AND due_at<=?2 AND next_attempt_at<=?2 AND (campus_id=?3 OR campus_id IS NULL) AND id NOT LIKE 'campus-email:%' ORDER BY due_at,created_at LIMIT 20").bind(org,now,campus).all<Row>()).results;
 for(const job of jobs){
 if(Date.now()-started>20000)break;
 const fresh=await env.DB.prepare('UPDATE email_dispatch_locks SET expires_at=?3 WHERE organization_id=?1 AND token=?2').bind(org,token,Date.now()+300000).run();if(!fresh.meta.changes)break;
 if(job.event_code==='account_invite'){
 const pending=await env.DB.prepare(`SELECT 1 FROM organization_memberships om JOIN users u ON u.id=om.user_id
   WHERE om.id=?1 AND om.organization_id=?2 AND om.status='invited' AND lower(u.email)=lower(?3)`).bind(job.source_id,org,job.recipient_email).first();
 if(!pending){await env.DB.prepare("UPDATE email_outbox SET status='suppressed',error_message='The invitation is no longer pending for this email address.',updated_at=?2 WHERE id=?1").bind(job.id,now).run();continue;}
 }else if(job.event_code!=='connection_test'){
 const rule=await env.DB.prepare('SELECT enabled FROM email_automation_rules WHERE organization_id=?1 AND event_code=?2').bind(org,job.event_code).first<Row>();if(!rule?.enabled)continue;
 const template=await env.DB.prepare('SELECT id FROM email_templates WHERE organization_id=?1 AND template_key=?2 AND enabled=1').bind(org,job.event_code).first();if(!template)continue;
 const source=await emailSource(env,org,job.event_code as EmailEvent,String(job.source_id)),recipients=source?.campus_id===campus?await emailRecipients(env,org,job.event_code as EmailEvent,String(job.source_id),campus):[];
 if(source&&job.event_code==='assignment'&&emailDueAt('assignment','event',source,now)>now){await env.DB.prepare('UPDATE email_outbox SET due_at=?2 WHERE id=?1').bind(job.id,emailDueAt('assignment','event',source,now)).run();continue;}
 if(!source||!recipients.some(r=>r.recipient_type===job.recipient_type&&r.recipient_id===job.recipient_id&&r.recipient_email===job.recipient_email)){
 await env.DB.prepare("UPDATE email_outbox SET status='suppressed',error_message='Recipient, preference or published source is no longer eligible.',updated_at=?2 WHERE id=?1").bind(job.id,now).run();continue;}
 }else{const user=await env.DB.prepare("SELECT id FROM users WHERE id=?1 AND lower(email)=lower(?2) AND status='active'").bind(job.recipient_id,job.recipient_email).first();if(!user)continue;}
 if(job.first_attempt_at&&Number(job.first_attempt_at)<now-23*3600000){await env.DB.prepare("UPDATE email_outbox SET status='review',error_message='Delivery outcome needs manual review; automatic resend stopped after 23 hours.' WHERE id=?1").bind(job.id).run();continue;}
 const day=Date.parse(new Date(now+5*3600000).toISOString().slice(0,10)+'T00:00:00+05:00'),month=Date.parse(new Date(now+5*3600000).toISOString().slice(0,7)+'-01T00:00:00+05:00');
 const counts=await env.DB.prepare("SELECT sum(CASE WHEN created_at>=?2 THEN 1 ELSE 0 END) daily,count(*) monthly FROM email_message_logs WHERE organization_id=?1 AND status IN ('sent','delivered','bounced','complained') AND created_at>=?3").bind(org,day,month).first<{daily:number;monthly:number}>();
 if(Number(counts?.daily||0)>=Number(connection.daily_limit)||Number(counts?.monthly||0)>=Number(connection.monthly_limit))break;
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(job.recipient_email))){await env.DB.prepare("UPDATE email_outbox SET status='failed',error_message='Invalid recipient email address.' WHERE id=?1").bind(job.id).run();continue;}
 const claim=await env.DB.prepare("UPDATE email_outbox SET status='sending',attempts=attempts+1,first_attempt_at=coalesce(first_attempt_at,?2),updated_at=?2 WHERE id=?1 AND status IN ('ready','retry')").bind(job.id,now).run();if(!claim.meta.changes)continue;
 try{if(send===fetch)await new Promise(resolve=>setTimeout(resolve,550));const response=await send('https://api.resend.com/emails',{method:'POST',redirect:'manual',headers:{authorization:`Bearer ${apiKey}`,'content-type':'application/json','idempotency-key':`sms-email-${job.id}`},body:JSON.stringify({from:`${connection.sender_name} <${connection.sender_email}>`,to:[job.recipient_email],reply_to:connection.reply_to_email||undefined,subject:job.subject,html:job.html_body,text:job.text_body}),signal:AbortSignal.timeout(8000)});
 const result=await response.json().catch(()=>({})) as {id?:string;message?:string};
 if(!response.ok||!result.id){const transient=response.ok||response.status===429||response.status>=500;await env.DB.prepare('UPDATE email_outbox SET status=?2,error_message=?3,next_attempt_at=?4,updated_at=?5 WHERE id=?1').bind(job.id,transient?'retry':'failed',String(result.message||`Provider response ${response.status}`).slice(0,400),retryEmailAt(Number(job.attempts)+1,now),now).run();continue;}
 await env.DB.batch([
 env.DB.prepare("UPDATE email_outbox SET status='sent',provider_message_id=?2,error_message=NULL,updated_at=?3 WHERE id=?1").bind(job.id,result.id,now),
 env.DB.prepare("INSERT OR IGNORE INTO email_message_logs (id,organization_id,campus_id,recipient_type,recipient_id,recipient_email,subject,provider_message_id,status,attempt_count,payload_json,sent_by,sent_at,created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,'sent',?9,?10,?11,?12,?12)").bind(job.id,org,job.campus_id,job.recipient_type,job.recipient_id,job.recipient_email,job.subject,result.id,Number(job.attempts)+1,JSON.stringify({eventCode:job.event_code,sourceId:job.source_id}),job.created_by,now)
 ]);sent++;
 }catch(error){await env.DB.prepare("UPDATE email_outbox SET status='retry',error_message=?4,next_attempt_at=?2,updated_at=?3 WHERE id=?1").bind(job.id,retryEmailAt(Number(job.attempts)+1,now),now,emailTransportDiagnostic(error)).run();}
 }
 await env.DB.prepare('UPDATE email_automation_rules SET updated_at=updated_at WHERE organization_id=?1').bind(org).run();
 return {queued,sent,blocked:null};
 }finally{await env.DB.prepare('DELETE FROM email_dispatch_locks WHERE organization_id=?1 AND token=?2').bind(org,token).run();}
}
