import {env} from 'cloudflare:workers';
import {authorize} from '../../../../lib/authorization';
import {requireSameOrigin,enforceRateLimit,safeMetadata} from '../../../../lib/security';
import {boundedBody,PublicFormError} from '../../../../lib/public-forms';
import {mediaBankAccess,questionMediaType} from '../../../../lib/question-media';
export const dynamic='force-dynamic';
const fail=(error:string,status=400)=>Response.json({error},{status,headers:{'cache-control':'private, no-store'}});
export async function POST(request:Request){
 const same=requireSameOrigin(request);if(same)return same;
 const a=await authorize('assignments.manage');if(!a)return fail('Question authoring permission is required.',403);
 if(!await enforceRateLimit(a,'learning.question.media.upload',20,300))return fail('Too many uploads. Please wait.',429);
 try{
  const bytes=await boundedBody(request,10*1024*1024+65536);
  const form=await new Response(bytes,{headers:{'content-type':request.headers.get('content-type')||''}}).formData(),bank=String(form.get('bankId')||''),description=String(form.get('description')||'').trim(),file=form.get('file');
  if(!await mediaBankAccess(env.DB,a,bank)||!await env.DB.prepare("SELECT id FROM lms_question_banks WHERE organization_id=?1 AND id=?2 AND status='active'").bind(a.organizationId,bank).first())return fail('Question bank is not available in your scope.',404);
  if(!description||description.length>1000||!(file instanceof File)||file.size<12||file.size>10*1024*1024)return fail('Provide an image/audio file up to 10 MB and a description up to 1,000 characters.');
  const content=new Uint8Array(await file.arrayBuffer()),kind=questionMediaType(content,file.type);
  if(!kind)return fail('Upload a valid PNG, JPEG, WebP, MP3, WAV or Ogg file. Other formats and external URLs are not supported.');
  const id=crypto.randomUUID(),key='organizations/'+a.organizationId+'/question-media/'+id,name=file.name.replace(/[\u0000-\u001f"\\]/g,'_').slice(0,200),now=Date.now();
  await env.BUCKET.put(key,content,{httpMetadata:{contentType:file.type}});
  try{await env.DB.batch([
   env.DB.prepare('INSERT INTO lms_question_media(id,organization_id,bank_id,r2_key,kind,content_type,size_bytes,original_name,description,created_by,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)').bind(id,a.organizationId,bank,key,kind,file.type,file.size,name,description,a.userId,now),
   env.DB.prepare("INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES(?1,?2,?3,?4,'learning.question.media.upload','question_media',?5,'success',?6)").bind(crypto.randomUUID(),a.organizationId,a.activeCampusId,a.userId,id,safeMetadata({bankId:bank,kind,bytes:file.size}))
  ]);}catch(e){await env.BUCKET.delete(key);throw e;}
  return Response.json({id,kind,description,name},{headers:{'cache-control':'private, no-store'}});
 }catch(e){return fail(e instanceof PublicFormError?e.message:'Question media could not be uploaded.',e instanceof PublicFormError?e.status:400);}
}
