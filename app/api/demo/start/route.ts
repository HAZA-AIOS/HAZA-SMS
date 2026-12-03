import {env} from "cloudflare:workers";
import {getChatGPTUser} from "../../../chatgpt-auth";
import {requireSameOrigin} from "../../../../lib/security";
import {demoWindow} from "../../../../lib/demo-access";
export async function POST(request:Request) {
  const blocked=requireSameOrigin(request);
  if(blocked)return blocked;
  const user=await getChatGPTUser();
  if(!user)return Response.json({error:"Sign in to start your demo."},{status:401});
  await demoWindow(env.DB,user.email,true);
  return Response.redirect(new URL("/demo",request.url),303);
}
