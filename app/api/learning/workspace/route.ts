import {env} from 'cloudflare:workers';
import {authorize} from '../../../../lib/authorization';
import {learningWorkspace,type WorkspaceFilters} from '../../../../lib/learning-workspace';
export const dynamic='force-dynamic';
export async function GET(request:Request){
 const a=await authorize('learning.view');
 if(!a)return Response.json({error:'Permission denied.'},{status:403});
 const q=new URL(request.url).searchParams,f:WorkspaceFilters={};
 for(const key of ['campusId','academicYearId','classId','sectionId','subjectId','studentId'] as const){const value=q.get(key)||'';if(value.length>80)return Response.json({error:'Invalid workspace filter.'},{status:400});f[key]=value;}
 try{return Response.json(await learningWorkspace(env.DB,a,f),{headers:{'cache-control':'private, no-store'}});}
 catch{return Response.json({error:'This learning view is unavailable. Clear filters or refresh your school session.'},{status:409,headers:{'cache-control':'private, no-store'}});}
}
