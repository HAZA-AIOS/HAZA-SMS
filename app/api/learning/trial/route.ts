import {env} from 'cloudflare:workers';
import {authorize} from '../../../../lib/authorization';
import {requireSameOrigin,enforceRateLimit} from '../../../../lib/security';
import {createLearningTrial,trialStatus} from '../../../../lib/learning-trial';
import {createCurriculumExamples,curriculumExamplesStatus} from '../../../../lib/lms-curriculum-examples';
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
 if(body.action==='create_curriculum_examples'){try{return Response.json(await createCurriculumExamples(env.DB,a.organizationId,a.userId),{headers});}catch(e){return fail(e instanceof Error?e.message:'Unable to prepare curriculum examples.',409);}}
 const campus=await env.DB.prepare("SELECT id FROM campuses WHERE organization_id=?1 AND status='active' AND (?2='' OR id=?2) ORDER BY is_main DESC,id LIMIT 1").bind(a.organizationId,a.activeCampusId||'').first<{id:string}>();
 if(!campus)return fail('An active campus is required.');
 const roles:Record<string,string>={};
 const includeAccounts=body.action==='create_trial_accounts';
 for(const key of includeAccounts?['teacher','student','parent']:[]){
  const role=await env.DB.prepare('SELECT id FROM roles WHERE organization_id=?1 AND key=?2').bind(a.organizationId,key).first<{id:string}>();if(!role)return fail('Configure the '+key+' role in Access Control first.');
  const permissions=await env.DB.prepare('SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id WHERE rp.role_id=?1').bind(role.id).all<{code:string}>();
  if(permissions.results.some(p=>!a.permissions.has(p.code)))return fail('You cannot assign a trial role with permissions you do not hold.',403);roles[key]=role.id;
 }
 try{return Response.json(await createLearningTrial(env.DB,a.organizationId,a.userId,campus.id,roles,includeAccounts),{headers});}
 catch(error){console.error('Learning trial setup failed',error);return fail('Trial setup could not finish. Existing records were not reset. Reload and retry; contact the administrator if it persists.',409);}
}
