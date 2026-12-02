import {env} from 'cloudflare:workers';
import {authorize} from '../../../../../lib/authorization';
import {enforceRateLimit,requireSameOrigin,safeMetadata} from '../../../../../lib/security';
import {ENQUIRY_TOPICS} from '../../../../../lib/whatsapp-enquiries';
import {schoolEnquiryDrafts} from '../../../../../lib/whatsapp-enquiry-drafts';
export const dynamic='force-dynamic';
const fail=(error:string,status=400)=>Response.json({error},{status});
export async function GET(){
 const a=await authorize('communications.view');if(!a||(!a.organizationWide||!a.campuses?.some(c=>c.isMain===1&&(!a.activeCampusId||c.id===a.activeCampusId))))return fail('Organization-wide communication access is required.',403);
 const settings=await env.DB.prepare('SELECT enabled,answers_json,version,updated_at FROM whatsapp_enquiry_settings WHERE organization_id=?1').bind(a.organizationId).first<Record<string,any>>();
 const connection=await env.DB.prepare("SELECT id FROM whatsapp_connections WHERE organization_id=?1 AND status='connected'").bind(a.organizationId).first();
 let answers=settings?JSON.parse(settings.answers_json):{},suggestedDrafts=false;
 if(!Object.keys(answers).length){const profile=await env.DB.prepare('SELECT o.name,s.phone,s.email,s.website,s.address FROM organizations o LEFT JOIN organization_settings s ON s.organization_id=o.id WHERE o.id=?1').bind(a.organizationId).first<Record<string,string|null>>();answers=schoolEnquiryDrafts(profile||{});suggestedDrafts=true;}
 return Response.json({settings:{enabled:settings?!!settings.enabled:false,answers,version:settings?.version||0},suggestedDrafts,connectionVerified:!!connection,canManage:a.permissions.has('whatsapp.manage')},{headers:{'cache-control':'private, no-store'}});
}
export async function POST(request:Request){
 const origin=requireSameOrigin(request);if(origin)return origin;
 const a=await authorize('whatsapp.manage');if(!a||(!a.organizationWide||!a.campuses?.some(c=>c.isMain===1&&(!a.activeCampusId||c.id===a.activeCampusId))))return fail('Organization-wide WhatsApp management access is required.',403);
 if(!await enforceRateLimit(a,'whatsapp.enquiries.configure',30,300))return fail('Too many settings changes.',429);
 const b=await request.json().catch(()=>null);if(!b||!b.answers||typeof b.answers!=='object'||Array.isArray(b.answers)||!Number.isInteger(b.expectedVersion))return fail('Invalid enquiry settings.');
 const answers:Record<string,string>={};for(const [key]of ENQUIRY_TOPICS){const answer=b.answers[key];if(answer!==undefined&&typeof answer!=='string')return fail('Answers must be text.');if(typeof answer==='string'){if(answer.length>1800)return fail('Each answer must be 1,800 characters or fewer.');if(answer.trim())answers[key]=answer.trim();}}
 const enabled=b.enabled===true;
 if(enabled){if(!Object.keys(answers).length)return fail('Save at least one approved public answer before enabling replies.');if(!env.WHATSAPP_ACCESS_TOKEN||!env.WHATSAPP_APP_SECRET)return fail('Protected Meta credentials are required.');const connection=await env.DB.prepare("SELECT id FROM whatsapp_connections WHERE organization_id=?1 AND status='connected'").bind(a.organizationId).first();if(!connection)return fail('Verify the Meta connection before enabling enquiry replies.');}
 const prior=await env.DB.prepare('SELECT version FROM whatsapp_enquiry_settings WHERE organization_id=?1').bind(a.organizationId).first<{version:number}>();if((prior?.version||0)!==b.expectedVersion)return fail('These settings changed. Reload before saving.',409);
 const now=Date.now(),version=(prior?.version||0)+1;
 const change=prior?env.DB.prepare('UPDATE whatsapp_enquiry_settings SET enabled=?1,answers_json=?2,version=?3,updated_by=?4,updated_at=?5 WHERE organization_id=?6 AND version=?7').bind(enabled?1:0,JSON.stringify(answers),version,a.userId,now,a.organizationId,b.expectedVersion):env.DB.prepare('INSERT INTO whatsapp_enquiry_settings(organization_id,enabled,answers_json,version,updated_by,updated_at) VALUES(?1,?2,?3,1,?4,?5)').bind(a.organizationId,enabled?1:0,JSON.stringify(answers),a.userId,now);
 try{const result=await env.DB.batch([change,env.DB.prepare("INSERT INTO audit_logs(id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) SELECT ?1,?2,?3,'whatsapp.enquiries.configure','whatsapp_enquiry_settings',?2,'success',?4 WHERE EXISTS(SELECT 1 FROM whatsapp_enquiry_settings WHERE organization_id=?2 AND version=?5 AND updated_at=?6)").bind(crypto.randomUUID(),a.organizationId,a.userId,safeMetadata({enabled,topics:Object.keys(answers),version}),version,now)]);if(!result[0]?.meta.changes)return fail('These settings changed. Reload before saving.',409);}catch{return fail('Unable to save these settings. Reload and try again.',409);}
 return Response.json({ok:true,message:'General enquiry settings saved. Replies are sent only after an incoming message.'});
}
