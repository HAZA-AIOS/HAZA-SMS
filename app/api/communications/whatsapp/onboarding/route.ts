import {env} from 'cloudflare:workers';
import {authorize} from '../../../../../lib/authorization';
import {requireSameOrigin,enforceRateLimit,safeMetadata} from '../../../../../lib/security';
import {META_APP_ID,META_CONFIG_ID,META_GRAPH_VERSION,MetaSetupError,metaRequest,verifyApiAccount,hasHazaSubscription,signupState,validSignupState,digits} from '../../../../../lib/whatsapp-onboarding';
export const dynamic='force-dynamic';
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{'cache-control':'private, no-store'}});
export async function GET(request:Request){
 const a=await authorize('whatsapp.manage');if((!a||(!a.organizationWide||!a.campuses?.some(c=>c.isMain===1&&(!a.activeCampusId||c.id===a.activeCampusId)))))return reply({error:'Organization-wide WhatsApp management access is required.'},403);
 if(!env.WHATSAPP_APP_SECRET||!env.WHATSAPP_ACCESS_TOKEN)return reply({error:'Configure the protected Meta credentials first.'},400);
 const connection=await env.DB.prepare('SELECT business_account_id,phone_number_id,display_phone_number FROM whatsapp_connections WHERE organization_id=?1').bind(a.organizationId).first();
 return reply({appId:META_APP_ID,configId:META_CONFIG_ID,graphVersion:META_GRAPH_VERSION,state:await signupState(env.WHATSAPP_APP_SECRET,a.userId,a.organizationId,new URL(request.url).origin),connection});
}
export async function POST(request:Request){
 const cross=requireSameOrigin(request);if(cross)return cross;
 const origin=new URL(request.url).origin;if(request.headers.get('origin')!==origin)return reply({error:'A same-origin browser request is required.'},403);
 const a=await authorize('whatsapp.manage');if((!a||(!a.organizationWide||!a.campuses?.some(c=>c.isMain===1&&(!a.activeCampusId||c.id===a.activeCampusId)))))return reply({error:'Organization-wide WhatsApp management access is required.'},403);
 if(!await enforceRateLimit(a,'whatsapp.onboarding',12,300))return reply({error:'Please wait before checking Meta again.'},429);
 const b=await request.json().catch(()=>null);
 if(!b||!['check','subscribe','complete'].includes(b.action))return reply({error:'Invalid setup action.'},400);
 if(!env.WHATSAPP_ACCESS_TOKEN||!env.WHATSAPP_APP_SECRET)return reply({error:'Protected Meta credentials are required.'},400);
 const previous=await env.DB.prepare('SELECT id,business_account_id,phone_number_id,display_phone_number,updated_at FROM whatsapp_connections WHERE organization_id=?1').bind(a.organizationId).first<{id:string;business_account_id:string;phone_number_id:string;display_phone_number:string;updated_at:number}>();
 if(!previous?.display_phone_number)return reply({error:'Save the expected school phone number before onboarding.'},400);
 let waba=previous.business_account_id,phone=previous.phone_number_id;
 try{
  if(b.action==='complete'){
   if(typeof b.state!=='string'||!await validSignupState(b.state,env.WHATSAPP_APP_SECRET,a.userId,a.organizationId,origin))return reply({error:'Signup session expired or changed. Prepare signup again.'},403);
   if(typeof b.code!=='string'||!b.code||b.code.length>4096||!/^\d{5,30}$/.test(String(b.wabaId||'')))return reply({error:'Meta did not return a complete signup result. Nothing was changed.'},400);
   waba=String(b.wabaId);
   // Exchange only on the server. The resulting token is transient and never logged,
   // returned to the client, stored in school records, or used to replace runtime secrets.
   const query=new URLSearchParams({client_id:META_APP_ID,client_secret:env.WHATSAPP_APP_SECRET,code:b.code});
   const response=await fetch(`https://graph.facebook.com/${META_GRAPH_VERSION}/oauth/access_token?${query}`,{redirect:'manual',signal:AbortSignal.timeout(15000)});
   const exchange=await response.json().catch(()=>null) as {access_token?:string}|null;
   if(!response.ok||!exchange?.access_token)throw new MetaSetupError('Meta could not complete the authorization exchange. Prepare signup and reconnect; the saved connection is unchanged.');
   const listed=await metaRequest(`${waba}/phone_numbers?fields=id,display_phone_number&limit=100`,exchange.access_token);
   const matching=Array.isArray(listed.data)?listed.data.filter((n:any)=>digits(String(n.display_phone_number||''))===digits(previous.display_phone_number)):[];
   if(matching.length!==1)throw new MetaSetupError('Meta did not return the expected school number for this account. Nothing was changed.');
   phone=String(matching[0].id);
   if(b.phoneId&&String(b.phoneId)!==phone)throw new MetaSetupError('Meta returned conflicting phone identifiers. Nothing was changed.');
  }
  // The existing protected token must support ongoing messaging before switching IDs.
  const number=await verifyApiAccount(waba,phone,previous.display_phone_number,env.WHATSAPP_ACCESS_TOKEN);
  const campusTable=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='campus_whatsapp_connections'").first();
  if(campusTable&&await env.DB.prepare("SELECT id FROM campus_whatsapp_connections WHERE phone_number_id=?1").bind(phone).first())
    return reply({error:"This sender is already configured in another WhatsApp workspace."},409);
  const other=await env.DB.prepare('SELECT organization_id FROM whatsapp_connections WHERE phone_number_id=?1 AND organization_id<>?2').bind(phone,a.organizationId).first();
  if(other)return reply({error:'This phone is already connected to another organization.'},409);
  let subscriptions=await metaRequest(`${waba}/subscribed_apps`,env.WHATSAPP_ACCESS_TOKEN);
  if(b.action!=='check'&&!hasHazaSubscription(subscriptions)){
   const subscribed=await metaRequest(`${waba}/subscribed_apps`,env.WHATSAPP_ACCESS_TOKEN,'POST');
   if(subscribed.success!==true)throw new MetaSetupError('Meta did not confirm the webhook subscription. Nothing was saved.');
   subscriptions=await metaRequest(`${waba}/subscribed_apps`,env.WHATSAPP_ACCESS_TOKEN);
  }
  const subscribed=hasHazaSubscription(subscriptions);
  if(b.action!=='check'&&!subscribed)throw new MetaSetupError('HAZA is still absent from the account subscription list. Nothing was saved.');
  if(b.action!=='check'){
   const now=Date.now();const result=await env.DB.batch([
    env.DB.prepare("UPDATE whatsapp_connections SET business_account_id=?1,phone_number_id=?2,display_phone_number=?3,verified_name=?4,quality_rating=?5,status='connected',connected_at=coalesce(connected_at,?6),last_checked_at=?6,updated_at=?6 WHERE id=?7 AND organization_id=?8 AND business_account_id=?9 AND phone_number_id=?10 AND updated_at=?11").bind(waba,phone,number.display_phone_number,number.verified_name||null,number.quality_rating||null,now,previous.id,a.organizationId,previous.business_account_id,previous.phone_number_id,previous.updated_at),
    env.DB.prepare("INSERT INTO audit_logs(id,organization_id,actor_user_id,action,entity_type,outcome,metadata_json) SELECT ?1,?2,?3,'whatsapp.onboarding.verify','whatsapp_connection','success',?4 WHERE EXISTS(SELECT 1 FROM whatsapp_connections WHERE id=?5 AND updated_at=?6)").bind(crypto.randomUUID(),a.organizationId,a.userId,safeMetadata({wabaId:waba,phoneId:phone,subscribed}),previous.id,now)
   ]);if(!result[0]?.meta.changes)return reply({error:'Connection settings changed during signup. Reload and check again.'},409);
  }
  const inbound=await env.DB.prepare("SELECT count(*) total,max(created_at) last_received_at FROM whatsapp_message_logs WHERE organization_id=?1 AND direction='inbound'").bind(a.organizationId).first();
  return reply({ok:true,accountVerified:true,subscribed,inbound,message:subscribed?'API account and HAZA webhook subscription verified. A real incoming message and reply still need live verification.':'API account verified, but HAZA is not subscribed. Use Subscribe HAZA to connect account events.'});
 }catch(error){return reply({error:error instanceof MetaSetupError?error.message:'Setup could not be completed. No messages were sent. Reload and check the saved connection before retrying.'},400);}
}
