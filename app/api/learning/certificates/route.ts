import {env} from 'cloudflare:workers';
import {authorize} from '../../../../lib/authorization';
import {requireSameOrigin,enforceRateLimit} from '../../../../lib/security';
import {achievementVisible} from '../../../../lib/achievement-access';
import {certificateView,issueCertificate,renderCertificate,renderCertificateStatus} from '../../../../lib/lms-certificates';
export const dynamic='force-dynamic';
type Row=Record<string,any>;
const fail=(error:string,status=400)=>Response.json({error},{status,headers:{'cache-control':'private, no-store'}});
async function path(org:string,id:string){return env.DB.prepare('SELECT * FROM lms_mastery_pathways WHERE organization_id=?1 AND id=?2').bind(org,id).first<Row>();}
export async function GET(request:Request){
 const a=await authorize('assignments.view');if(!a)return fail('Permission denied.',403);
 const q=new URL(request.url).searchParams,reference=q.get('reference')||'';
 if(!reference||reference.length>80)return fail('Provide a certificate reference.');
 const record=await env.DB.prepare('SELECT * FROM lms_certificates WHERE organization_id=?1 AND reference=?2').bind(a.organizationId,reference).first<Row>();
 const p=record?await path(a.organizationId,record.pathway_id):null;
 if(!record||!p||!await achievementVisible(env.DB,a,p,record.student_id))return fail('Certificate is not available in your scope.',404);
 const state=await certificateView(env.DB,a.organizationId,p.id,record.student_id);
 const headers={'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
 if(q.get('format')==='print'){
  if(state.status!=='valid')return fail('Certificate is not currently valid. Check its status in the achievement workspace.',409);
  return new Response(renderCertificate(record,new URL('/api/learning/certificates?'+new URLSearchParams({reference,format:'verify'}),request.url).toString()),{headers:{...headers,'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'self'; form-action 'none'"}});
 }
 if(q.get('format')==='verify')return new Response(renderCertificateStatus(state),{headers:{...headers,'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'self'"}});
 return Response.json({certificate:state},{headers});
}
export async function POST(request:Request){
 const same=requireSameOrigin(request);if(same)return same;
 const a=await authorize('assignments.manage');if(!a||!a.permissions.has('lms.review'))return fail('Staff review permission is required.',403);
 if(!await enforceRateLimit(a,'learning.certificates',20,300))return fail('Too many certificate requests. Please wait.',429);
 const b=await request.json().catch(()=>null);
 if(!b||typeof b.pathwayId!=='string'||typeof b.studentId!=='string'||!b.studentId||b.pathwayId.length>80||b.studentId.length>80)return fail('Choose a pathway and learner.');
 const p=await path(a.organizationId,b.pathwayId);
 if(!p||!await achievementVisible(env.DB,a,p,b.studentId))return fail('Pathway or learner is not available in your scope.',404);
 if(b.action==='issue'){
  try{return Response.json({ok:true,certificate:await issueCertificate(env.DB,a.organizationId,p.id,b.studentId,a.userId),message:'Certificate issued. View or print it below.'});}
  catch(e){return fail((e as Error).message,409);}
 }
 if(b.action==='revoke'){
  if(!a.organizationWide)return fail('Organization-wide review permission is required.',403);
  const reason=typeof b.reason==='string'?b.reason.trim():'';
  if(reason.length<10||reason.length>1000)return fail('Provide a revocation reason of 10–1,000 characters.');
  const record=await env.DB.prepare('SELECT * FROM lms_certificates WHERE organization_id=?1 AND pathway_id=?2 AND student_id=?3').bind(a.organizationId,p.id,b.studentId).first<Row>();
  if(!record)return fail('Certificate not found.',404);
  const now=Date.now();
  await env.DB.batch([
   env.DB.prepare("INSERT INTO lms_certificate_events(id,organization_id,certificate_id,action,actor_user_id,reason,created_at) SELECT ?1,?2,id,'revoked',?3,?4,?5 FROM lms_certificates WHERE organization_id=?2 AND id=?6 AND revoked_at IS NULL").bind(crypto.randomUUID(),a.organizationId,a.userId,reason,now,record.id),
   env.DB.prepare('UPDATE lms_certificates SET revoked_at=?1,revoked_by=?2,revocation_reason=?3 WHERE organization_id=?4 AND id=?5 AND revoked_at IS NULL').bind(now,a.userId,reason,a.organizationId,record.id)
  ]);
  return Response.json({ok:true,message:'Certificate revoked. Its reference and history are retained.'});
 }
 return fail('Invalid certificate action.');
}
