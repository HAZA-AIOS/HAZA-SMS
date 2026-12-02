import {env} from "cloudflare:workers";
import {campusCommunicationCredentialsReady,openCampusCommunicationCredential} from "../../../../../../lib/campus-communications";
import {campusWhatsAppKey,ensureCampusWhatsApp,type CampusWhatsAppConnection,type CampusWhatsAppCredentials} from "../../../../../../lib/whatsapp-campus";
export const dynamic="force-dynamic";
const respond=(text:string,status=200)=>new Response(text,{status,headers:{"cache-control":"no-store","content-type":"text/plain"}});
const equal=(a:string,b:string)=>{let diff=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)diff|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return diff===0};
async function config(request:Request){
 const id=new URL(request.url).searchParams.get("connection")||"",secret=campusWhatsAppKey(env);
 if(!/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(id)||!campusCommunicationCredentialsReady(secret))return null;
 await ensureCampusWhatsApp(env.DB);
 const connection=await env.DB.prepare(`SELECT w.* FROM campus_whatsapp_connections w JOIN campuses c ON c.id=w.campus_id AND c.organization_id=w.organization_id AND c.status='active' 
 WHERE w.id=?1 AND w.webhook_configured=1`).bind(id).first<CampusWhatsAppConnection>();
 if(!connection)return null;
 try{
  const text=await openCampusCommunicationCredential(secret!,{organizationId:connection.organization_id,campusId:connection.campus_id,channel:"whatsapp"},{ciphertext:connection.ciphertext,nonce:connection.nonce});
  const {appSecret,verifyToken}=JSON.parse(text) as CampusWhatsAppCredentials;
  return appSecret&&verifyToken?{connection,appSecret,verifyToken}:null;
 }catch{return null;}
}
export async function GET(request:Request){
 const conf=await config(request),q=new URL(request.url).searchParams,challenge=q.get("hub.challenge")||"";
 if(!conf||q.get("hub.mode")!=="subscribe"||!/^\d{1,60}$/.test(challenge)||!equal(q.get("hub.verify_token")||"",conf.verifyToken))
  return respond("Webhook verification failed.",403);
 return respond(challenge);
}
export async function POST(request:Request){
 const conf=await config(request),provided=request.headers.get("x-hub-signature-256")||"";
 if(!conf||!/^sha256=[a-f0-9]{64}$/.test(provided))return respond("Invalid webhook signature.",401);
 if(Number(request.headers.get("content-length"))>262144)return respond("Payload too large.",413);
 const raw=await request.text();if(raw.length>262144)return respond("Payload too large.",413);
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(conf.appSecret),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
 const bytes=Uint8Array.from(provided.slice(7).match(/../g)!,x=>parseInt(x,16));
 if(!await crypto.subtle.verify("HMAC",key,bytes,new TextEncoder().encode(raw)))return respond("Invalid webhook signature.",401);
 const c=conf.connection;
 let data;
 try{data=JSON.parse(raw);}catch{return respond("Invalid webhook payload.",400);}
 for(const entry of Array.isArray(data?.entry)?data.entry:[])for(const {value} of Array.isArray(entry?.changes)?entry.changes:[]){
  if(value?.metadata?.phone_number_id!==c.phone_number_id||String(entry.id)!==c.business_account_id)continue;
  for(const s of Array.isArray(value?.statuses)?value.statuses:[]){
   if(typeof s?.id!=="string"||!["sent","delivered","read","failed"].includes(s.status))continue;
   await env.DB.prepare(`UPDATE campus_whatsapp_delivery SET status=?1,updated_at=?2 
    WHERE organization_id=?3 AND campus_id=?4 AND connection_id=?5 AND phone_number_id=?6 AND provider_id=?7
    AND ((status='accepted' AND ?1 IN ('sent','delivered','read','failed')) OR 
      (status='sent' AND ?1 IN ('delivered','read','failed')) OR (status='delivered' AND ?1='read'))`)
    .bind(s.status,Date.now(),c.organization_id,c.campus_id,c.id,c.phone_number_id,s.id).run();
  }
 }
 return respond("EVENT_RECEIVED");
}
