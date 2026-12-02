import {campusEmailConnection,ensureCampusEmailSchema,openCampusEmailSecret,scopedEmailJobId} from './email-campus-storage';
import {emailDueAt,emailRecipients,emailSource,emailTransportDiagnostic,escapeEmailHtml,legacyEmailCampus,processSchoolEmail,retryEmailAt,sourceSql,type EmailEnv,type EmailEvent,type EmailRow} from './email-automation';
import {validResendKey,schoolEmailApiKey} from './email-credentials';

export type CampusEmailEnv=EmailEnv & {CAMPUS_COMMUNICATION_CREDENTIAL_KEY?:string};
async function usesLegacyRule(env:CampusEmailEnv,org:string,campus:string,event:EmailEvent){
 return campus===await legacyEmailCampus(env,org)&&Boolean(await env.DB.prepare("SELECT 1 FROM email_automation_rules WHERE organization_id=?1 AND event_code=?2 AND enabled=1").bind(org,event).first());
}
type Result={queued:number;sent:number;blocked?:string};
const sourceCampus=(event:EmailEvent,alias:string,marker:string)=>event==='assignment'
 ? `(${alias}.campus_id=${marker} OR EXISTS (SELECT 1 FROM assignment_targets t WHERE t.organization_id=${alias}.organization_id AND t.assignment_id=${alias}.id AND t.campus_id=${marker}))`
 : `${alias}.campus_id=${marker}`;

export async function resolveCampusEmailSender(env:CampusEmailEnv,org:string,campusId:string|null){
 if(!campusId){
  const connection=await env.DB.prepare("SELECT * FROM email_connections WHERE organization_id=?1 AND status='verified'").bind(org).first<EmailRow>();
  const apiKey=await schoolEmailApiKey(env,org);
  const domain=String(connection?.sender_email??'').split('@')[1]?.toLowerCase();
  return connection&&apiKey&&env.EMAIL_SENDER_ORGANIZATION_ID===org&&domain&&domain===env.EMAIL_SENDER_DOMAIN?.toLowerCase()?{connection,apiKey}:null;
 }
 const connection=await campusEmailConnection(env,org,campusId);
 if(!connection||connection.status!=='verified'||!connection.sender_email||!connection.sender_name)return null;
 const apiKey=await openCampusEmailSecret(env,org,campusId,'resend',connection.encrypted_key,connection.key_nonce);
 return validResendKey(apiKey)?{connection:{id:connection.id,sender_name:connection.sender_name,sender_email:connection.sender_email,reply_to_email:connection.reply_to_email,daily_limit:connection.daily_limit,monthly_limit:connection.monthly_limit,revision:connection.revision},apiKey}:null;
}

export async function collectCampusEmailEvents(env:CampusEmailEnv,org:string,campus:string,now:number){
 const rules=(await env.DB.prepare("SELECT * FROM email_campus_rules WHERE organization_id=?1 AND campus_id=?2 AND enabled=1 AND enabled_since IS NOT NULL").bind(org,campus).all<EmailRow>()).results;
 let queued=0;
 for(const rule of rules){
  const event=rule.event_code as EmailEvent;if(!Object.hasOwn(sourceSql,event)||await usesLegacyRule(env,org,campus,event))continue;
  const template=await env.DB.prepare("SELECT * FROM email_campus_templates WHERE organization_id=?1 AND campus_id=?2 AND template_key=?3 AND enabled=1").bind(org,campus,event).first<EmailRow>();if(!template)continue;
  const alias=event==='fee_voucher'?'f':event==='payslip'?'i':'a',stamp=event==='fee_voucher'?'f.created_at':event==='payslip'?'p.approved_at':'a.published_at';
  const sources=(await env.DB.prepare(sourceSql[event]+` AND ${stamp}>=?2 AND ${sourceCampus(event,alias,'?4')} AND NOT EXISTS(SELECT 1 FROM email_campus_events x WHERE x.organization_id=?1 AND x.event_code=?3 AND x.source_id=${alias}.id AND x.campus_id=?4) ORDER BY ${stamp},${alias}.id LIMIT 40`).bind(org,rule.enabled_since,event,campus).all<EmailRow>()).results;
  for(const source of sources){
   const sourceId=String(source.id),recipients=await emailRecipients(env,org,event,sourceId,campus,true);
   for(let start=0;start<recipients.length;start+=50){
    const rows=recipients.slice(start,start+50),result=await env.DB.batch(rows.map(recipient=>{
     const values={school_name:source.school_name,recipient_name:recipient.recipient_name,student_name:source.student_name,period_name:source.period_name,assignment_title:source.title,reference_number:source.invoice_number,due_date:source.due_on};
     const render=(value:unknown,html=false)=>String(value||'').replace(/{{\s*([a-z0-9_]+)\s*}}/gi,(_,key:string)=>html?escapeEmailHtml(values[key as keyof typeof values]||''):String(values[key as keyof typeof values]||''));
     return env.DB.prepare(`INSERT OR IGNORE INTO email_outbox (id,organization_id,campus_id,event_code,source_id,recipient_type,recipient_id,recipient_email,subject,html_body,text_body,due_at,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)`)
      .bind(scopedEmailJobId(),org,campus,event,sourceId,recipient.recipient_type,recipient.recipient_id,recipient.recipient_email,render(template.subject_template).slice(0,200),render(template.html_template,true),render(template.text_template),emailDueAt(event,String(rule.timing),source,now),source.created_by);
    }));queued+=result.reduce((count,item)=>count+(item.meta.changes||0),0);
   }
   await env.DB.prepare("INSERT OR IGNORE INTO email_campus_events (organization_id,campus_id,event_code,source_id) VALUES (?1,?2,?3,?4)").bind(org,campus,event,sourceId).run();
  }
 }
 return queued;
}

const ownJob="organization_id=?1 AND campus_id=?2 AND id LIKE 'campus-email:%'";
export async function processCampusEmail(env:CampusEmailEnv,org:string,campus:string,now=Date.now(),send:typeof fetch=fetch,onlyId?:string):Promise<Result>{
 const sender=await resolveCampusEmailSender(env,org,campus);
 if(!sender)return {queued:0,sent:0,blocked:'This campus has no verified sender connection.'};
 const {connection,apiKey}=sender;
 const token=crypto.randomUUID();
 const lock=await env.DB.prepare("INSERT INTO email_campus_locks (organization_id,campus_id,token,expires_at) VALUES (?1,?2,?3,?4) ON CONFLICT(organization_id,campus_id) DO UPDATE SET token=excluded.token,expires_at=excluded.expires_at WHERE email_campus_locks.expires_at<?5").bind(org,campus,token,now+300000,now).run();
 if(!lock.meta.changes)return {queued:0,sent:0,blocked:'Another dispatcher is running for this campus.'};
 let queued=0,sent=0;const started=Date.now();
 try{
  if(!onlyId)queued=await collectCampusEmailEvents(env,org,campus,now);
  await env.DB.prepare(`UPDATE email_outbox SET status=CASE WHEN first_attempt_at<?3 THEN 'review' ELSE 'retry' END,error_message='Interrupted delivery; using the same idempotency key.',updated_at=?4 WHERE ${ownJob} AND status='sending' AND updated_at<?5 AND (?6 IS NULL OR id=?6)`).bind(org,campus,now-23*3600000,now,now-300000,onlyId??null).run();
  const jobs=(await env.DB.prepare(`SELECT * FROM email_outbox WHERE ${ownJob} AND status IN ('ready','retry') AND due_at<=?3 AND next_attempt_at<=?3 AND (?4 IS NULL OR id=?4) ORDER BY due_at,created_at LIMIT 20`).bind(org,campus,now,onlyId??null).all<EmailRow>()).results;
  for(const job of jobs){
   if(Date.now()-started>20000)break;
   const fresh=await env.DB.prepare("SELECT 1 FROM email_campus_connections c JOIN campuses x ON x.id=c.campus_id AND x.organization_id=c.organization_id AND x.status='active' JOIN email_campus_locks l ON l.organization_id=c.organization_id AND l.campus_id=c.campus_id WHERE c.organization_id=?1 AND c.campus_id=?2 AND c.revision=?3 AND c.status='verified' AND l.token=?4 AND l.expires_at>?5").bind(org,campus,connection.revision,token,now).first();
   if(!fresh)break;
   const update=(status:string,error:string|null,next=0)=>env.DB.prepare("UPDATE email_outbox SET status=?4,error_message=?5,next_attempt_at=?6,updated_at=?7 WHERE organization_id=?1 AND campus_id=?2 AND id=?3").bind(org,campus,job.id,status,error,next,now).run();
   if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(String(job.recipient_email))){await update('failed','Invalid recipient address.');continue;}
   if(job.first_attempt_at&&Number(job.first_attempt_at)<now-23*3600000){await update('review','Needs review. Automatic retry stopped after 23 hours.');continue;}
   if(job.event_code==='connection_test'){
    const active=job.recipient_type==='staff_test'
     ?await env.DB.prepare(`SELECT 1 FROM email_campus_preferences p JOIN staff s ON s.id=p.subject_id AND s.organization_id=p.organization_id AND s.campus_id=p.campus_id AND s.status='active'
       WHERE p.organization_id=?1 AND p.campus_id=?2 AND p.subject_type='staff' AND p.subject_id=?3 AND p.status='enabled' AND p.test_allowed=1 AND lower(p.email)=lower(?4) AND lower(s.email)=lower(p.email)`).bind(org,campus,job.recipient_id,job.recipient_email).first()
     :await env.DB.prepare("SELECT id FROM users WHERE id=?1 AND lower(email)=lower(?2) AND status='active'").bind(job.recipient_id,job.recipient_email).first();
    if(!active){await update('suppressed','Administrator address is no longer eligible.');continue;}
   }else if(job.event_code==='account_invite'){
    const pending=await env.DB.prepare(`SELECT 1 FROM organization_memberships om JOIN users u ON u.id=om.user_id JOIN membership_roles mr ON mr.membership_id=om.id AND mr.campus_id=?4
    WHERE om.id=?1 AND om.organization_id=?2 AND om.status='invited' AND lower(u.email)=lower(?3)`).bind(job.source_id,org,job.recipient_email,campus).first();
    if(!pending){await update('suppressed','Invitation is no longer pending for this campus and address.');continue;}
   }else{
    const event=job.event_code as EmailEvent;if(!Object.hasOwn(sourceSql,event)){await update('suppressed','Unknown automation event.');continue;}
    if(await usesLegacyRule(env,org,campus,event))continue;
    const rule=await env.DB.prepare("SELECT 1 FROM email_campus_rules r JOIN email_campus_templates t ON t.organization_id=r.organization_id AND t.campus_id=r.campus_id AND t.template_key=r.event_code AND t.enabled=1 WHERE r.organization_id=?1 AND r.campus_id=?2 AND r.event_code=?3 AND r.enabled=1").bind(org,campus,event).first();if(!rule)continue;
    const source=await emailSource(env,org,event,String(job.source_id));
    const recipients=source?await emailRecipients(env,org,event,String(job.source_id),campus,true):[];
    if(!source||!recipients.some(r=>r.recipient_type===job.recipient_type&&r.recipient_id===job.recipient_id&&r.recipient_email===job.recipient_email)){await update('suppressed','Recipient, preference or source is no longer eligible in this campus.');continue;}
    if(event==='assignment'&&emailDueAt(event,'event',source,now)>now){await env.DB.prepare("UPDATE email_outbox SET due_at=?4 WHERE organization_id=?1 AND campus_id=?2 AND id=?3").bind(org,campus,job.id,emailDueAt(event,'event',source,now)).run();continue;}
   }
   const day=Date.parse(new Date(now+5*3600000).toISOString().slice(0,10)+'T00:00:00+05:00'),month=Date.parse(new Date(now+5*3600000).toISOString().slice(0,7)+'-01T00:00:00+05:00');
   const counts=await env.DB.prepare(`SELECT sum(CASE WHEN created_at>=?3 THEN 1 ELSE 0 END) daily,count(*) monthly FROM email_message_logs WHERE ${ownJob} AND status IN ('sent','delivered','bounced','complained','delayed') AND created_at>=?4`).bind(org,campus,day,month).first<{daily:number;monthly:number}>();
   if(Number(counts?.daily||0)>=Number(connection.daily_limit)||Number(counts?.monthly||0)>=Number(connection.monthly_limit))break;
   const claim=await env.DB.prepare("UPDATE email_outbox SET status='sending',attempts=attempts+1,first_attempt_at=coalesce(first_attempt_at,?4),updated_at=?4 WHERE organization_id=?1 AND campus_id=?2 AND id=?3 AND status IN ('ready','retry') AND EXISTS (SELECT 1 FROM email_campus_connections WHERE organization_id=?1 AND campus_id=?2 AND revision=?5 AND status='verified')").bind(org,campus,job.id,now,connection.revision).run();if(!claim.meta.changes)continue;
   try{
    if(send===fetch)await new Promise(resolve=>setTimeout(resolve,550));
    const response=await send('https://api.resend.com/emails',{method:'POST',redirect:'manual',headers:{authorization:`Bearer ${apiKey}`,'content-type':'application/json','idempotency-key':`sms-email-${job.id}`},body:JSON.stringify({from:`${connection.sender_name} <${connection.sender_email}>`,to:[job.recipient_email],reply_to:connection.reply_to_email||undefined,subject:job.subject,html:job.html_body,text:job.text_body}),signal:AbortSignal.timeout(8000)});
    const result=await response.json().catch(()=>({})) as {id?:string};
    if(!response.ok||!result.id){const transient=response.ok||response.status===429||response.status>=500;await update(transient?'retry':'failed',`Provider rejected or deferred delivery (HTTP ${response.status}).`,retryEmailAt(Number(job.attempts)+1,now));continue;}
    await env.DB.batch([
      env.DB.prepare("UPDATE email_outbox SET status='sent',provider_message_id=?4,error_message=NULL,updated_at=?5 WHERE organization_id=?1 AND campus_id=?2 AND id=?3").bind(org,campus,job.id,result.id,now),
      env.DB.prepare("INSERT OR IGNORE INTO email_message_logs(id,organization_id,campus_id,recipient_type,recipient_id,recipient_email,subject,provider_message_id,status,attempt_count,payload_json,sent_by,sent_at,created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,'sent',?9,?10,?11,?12,?12)").bind(job.id,org,campus,job.recipient_type,job.recipient_id,job.recipient_email,job.subject,result.id,Number(job.attempts)+1,JSON.stringify({eventCode:job.event_code,sourceId:job.source_id}),job.created_by,now)
    ]);sent++;
   }catch(error){await update('retry',emailTransportDiagnostic(error),retryEmailAt(Number(job.attempts)+1,now));}
  }
  return {queued,sent};
 }finally{await env.DB.prepare("DELETE FROM email_campus_locks WHERE organization_id=?1 AND campus_id=?2 AND token=?3").bind(org,campus,token).run();}
}

export async function processAllCampusEmail(env:CampusEmailEnv,org:string,now=Date.now(),send:typeof fetch=fetch):Promise<Result>{
 await ensureCampusEmailSchema(env);
 const campuses=(await env.DB.prepare("SELECT c.campus_id FROM email_campus_connections c JOIN campuses x ON x.id=c.campus_id AND x.organization_id=c.organization_id AND x.status='active' WHERE c.organization_id=?1 AND c.status='verified' ORDER BY c.campus_id").bind(org).all<{campus_id:string}>()).results;
 const legacy=await processSchoolEmail(env,org,now,send);
 const result:Result={queued:legacy.queued,sent:legacy.sent,...(legacy.blocked?{blocked:legacy.blocked}:{})};
 let available=!result.blocked;
 for(const c of campuses){const branch=await processCampusEmail(env,org,c.campus_id,now,send);result.queued+=branch.queued;result.sent+=branch.sent;if(!branch.blocked)available=true;}
 if(available)delete result.blocked;
 return result;
}
