import {env} from 'cloudflare:workers';
import {authorize} from '../../../../lib/authorization';
import {requireSameOrigin,enforceRateLimit} from '../../../../lib/security';
import {trialStatus} from '../../../../lib/learning-trial';
import {curriculumExamplesStatus} from '../../../../lib/lms-curriculum-examples';
export const dynamic='force-dynamic';
const headers={'cache-control':'private, no-store'};
const fail=(error:string,status=400)=>Response.json({error},{status,headers});
async function admin(){const a=await authorize('lms.settings.manage');return a&&a.organizationWide&&!a.linkedStudentId&&!a.linkedGuardianId&&['users.create','lms.plan','lms.review','assignments.manage'].every(p=>a.permissions.has(p))?a:null;}
export async function GET(){const a=await admin();if(!a)return fail('Organization-wide learning and account administration permissions are required.',403);return Response.json({...await trialStatus(env.DB,a.organizationId),examples:await curriculumExamplesStatus(env.DB,a.organizationId)},{headers});}
export async function POST(request:Request){
 const origin=requireSameOrigin(request);if(origin)return origin;
 const a=await admin();if(!a)return fail('Organization-wide learning and account administration permissions are required.',403);
 if(!await enforceRateLimit(a,'learning.trial.create',3,3600))return fail('Trial setup limit reached. Try again later.',429);
 const body=await request.json().catch(()=>null);if(!['create_fictional_trial','create_trial_accounts','create_curriculum_examples'].includes(body?.action))return fail('Choose the fictional trial setup action.');
 return fail('Fictional records are available in the separate demo school at /demo.',409);
}
