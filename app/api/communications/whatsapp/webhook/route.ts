import { env } from "cloudflare:workers";
import {replyToGeneralEnquiry} from '../../../../../lib/whatsapp-enquiries';

export const dynamic="force-dynamic";
type StatusEvent={id?:string;status?:string;timestamp?:string;errors?:Array<{code?:number;title?:string}>};
type InboundMessage={id?:string;from?:string;timestamp?:string;type?:string;text?:{body?:string};image?:{caption?:string};document?:{caption?:string};video?:{caption?:string}};
type WebhookPayload={entry?:Array<{changes?:Array<{value?:{metadata?:{phone_number_id?:string};statuses?:StatusEvent[];messages?:InboundMessage[]}}>}>};

function equal(a:string,b:string){if(a.length!==b.length)return false;let value=0;for(let i=0;i<a.length;i++)value|=a.charCodeAt(i)^b.charCodeAt(i);return value===0}
async function signature(body:string,secret:string){const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]),bytes=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(body));return "sha256="+[...new Uint8Array(bytes)].map(v=>v.toString(16).padStart(2,"0")).join("")}

export async function GET(request:Request){
 const url=new URL(request.url),mode=url.searchParams.get("hub.mode"),token=url.searchParams.get("hub.verify_token")||"",challenge=url.searchParams.get("hub.challenge")||"";
 if(mode==="subscribe"&&env.WHATSAPP_WEBHOOK_VERIFY_TOKEN&&equal(token,env.WHATSAPP_WEBHOOK_VERIFY_TOKEN))return new Response(challenge,{status:200,headers:{"content-type":"text/plain","cache-control":"no-store"}});
 return new Response("Webhook verification failed.",{status:403});
}

export async function POST(request:Request){
 const raw=await request.text(),provided=request.headers.get("x-hub-signature-256")||"";
 if(!env.WHATSAPP_APP_SECRET||!provided||!equal(provided,await signature(raw,env.WHATSAPP_APP_SECRET)))return new Response("Invalid webhook signature.",{status:401});
 let payload:WebhookPayload;try{payload=JSON.parse(raw) as WebhookPayload;if(!payload||typeof payload!=='object')return new Response('Invalid payload.',{status:400});}catch{return new Response('Invalid payload.',{status:400});}
 for(const entry of payload.entry||[])for(const change of entry.changes||[]){const value=change.value,phoneId=value?.metadata?.phone_number_id;if(!phoneId)continue;const connection=await env.DB.prepare("SELECT organization_id FROM whatsapp_connections WHERE phone_number_id=?1").bind(phoneId).first<{organization_id:string}>();if(!connection)continue;
   for(const state of value?.statuses||[]){const status=String(state.status||""),stamp=(Number(state.timestamp)||Math.floor(Date.now()/1000))*1000,error=state.errors?.[0];await env.DB.prepare("UPDATE whatsapp_message_logs SET status=?1,delivered_at=CASE WHEN ?1='delivered' THEN ?2 ELSE delivered_at END,read_at=CASE WHEN ?1='read' THEN ?2 ELSE read_at END,failed_at=CASE WHEN ?1='failed' THEN ?2 ELSE failed_at END,error_code=?3,error_message=?4,updated_at=?2 WHERE organization_id=?5 AND meta_message_id=?6").bind(status,stamp,error?.code?String(error.code):null,error?.title||null,connection.organization_id,state.id||"").run()}
   for(const message of value?.messages||[]){if(!message.id||!message.from)continue;const stamp=(Number(message.timestamp)||Math.floor(Date.now()/1000))*1000,body=(message.text?.body||message.image?.caption||message.document?.caption||message.video?.caption)?.slice(0,2000)||`[${message.type||"unsupported"} message]`,logId=crypto.randomUUID();
    const contact=await env.DB.prepare(`SELECT g.id guardian_id,trim(g.first_name||' '||coalesce(g.last_name,'')) contact_name,(SELECT e.campus_id FROM student_guardians sg JOIN enrollments e ON e.student_id=sg.student_id AND e.status='active' WHERE sg.guardian_id=g.id ORDER BY sg.is_primary DESC,e.created_at DESC LIMIT 1) campus_id FROM whatsapp_consents wc JOIN guardians g ON g.id=wc.subject_id AND wc.subject_type='guardian' WHERE wc.organization_id=?1 AND wc.phone_number=?2 LIMIT 1`).bind(connection.organization_id,message.from).first<{guardian_id:string;contact_name:string;campus_id:string|null}>(),conversationId=crypto.randomUUID();
    const saved=await env.DB.batch([
     env.DB.prepare("INSERT OR IGNORE INTO whatsapp_message_logs (id,organization_id,direction,message_type,recipient_type,recipient_id,phone_number,meta_message_id,status,payload_json,sent_at) VALUES (?1,?2,'inbound',?3,'guardian',?4,?5,?6,'received',?7,?8)").bind(logId,connection.organization_id,message.type||"unknown",contact?.guardian_id||null,message.from,message.id,JSON.stringify({text:body}),stamp),
     env.DB.prepare("INSERT INTO whatsapp_conversations (id,organization_id,campus_id,guardian_id,phone_number,contact_name,status,unread_count,last_message_at,last_inbound_at) SELECT ?1,?2,?3,?4,?5,?6,'open',1,?7,?7 WHERE EXISTS(SELECT 1 FROM whatsapp_message_logs WHERE id=?8 AND organization_id=?2) ON CONFLICT(organization_id,phone_number) DO UPDATE SET guardian_id=coalesce(excluded.guardian_id,guardian_id),campus_id=coalesce(excluded.campus_id,campus_id),contact_name=coalesce(excluded.contact_name,contact_name),status=CASE WHEN status='closed' THEN 'open' ELSE status END,unread_count=unread_count+1,last_message_at=max(last_message_at,excluded.last_message_at),last_inbound_at=max(coalesce(last_inbound_at,0),excluded.last_inbound_at),updated_at=max(updated_at,excluded.last_message_at)").bind(conversationId,connection.organization_id,contact?.campus_id||null,contact?.guardian_id||null,message.from,contact?.contact_name||null,stamp,logId),
     env.DB.prepare("INSERT OR IGNORE INTO whatsapp_conversation_entries (id,organization_id,conversation_id,message_log_id,entry_type,body,meta_message_id,delivery_status,created_at) SELECT ?1,?2,id,?3,'inbound',?4,?5,'received',?6 FROM whatsapp_conversations WHERE organization_id=?2 AND phone_number=?7 AND EXISTS(SELECT 1 FROM whatsapp_message_logs WHERE id=?3 AND organization_id=?2)").bind(crypto.randomUUID(),connection.organization_id,logId,body,message.id,stamp,message.from)
    ]);
    if(saved[0]?.meta.changes&&(message.type==='text'||['image','document','video','audio','sticker'].includes(message.type||''))){try{await replyToGeneralEnquiry(env,{organizationId:connection.organization_id,phoneNumberId:phoneId,from:message.from,messageId:message.id,text:message.text?.body||message.image?.caption||message.document?.caption||message.video?.caption||'',messageType:message.type,timestamp:Number(message.timestamp)*1000});}catch{console.error('WhatsApp enquiry reply needs staff review.');}}
   }
 }
 return new Response("EVENT_RECEIVED",{status:200,headers:{"content-type":"text/plain","cache-control":"no-store"}});
}
