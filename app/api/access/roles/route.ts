import { env } from "cloudflare:workers";
import { authorize } from "../../../../lib/authorization";
import { enforceRateLimit, requireSameOrigin } from "../../../../lib/security";

export const dynamic="force-dynamic";
const clean=(v:unknown,n=100)=>typeof v==="string"?v.trim().slice(0,n):"";

export async function POST(request:Request){
  const origin=requireSameOrigin(request);if(origin)return origin;
  const auth=await authorize("roles.manage");
  if(!auth) return Response.json({error:"You do not have permission to manage roles."},{status:403});
  if(!await enforceRateLimit(auth,"role.manage",10,300)) return Response.json({error:"Role management limit reached. Try again later."},{status:429});
  if(request.headers.get("sec-fetch-site")&&request.headers.get("sec-fetch-site")!=="same-origin") return Response.json({error:"Cross-site requests are blocked."},{status:403});
  const body=await request.json().catch(()=>null) as Record<string,unknown>|null;
  const action=clean(body?.action)||"create",name=clean(body?.name),scope=clean(body?.scope),targetRoleId=clean(body?.roleId);
  const permissionCodes=Array.isArray(body?.permissionCodes)?body.permissionCodes.map(value=>clean(value)).filter(Boolean):[clean(body?.permissionCode)].filter(Boolean);
  if(action==="delete"){
    const role=await env.DB.prepare("SELECT id,is_system FROM roles WHERE id=?1 AND organization_id=?2").bind(targetRoleId,auth.organizationId).first<{id:string;is_system:number}>();
    if(!role||role.is_system)return Response.json({error:"System roles cannot be deleted."},{status:400});
    const assigned=await env.DB.prepare("SELECT count(*) total FROM membership_roles WHERE role_id=?1").bind(targetRoleId).first<{total:number}>();if(assigned?.total)return Response.json({error:"Reassign this role's users before deleting it."},{status:409});
    await env.DB.batch([env.DB.prepare("DELETE FROM roles WHERE id=?1 AND organization_id=?2").bind(targetRoleId,auth.organizationId),env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,'role.delete','role',?4,'success')").bind(crypto.randomUUID(),auth.organizationId,auth.userId,targetRoleId)]);return Response.json({ok:true});
  }
  if(name.length<3||!["organization","campus","class","self"].includes(scope)) return Response.json({error:"Enter a valid role name and scope."},{status:400});
  if(!permissionCodes.length)return Response.json({error:"Select at least one permission."},{status:400});
  const placeholders=permissionCodes.map((_,index)=>`?${index+1}`).join(","),permissionRows=await env.DB.prepare(`SELECT id,code FROM permissions WHERE code IN (${placeholders})`).bind(...permissionCodes).all<{id:string;code:string}>();
  if(permissionRows.results.length!==new Set(permissionCodes).size)return Response.json({error:"One or more permissions are invalid."},{status:400});
  if(permissionCodes.some(code=>!auth.permissions.has(code)))return Response.json({error:"A role cannot grant permissions you do not hold."},{status:403});
  if(action==="update"){
    const role=await env.DB.prepare("SELECT id,key,is_system FROM roles WHERE id=?1 AND organization_id=?2").bind(targetRoleId,auth.organizationId).first<{id:string;key:string;is_system:number}>();if(!role)return Response.json({error:"Role not found."},{status:404});if(role.key==="super_administrator")return Response.json({error:"The Super Administrator role is protected and cannot be edited."},{status:400});
    await env.DB.batch([env.DB.prepare("UPDATE roles SET name=?1,scope=?2,updated_at=unixepoch()*1000 WHERE id=?3 AND organization_id=?4").bind(name,scope,targetRoleId,auth.organizationId),env.DB.prepare("DELETE FROM role_permissions WHERE role_id=?1").bind(targetRoleId),...permissionRows.results.map(permission=>env.DB.prepare("INSERT INTO role_permissions (role_id,permission_id) VALUES (?1,?2)").bind(targetRoleId,permission.id)),env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,'role.update','role',?4,'success',?5)").bind(crypto.randomUUID(),auth.organizationId,auth.userId,targetRoleId,JSON.stringify({name,scope,permissionCodes}))]);return Response.json({ok:true});
  }
  const key=name.toLowerCase().replace(/[^a-z0-9]+/g,"_").replace(/^_|_$/g,"").slice(0,48);
  const exists=await env.DB.prepare("SELECT id FROM roles WHERE organization_id=?1 AND key=?2").bind(auth.organizationId,key).first();
  if(exists) return Response.json({error:"A role with this name already exists."},{status:409});
  const roleId=crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO roles (id,organization_id,key,name,scope,is_system) VALUES (?1,?2,?3,?4,?5,0)").bind(roleId,auth.organizationId,key,name,scope),
    ...permissionRows.results.map(permission=>env.DB.prepare("INSERT INTO role_permissions (role_id,permission_id) VALUES (?1,?2)").bind(roleId,permission.id)),
    env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,'role.create','role',?4,'success',?5)").bind(crypto.randomUUID(),auth.organizationId,auth.userId,roleId,JSON.stringify({name,scope,permissionCodes})),
  ]);
  return Response.json({ok:true});
}
