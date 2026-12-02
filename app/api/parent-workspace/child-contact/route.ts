import { env } from "cloudflare:workers";
import { authorize } from "../../../../lib/authorization";
import { enforceRateLimit, requireSameOrigin } from "../../../../lib/security";
import { childContactSubject, loadChildContact, saveChildContact, validateChildContact } from "../../../../lib/parent-child-contact";
export const dynamic = "force-dynamic";
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const forbidden=()=>json({error:"Only a linked legal guardian with academic access can edit this child’s contact details."},403);
const childId=(r:Request)=>new URL(r.url).searchParams.get("studentId")||"";
export async function GET(request:Request){
  const auth=await authorize("portal.view"),id=childId(request);
  if(!auth || !childContactSubject(auth,id))return forbidden();
  const contact=await loadChildContact(env.DB,auth,id);
  return contact?json({contact}):forbidden();
}
export async function PATCH(request:Request){
  const sameOrigin=requireSameOrigin(request);
  if(sameOrigin)return sameOrigin;
  const auth=await authorize("portal.view"),id=childId(request);
  if(!auth || !childContactSubject(auth,id))return forbidden();
  if(!await enforceRateLimit(auth,"student.family_contact.update",20,300))
    return json({error:"Too many edits. Try again in a few minutes."},429);
  if(!await loadChildContact(env.DB,auth,id))return forbidden();
  const proposed=validateChildContact(await request.json().catch(()=>null));
  if(!proposed)return json({error:"Enter a valid mobile number, email and home address, or leave a field blank."},400);
  const saved=await saveChildContact(env.DB,auth,id,proposed);
  return saved?json({contact:saved}):json({error:"This contact record changed or is no longer available. Reopen it before saving again."},409);
}
