import {env} from 'cloudflare:workers';
import {verifyEmailWebhook} from '../../../../../lib/email-webhook';
import {ensureCampusEmailSchema,openCampusEmailSecret} from '../../../../../lib/email-campus-storage';
export const dynamic='force-dynamic';
export async function POST(request:Request){
 const connectionId=new URL(request.url).searchParams.get('connection');
 type Scope={organization_id:string;campus_id:string;sender_email:string;encrypted_webhook:string|null;webhook_nonce:string|null};
 let scope:Scope|null=null;
 let signingKey=env.EMAIL_WEBHOOK_SECRET;
 if(connectionId){
  if(!/^[0-9a-f-]{36}$/i.test(connectionId))return new Response(null,{status:404});
  await ensureCampusEmailSchema(env);
  scope=await env.DB.prepare("SELECT c.organization_id,c.campus_id,c.sender_email,c.encrypted_webhook,c.webhook_nonce FROM email_campus_connections c JOIN campuses x ON x.id=c.campus_id AND x.organization_id=c.organization_id AND x.status='active' WHERE c.id=?1").bind(connectionId).first<Scope>();
  if(!scope)return new Response(null,{status:404});
  signingKey=await openCampusEmailSecret(env,scope.organization_id,scope.campus_id,'webhook',scope.encrypted_webhook,scope.webhook_nonce)??undefined;
 }
 if(!signingKey)return Response.json({error:'Webhook not configured.'},{status:503});
 if(Number(request.headers.get('content-length')||0)>100000)return new Response(null,{status:413});
 const raw=await request.text();if(raw.length>100000)return new Response(null,{status:413});
 if(!await verifyEmailWebhook(raw,request.headers,signingKey))return Response.json({error:'Invalid signature.'},{status:401});
 let event:{type?:string;data?:{email_id?:string;from?:string}};
 try{event=JSON.parse(raw);if(!event||typeof event!=='object')throw new Error();}catch{return new Response(null,{status:400});}
 const status:Record<string,string>={'email.delivered':'delivered','email.bounced':'bounced','email.complained':'complained','email.failed':'failed','email.delivery_delayed':'delayed'},next=status[String(event.type)];
 if(!next)return Response.json({ok:true});
 const id=(connectionId?connectionId+':':'')+request.headers.get('svix-id')!;
 if(await env.DB.prepare('SELECT id FROM email_webhook_events WHERE id=?1').bind(id).first())return Response.json({ok:true});
 const scopeFilter=scope?" AND organization_id=?2 AND campus_id=?3 AND id LIKE 'campus-email:%'":" AND id NOT LIKE 'campus-email:%' AND organization_id=?2";
 const args=scope?[event.data?.email_id,scope.organization_id,scope.campus_id]:[event.data?.email_id,env.EMAIL_SENDER_ORGANIZATION_ID??''];
 const message=event.data?.email_id?await env.DB.prepare('SELECT id,organization_id,recipient_type,recipient_id,recipient_email FROM email_message_logs WHERE provider_message_id=?1'+scopeFilter).bind(...args).first<Record<string,string>>():null;
 if(!message){
  const from=String(event.data?.from||'').toLowerCase(),domain=scope?.sender_email?.split('@')[1]||env.EMAIL_SENDER_DOMAIN||'!invalid';
  return from.includes('@'+domain.toLowerCase())?Response.json({error:'Message acceptance has not been recorded yet; retry this event.'},{status:503}):Response.json({ok:true});
 }
 const now=Date.now(),statements=[
  env.DB.prepare('INSERT OR IGNORE INTO email_webhook_events (id,event_type,organization_id) VALUES (?1,?2,?3)').bind(id,event.type,message.organization_id),
  // Complaints and bounces cannot be reversed by late delivery events.
  env.DB.prepare("UPDATE email_message_logs SET status=?2,delivered_at=CASE WHEN ?2='delivered' THEN ?3 ELSE delivered_at END,updated_at=?3 WHERE id=?1 AND (status NOT IN ('bounced','complained') OR ?2='complained')").bind(message.id,next,now),
  env.DB.prepare("UPDATE email_outbox SET status=?2,updated_at=?3 WHERE id=?1 AND (status NOT IN ('bounced','complained') OR ?2='complained')").bind(message.id,next,now)
 ];
 if(next==='bounced'||next==='complained')statements.push(scope
  ?env.DB.prepare("UPDATE email_campus_preferences SET status=?3,updated_at=?4 WHERE organization_id=?1 AND campus_id=?2 AND lower(email)=lower(?5)").bind(scope.organization_id,scope.campus_id,next,now,message.recipient_email)
  :env.DB.prepare("UPDATE email_recipient_preferences SET status=?2,updated_at=?3 WHERE organization_id=?1 AND lower(email)=lower(?4)").bind(message.organization_id,next,now,message.recipient_email));
 await env.DB.batch(statements);return Response.json({ok:true});
}
