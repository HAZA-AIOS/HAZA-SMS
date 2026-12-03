import {env} from 'cloudflare:workers';
import {authorize,requireCampusAccess} from '../../../../lib/authorization';
import {requireSameOrigin} from '../../../../lib/security';
import {personFor,pendingHistory,postPersonHistory} from '../../../../lib/person-history-posting';
export const dynamic='force-dynamic';
async function context(request:Request){
 const auth=await authorize();if(!auth?.organizationWide||!auth.permissions.has('settings.edit'))return {error:Response.json({error:'Organization-wide migration permission is required.'},{status:403})};
 const p=new URL(request.url).searchParams,kind=p.get('kind'),reference=(p.get('reference')||'').trim().toUpperCase();
 if(!['student','staff'].includes(kind||'')||!reference||reference.length>40)return {error:Response.json({error:'Choose a person type and exact official number.'},{status:400})};
 if(!auth.permissions.has(kind==='staff'?'staff.financial':'fees.view'))return {error:Response.json({error:'Financial history permission is required.'},{status:403})};
 const person=await personFor(env.DB,auth.organizationId,kind as 'student'|'staff',reference);if(!person || (auth.activeCampusId && person.campus_id!==auth.activeCampusId))return {error:Response.json({error:'Official number not found.'},{status:404})};
 const denied=await requireCampusAccess(auth,person.campus_id,'migration.post');if(denied)return {error:denied};
 const batches=await pendingHistory(env.DB,auth.organizationId,kind as 'student'|'staff',reference);
 return {auth,person,batches,kind:kind as 'student'|'staff'};
}
export async function GET(request:Request){const c=await context(request);if(c.error)return c.error;return Response.json({person:c.person,batches:c.batches,rows:c.batches!.reduce((n,b)=>n+b.total_rows,0)},{headers:{'cache-control':'private, no-store'}});}
export async function POST(request:Request){const origin=requireSameOrigin(request);if(origin)return origin;const c=await context(request);if(c.error)return c.error;
 const body=await request.json().catch(()=>null);const expected=body?.batchIds;
 if(!Array.isArray(expected)||expected.length!==c.batches!.length||c.batches!.some(b=>!expected.includes(b.id)))return Response.json({error:'The pending batch selection changed. Review again before posting.'},{status:409});
 try{const counts=await postPersonHistory(env.DB,c.auth!.organizationId,c.auth!.userId,c.kind!,c.person!,c.batches!);return Response.json({ok:true,person:c.person,counts,batches:c.batches!.length,rows:Object.values(counts).reduce((n,v)=>n+v,0)});}catch(error){return Response.json({error:(error as Error).message},{status:409});}}
