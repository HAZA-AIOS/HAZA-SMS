import { env } from "cloudflare:workers";
import { authorize } from "../../../../lib/authorization";
import { enforceRateLimit, requireSameOrigin } from "../../../../lib/security";
import { loadStudentPersonalProfile, saveStudentPersonalProfile, studentProfileSubject, validateStudentProfile } from "../../../../lib/student-personal-profile";

export const dynamic = "force-dynamic";
const json = (data:unknown,status=200) => Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
const denied = () => json({error:"This feature is only available from your own active student account."},403);

export async function GET() {
  const auth=await authorize();
  if(!auth || !studentProfileSubject(auth))return denied();
  const profile=await loadStudentPersonalProfile(env.DB,auth);
  return profile ? json({profile}) : denied();
}

export async function PATCH(request:Request) {
  const origin=requireSameOrigin(request);
  if(origin)return origin;
  const auth=await authorize();
  if(!auth || !studentProfileSubject(auth))return denied();
  if(!await enforceRateLimit(auth,"account.student_profile.update",20,300))
    return json({error:"Too many updates. Wait a few minutes and try again."},429);
  const parsed=validateStudentProfile(await request.json().catch(()=>null));
  if(!parsed.value)return json({error:parsed.error},400);
  if(!await saveStudentPersonalProfile(env.DB,auth,parsed.value))return denied();
  return json({ok:true,profile:parsed.value});
}
