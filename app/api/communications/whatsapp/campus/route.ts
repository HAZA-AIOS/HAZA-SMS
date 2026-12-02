import {env} from "cloudflare:workers";
import {authorize} from "../../../../../lib/authorization";
import {enforceRateLimit,requireSameOrigin} from "../../../../../lib/security";
import {campusCommunicationCredentialsReady,openCampusCommunicationCredential,resolveCampusCommunication,sealCampusCommunicationCredential} from "../../../../../lib/campus-communications";
import {campusApprovedTemplates,campusWhatsAppConnection,campusWhatsAppContact,campusWhatsAppContactsSql,campusWhatsAppKey,campusWhatsAppPhone,ensureCampusWhatsApp,type CampusWhatsAppCredentials} from "../../../../../lib/whatsapp-campus";
import {verifyApiAccount} from "../../../../../lib/whatsapp-onboarding";
export const dynamic="force-dynamic";
const headers={"cache-control":"private, no-store"};
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers});
const clean=(v:unknown,n:number)=>typeof v==="string"?v.trim().slice(0,n):"";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const safeSecret=(v:string)=>/^[\x21-\x7e]{16,2048}$/.test(v);
const safeVerifyToken=(v:string)=>/^[A-Za-z0-9_.~-]{20,128}$/.test(v);
export async function GET(){
 const auth=await authorize("communications.view"),scope=auth&&resolveCampusCommunication(auth,"whatsapp");
 if(!auth||!scope)return reply({error:"Campus WhatsApp access is required."},403);
 await ensureCampusWhatsApp(env.DB);
 const [connection,contacts,messages]=await Promise.all([
  env.DB.prepare("SELECT id,business_account_id,phone_number_id,display_phone_number,verified_name,status,webhook_configured FROM campus_whatsapp_connections WHERE organization_id=?1 AND campus_id=?2").bind(auth.organizationId,scope.campusId).first(),
  env.DB.prepare(`SELECT c.*,coalesce(w.status,'not_recorded') consent_status FROM (${campusWhatsAppContactsSql}) c 
    LEFT JOIN campus_whatsapp_consents w ON w.organization_id=?1 AND w.campus_id=?2 AND w.subject_type=c.subject_type AND w.subject_id=c.id 
    ORDER BY c.name LIMIT 500`).bind(auth.organizationId,scope.campusId).all(),
  env.DB.prepare("SELECT request_id,subject_type,subject_id,template_name,status,created_at FROM campus_whatsapp_delivery WHERE organization_id=?1 AND campus_id=?2 ORDER BY created_at DESC LIMIT 100").bind(auth.organizationId,scope.campusId).all(),
 ]);
 return reply({...scope,connection,contacts:contacts.results,messages:messages.results,credentialStorageReady:campusCommunicationCredentialsReady(campusWhatsAppKey(env))});
}
export async function POST(request:Request){
 const origin=requireSameOrigin(request);if(origin)return origin;
 const auth=await authorize("communications.view"),scope=auth&&resolveCampusCommunication(auth,"whatsapp");
 if(!auth||!scope)return reply({error:"Campus WhatsApp access is required."},403);
 const body=await request.json().catch(()=>null) as Record<string,unknown>|null,action=clean(body?.action,40);
 if(body?.expectedCampusId!==scope.campusId)return reply({error:"Campus changed. Reload this workspace before continuing."},409);
 if(action==="send_template"?!scope.canSend:action==="list_templates"?!(scope.canManage||scope.canSend):!scope.canManage)
   return reply({error:"This action is restricted by your campus WhatsApp permissions."},403);
 if(!await enforceRateLimit(auth,`whatsapp.campus.${action}`,action==="send_template"?10:30,300))return reply({error:"Please wait before trying again."},429);
 const org=auth.organizationId,campus=scope.campusId,ctx={organizationId:org,campusId:campus,channel:"whatsapp" as const};
 await ensureCampusWhatsApp(env.DB);
 const now=Date.now(),secret=campusWhatsAppKey(env);
 if(action==="save_connection"){
  if(!campusCommunicationCredentialsReady(secret))return reply({error:"The protected campus credential store is not available. Contact the platform administrator."},409);
  const waba=clean(body?.businessAccountId,40),phoneId=clean(body?.phoneNumberId,40),number=campusWhatsAppPhone(body?.displayPhoneNumber),
  accessToken=clean(body?.accessToken,2100),appSecret=clean(body?.appSecret,2100),verifyToken=clean(body?.verifyToken,150);
  if(!/^\d{5,30}$/.test(waba)||!/^\d{5,30}$/.test(phoneId)||!number||!safeSecret(accessToken)||
    ((appSecret||verifyToken)&&(!safeSecret(appSecret)||!safeVerifyToken(verifyToken))))return reply({error:"Enter valid Meta identifiers, an international school phone and access token. Optional webhook app secret and verification token must both be supplied."},400);
  // Never let a campus claim the legacy sender or another campus's Meta phone ID.
  const inUse=await env.DB.prepare("SELECT id FROM whatsapp_connections WHERE phone_number_id=?1").bind(phoneId).first();
  if(inUse)return reply({error:"This sender is already configured in another WhatsApp workspace."},409);
  // Verify before claiming a unique sender so an admin cannot reserve a phone they do not control.
  let verified;
  try{verified=await verifyApiAccount(waba,phoneId,number,accessToken);}catch{return reply({error:"Meta could not verify this business account, phone and access token. No settings were changed."},400);}
  const credentials=await sealCampusCommunicationCredential(secret!,ctx,JSON.stringify({accessToken,...(appSecret?{appSecret,verifyToken}:{})}));
  try{
   const result=await env.DB.batch([
    env.DB.prepare(`INSERT INTO campus_whatsapp_connections(id,organization_id,campus_id,business_account_id,phone_number_id,display_phone_number,status,ciphertext,nonce,webhook_configured,updated_at,verified_name)
      SELECT ?1,?2,?3,?4,?5,?6,'connected',?7,?8,?9,?10,?11 WHERE NOT EXISTS(SELECT 1 FROM whatsapp_connections WHERE phone_number_id=?5)
      ON CONFLICT(organization_id,campus_id) DO UPDATE SET business_account_id=excluded.business_account_id,phone_number_id=excluded.phone_number_id,
      display_phone_number=excluded.display_phone_number,status='connected',verified_name=excluded.verified_name,ciphertext=excluded.ciphertext,
      nonce=excluded.nonce,webhook_configured=excluded.webhook_configured,updated_at=excluded.updated_at`)
      .bind(crypto.randomUUID(),org,campus,waba,phoneId,number,credentials.ciphertext,credentials.nonce,appSecret?1:0,now,clean(verified.verified_name,120)||null),
    env.DB.prepare(`INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,outcome)
      SELECT ?1,?2,?3,?4,'whatsapp.campus.connection.configure','whatsapp_connection','success' WHERE changes()>0`).bind(crypto.randomUUID(),org,campus,auth.userId),
   ]);
   if(!result[0]?.meta.changes)return reply({error:"This sender is already configured in another WhatsApp workspace."},409);
  }catch{return reply({error:"This sender could not be saved. Verify that the phone ID is not already assigned to another workspace."},409);}
  return reply({ok:true,message:"Meta verified the campus phone. Credentials were saved securely."});
 }
 const type=clean(body?.subjectType,20),subjectId=clean(body?.subjectId,100);
 if(action==="save_consent"){
  const contact=await campusWhatsAppContact(env.DB,org,campus,type,subjectId),phone=campusWhatsAppPhone(contact?.phone),
    consent=clean(body?.consentStatus,20),proof=clean(body?.proof,300);
  if(!contact||!phone||!["opted_in","opted_out"].includes(consent)||!proof)return reply({error:"Select an eligible campus contact with a valid profile number and enter a consent reference."},400);
  await env.DB.batch([
   env.DB.prepare(`INSERT INTO campus_whatsapp_consents(organization_id,campus_id,subject_type,subject_id,phone_number,status,proof,recorded_by,updated_at)
    VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9) ON CONFLICT(organization_id,campus_id,subject_type,subject_id)
    DO UPDATE SET phone_number=excluded.phone_number,status=excluded.status,proof=excluded.proof,recorded_by=excluded.recorded_by,updated_at=excluded.updated_at`).bind(org,campus,type,subjectId,phone,consent,proof,auth.userId,now),
   env.DB.prepare("INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES(?1,?2,?3,?4,'whatsapp.campus.consent.record','whatsapp_consent',?5,'success')").bind(crypto.randomUUID(),org,campus,auth.userId,subjectId),
  ]);
  return reply({ok:true,message:"Campus consent updated."});
 }
 if(!["check_connection","list_templates","send_template"].includes(action))return reply({error:"Invalid WhatsApp action."},400);
 const connection=await campusWhatsAppConnection(env.DB,org,campus);
 if(!connection||!campusCommunicationCredentialsReady(secret))return reply({error:"Save and verify this campus’s Meta credentials first."},409);
 let credentials:CampusWhatsAppCredentials;
 try{const raw=await openCampusCommunicationCredential(secret!,ctx,{ciphertext:connection.ciphertext,nonce:connection.nonce});credentials=JSON.parse(raw) as CampusWhatsAppCredentials;if(!safeSecret(credentials.accessToken))throw new Error();}catch{return reply({error:"Campus credentials are unavailable. Save fresh credentials before continuing."},409);}
 if(action==="check_connection"){
  try{
   const result=await verifyApiAccount(connection.business_account_id,connection.phone_number_id,connection.display_phone_number,credentials.accessToken);
   const changed=await env.DB.prepare("UPDATE campus_whatsapp_connections SET status='connected',verified_name=?1,updated_at=?2 WHERE id=?3 AND organization_id=?4 AND campus_id=?5 AND updated_at=?6")
    .bind(clean(result.verified_name,120)||null,now,connection.id,org,campus,connection.updated_at).run();
   if(!changed.meta.changes)return reply({error:"Settings changed during verification. Check the current connection again."},409);
   return reply({ok:true,message:"Meta verified the campus phone and its business account."});
  }catch{
   await env.DB.prepare("UPDATE campus_whatsapp_connections SET status='attention' WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND updated_at=?4").bind(connection.id,org,campus,connection.updated_at).run();
   return reply({error:"Meta could not verify this business account, phone and access token."},400);
  }
 }
 if(connection.status!=="connected")return reply({error:"Verify this campus’s sender before loading templates or sending."},409);
 if(action==="send_template"&&(!uuid.test(clean(body?.requestId,80))||!type||!subjectId))return reply({error:"Choose a campus recipient and start a new send request."},400);
 const contact=action==="send_template"?await campusWhatsAppContact(env.DB,org,campus,type,subjectId):null;
 const phone=campusWhatsAppPhone(contact?.phone);
 if(action==="send_template"){
  const consent=phone&&await env.DB.prepare("SELECT subject_id FROM campus_whatsapp_consents WHERE organization_id=?1 AND campus_id=?2 AND subject_type=?3 AND subject_id=?4 AND phone_number=?5 AND status='opted_in'")
    .bind(org,campus,type,subjectId,phone).first();
  if(!consent)return reply({error:"This campus contact has no current consent for the phone number in their profile."},403);
 }
 let templates;
 try{templates=await campusApprovedTemplates(connection.business_account_id,credentials.accessToken);}catch{return reply({error:"Meta templates could not be loaded for this campus."},502);}
 if(action==="list_templates")return reply({templates});
 const name=clean(body?.templateName,120),language=clean(body?.language,20),requestId=clean(body?.requestId,80);
 if(!templates.some(t=>t.name===name&&t.language===language))return reply({error:"Select an approved, ready-to-send utility template for this campus."},400);
 const claim=await env.DB.prepare(`INSERT OR IGNORE INTO campus_whatsapp_delivery(organization_id,campus_id,connection_id,phone_number_id,request_id,subject_type,subject_id,template_name,status,created_at,updated_at)
  SELECT ?1,?2,?3,?4,?5,?6,?7,?8,'sending',?9,?9
  WHERE EXISTS(SELECT 1 FROM campus_whatsapp_connections WHERE id=?3 AND campus_id=?2 AND organization_id=?1 AND status='connected' AND updated_at=?10)
    AND EXISTS(SELECT 1 FROM campus_whatsapp_consents WHERE organization_id=?1 AND campus_id=?2 AND subject_type=?6 AND subject_id=?7 AND phone_number=?11 AND status='opted_in')`)
  .bind(org,campus,connection.id,connection.phone_number_id,requestId,type,subjectId,name,now,connection.updated_at,phone).run();
 if(!claim.meta.changes)return reply({error:"This send was already attempted or the sender/consent changed. Review the delivery log before starting another request."},409);
 let status="uncertain",providerId:string|null=null;
 try{
  const res=await fetch(`https://graph.facebook.com/v26.0/${connection.phone_number_id}/messages`,{
   method:"POST",redirect:"error",signal:AbortSignal.timeout(10000),
   headers:{authorization:`Bearer ${credentials.accessToken}`,"content-type":"application/json"},
   body:JSON.stringify({messaging_product:"whatsapp",to:phone,type:"template",template:{name,language:{code:language}}}),
  });
  const result=await res.json().catch(()=>null) as {messages?:{id?:string}[]}|null;
  providerId=typeof result?.messages?.[0]?.id==="string"?result.messages[0].id:null;
  status=res.ok&&providerId?"accepted":!res.ok&&res.status<500?"failed":"uncertain";
 }catch{/* An ambiguous failure must not be automatically sent again. */}
 try{await env.DB.prepare("UPDATE campus_whatsapp_delivery SET provider_id=?1,status=?2,updated_at=?3 WHERE organization_id=?4 AND campus_id=?5 AND request_id=?6 AND status='sending'").bind(providerId,status,Date.now(),org,campus,requestId).run();}
 catch{return reply({error:"The send result could not be stored. Check the delivery log and Meta before starting another send."},502);}
 if(status!=="accepted")return reply({error:status==="failed"?"Meta rejected this send. Check the sender, template and recipient in Meta.":"The send outcome is uncertain. Check the delivery log and Meta before trying again."},status==="failed"?400:502);
 return reply({ok:true,message:"Meta accepted the campus WhatsApp message."});
}
