import {env} from 'cloudflare:workers';
import {authorize} from '../../lib/authorization';
import {requireSameOrigin,enforceRateLimit} from '../../lib/security';
import {processAllCampusEmail} from '../../lib/email-campus-dispatch';
import {resolveCampusCommunication} from '../../lib/campus-communications';
import {schoolEmailApiKey} from '../../lib/email-credentials';
export const dynamic='force-dynamic';
const tools=[{name:'school_email_queue_status',description:'Check school email automation readiness and bounded queue counts. Requires school-wide email administration.',inputSchema:{type:'object',properties:{},additionalProperties:false}},{name:'process_school_email_queue',description:'Collect new fee voucher, approved payslip and published assignment notifications and deliver due emails to enabled recipients. Rechecks school scope, source eligibility, opt-outs and limits. No historical backfill.',inputSchema:{type:'object',properties:{},additionalProperties:false}}];
export async function POST(request:Request){
 const crossSite=requireSameOrigin(request);if(crossSite)return crossSite;
 const body=await request.json().catch(()=>null) as {id?:unknown;method?:string;params?:{name?:string}}|null;
 if(!body)return Response.json({error:'Invalid request'},{status:400});
 const reply=(result:unknown)=>Response.json({jsonrpc:'2.0',id:body.id??null,result});
 if(body.method==='server/discover')return reply({supportedVersions:['2026-07-28'],capabilities:{tools:{}}});
 if(body.method==='tools/list')return reply({tools});
 if(body.method!=='tools/call')return Response.json({jsonrpc:'2.0',id:body.id??null,error:{code:-32601,message:'Method not found'}});
 const auth=await authorize('email.manage');
 if(!auth?.organizationWide||!auth.permissions.has('email.send')||!resolveCampusCommunication(auth,'email')?.legacyWorkspace)return reply({content:[{type:'text',text:'School-wide email management and sending permissions are required.'}],isError:true});
 if(body.params?.name==='process_school_email_queue'){
 if(!await enforceRateLimit(auth,'email.background.process',60,3600))return reply({content:[{type:'text',text:'Email processing limit reached.'}],isError:true});
 const result=await processAllCampusEmail(env,auth.organizationId);
 return reply({content:[{type:'text',text:JSON.stringify(result)}],isError:Boolean(result.blocked)});
 }
 if(body.params?.name==='school_email_queue_status'){
 const counts=await env.DB.prepare('SELECT status,count(*) total FROM email_outbox WHERE organization_id=?1 GROUP BY status').bind(auth.organizationId).all();
 const rules=await env.DB.prepare('SELECT event_code,enabled,timing,enabled_since FROM email_automation_rules WHERE organization_id=?1').bind(auth.organizationId).all();
 return reply({content:[{type:'text',text:JSON.stringify({counts:counts.results,rules:rules.results,secretConfigured:Boolean(await schoolEmailApiKey(env,auth.organizationId)),webhookConfigured:Boolean(env.EMAIL_WEBHOOK_SECRET)})}]});
 }
 return reply({content:[{type:'text',text:'Unknown tool.'}],isError:true});
}
