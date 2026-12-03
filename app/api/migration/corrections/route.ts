import {env} from 'cloudflare:workers';
import {authorize,requireCampusAccess} from '../../../../lib/authorization';
import {requireSameOrigin,enforceRateLimit} from '../../../../lib/security';
import {personFor} from '../../../../lib/person-history-posting';
import {reviewStaffCorrection,applyStaffCorrection} from '../../../../lib/history-corrections';
export const dynamic='force-dynamic';
async function context(request:Request){
 const auth=await authorize();
 if(!auth?.organizationWide||!auth.permissions.has('settings.edit')||!auth.permissions.has('staff.financial'))return {error:Response.json({error:'Organization-wide migration and staff financial permissions are required.'},{status:403})};
 const reference=(new URL(request.url).searchParams.get('reference')||'').trim().toUpperCase();
 if(!reference||reference.length>40)return {error:Response.json({error:'Enter the exact employee number.'},{status:400})};
 const person=await personFor(env.DB,auth.organizationId,'staff',reference);if(!person || (auth.activeCampusId && person.campus_id!==auth.activeCampusId))return {error:Response.json({error:'Employee not found.'},{status:404})};
 const denied=await requireCampusAccess(auth,person.campus_id,'migration.correct');if(denied)return {error:denied};
 return {auth,person};
}
export async function GET(request:Request){
 const c=await context(request);if(c.error)return c.error;
 try{return Response.json(await reviewStaffCorrection(env.DB,c.auth!.organizationId,c.person!),{headers:{'cache-control':'private, no-store'}});}catch(e){return Response.json({error:(e as Error).message},{status:409});}
}
export async function POST(request:Request){
 const origin=requireSameOrigin(request);if(origin)return origin;
 const c=await context(request);if(c.error)return c.error;
 if(!await enforceRateLimit(c.auth!,'migration.correct',10,600))return Response.json({error:'Correction limit reached. Try again later.'},{status:429});
 const body=await request.json().catch(()=>null);
 if(typeof body?.fingerprint!=='string'||typeof body?.reason!=='string')return Response.json({error:'Review the correction and give a reason.'},{status:400});
 try{return Response.json(await applyStaffCorrection(env.DB,c.auth!.organizationId,c.auth!.userId,c.person!,body.fingerprint,body.reason));}catch(e){return Response.json({error:(e as Error).message},{status:409});}
}
