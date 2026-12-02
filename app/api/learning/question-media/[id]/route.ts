import {env} from 'cloudflare:workers';
import {authorize} from '../../../../../lib/authorization';
import {mayReadQuestionMedia,mediaRange} from '../../../../../lib/question-media';
export const dynamic='force-dynamic';
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){
 const a=await authorize('assignments.view');if(!a)return new Response(null,{status:403});
 const {id}=await params;
 const media=await env.DB.prepare('SELECT * FROM lms_question_media WHERE organization_id=?1 AND id=?2').bind(a.organizationId,id).first<Record<string,any>>();
 if(!media||!await mayReadQuestionMedia(env.DB,a,media))return new Response(null,{status:404});
 let range:ReturnType<typeof mediaRange>;try{range=mediaRange(request.headers.get('range'),media.size_bytes);}catch{return new Response(null,{status:416,headers:{'content-range':'bytes */'+media.size_bytes}});}
 const object=await env.BUCKET.get(media.r2_key,range?{range}:undefined);if(!object)return new Response(null,{status:404});
 const headers:Record<string,string>={'content-type':media.content_type,'content-length':String(range?.length||media.size_bytes),'cache-control':'private, no-store','accept-ranges':'bytes','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"default-src 'none'; sandbox"};
 if(range)headers['content-range']='bytes '+range.offset+'-'+(range.offset+range.length-1)+'/'+media.size_bytes;
 return new Response(object.body as unknown as ReadableStream<Uint8Array>,{status:range?206:200,headers});
}
