import {env} from "cloudflare:workers";
import {authorize, requireCampusAccess} from "../../../../lib/authorization";
import {enforceRateLimit, requireSameOrigin} from "../../../../lib/security";
import {campusAssetLabels, officialAssetLabels, isAwardAsset} from "../../../../lib/institution-profile";

export const dynamic = "force-dynamic";
const error = (message:string, status:number) => Response.json({error:message},{status});
const maxBytes = 10 * 1024 * 1024;

function awardCaptionUpdate(organization:string, type:string, caption:string) {
  return env.DB.prepare(`UPDATE organization_settings
    SET institution_details_json=json_set(institution_details_json,?2,?3), updated_at=unixepoch()*1000
    WHERE organization_id=?1`).bind(organization, "$.awardCaptions."+type, caption.trim());
}

function matchesFileType(bytes:Uint8Array, type:string) {
  const header = type==="image/png" ? [137,80,78,71,13,10,26,10]
    : type==="image/jpeg" ? [255,216,255] : [37,80,68,70,45];
  return header.every((value,index)=>bytes[index]===value);
}

export async function POST(request:Request) {
  const origin=requireSameOrigin(request); if(origin)return origin;
  const auth=await authorize("settings.edit"); if(!auth)return error("Settings permission is required.",403);
  if(!await enforceRateLimit(auth,"asset.upload",20,300))return error("Upload limit reached. Try again later.",429);
  const data=await request.formData().catch(()=>null); if(!data)return error("Choose a file to upload.",400);
  const file=data.get("file"), type=String(data.get("assetType")??""), campusId=String(data.get("campusId")??"").trim()||null;
  if(!Object.hasOwn(officialAssetLabels,type))return error("Choose an official file type.",400);
  if(campusId && !Object.hasOwn(campusAssetLabels,type))return error("Upload this file in School Profile.",400);
  if(!campusId && !auth.organizationWide)return error("School-wide settings permission is required.",403);
  if(campusId){
    const denied=await requireCampusAccess(auth,campusId,"asset.upload"); if(denied)return denied;
    const campus=await env.DB.prepare("SELECT id FROM campuses WHERE id=?1 AND organization_id=?2").bind(campusId,auth.organizationId).first();
    if(!campus)return error("Campus not found.",404);
  }
  const caption=data.get("caption");
  if(caption!==null && (!isAwardAsset(type)||typeof caption!=="string"||caption.trim().length>100))
    return error("Award captions may contain up to 100 characters.",400);
  if(!(file instanceof File)||file.size<1||file.size>maxBytes)return error("Choose a file up to 10 MB.",400);
  const handbook=type==="student_handbook";
  if(handbook ? file.type!=="application/pdf" : !["image/png","image/jpeg"].includes(file.type))
    return error(handbook?"Choose a PDF handbook.":"Choose a PNG or JPEG image.",400);
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(!matchesFileType(bytes,file.type))return error("The file contents do not match the selected format.",400);

  const id=crypto.randomUUID(), originalName=file.name.slice(0,255);
  const safeName=originalName.replace(/[^a-zA-Z0-9._-]+/g,"-").slice(-100)||"asset";
  const key=`organizations/${auth.organizationId}/campuses/${campusId??"school"}/${type}/${id}-${safeName}`;
  await env.BUCKET.put(key,bytes,{httpMetadata:{contentType:file.type}});
  try{
    const statements=[
      env.DB.prepare("INSERT INTO storage_assets (id,organization_id,campus_id,asset_type,r2_key,original_name,content_type,size_bytes,uploaded_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)").bind(id,auth.organizationId,campusId,type,key,originalName,file.type,file.size,auth.userId),
      env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'asset.upload','storage_asset',?5,'success')").bind(crypto.randomUUID(),auth.organizationId,campusId,auth.userId,id),
    ];
    if(typeof caption==="string")statements.push(awardCaptionUpdate(auth.organizationId,type,caption));
    await env.DB.batch(statements);
  }catch(cause){await env.BUCKET.delete(key);throw cause;}
  return Response.json({ok:true,asset:{id,asset_type:type,campus_id:campusId,original_name:originalName}});
}

export async function PATCH(request:Request) {
  const origin=requireSameOrigin(request); if(origin)return origin;
  const auth=await authorize("settings.edit");
  if(!auth?.organizationWide)return error("School-wide settings permission is required.",403);
  const body=await request.json().catch(()=>null);
  if(!isAwardAsset(body?.assetType)||body?.campusId||typeof body?.caption!=="string"||body.caption.trim().length>100)
    return error("Choose a school position award and enter up to 100 characters.",400);
  await env.DB.batch([
    awardCaptionUpdate(auth.organizationId,body.assetType,body.caption),
    env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,'settings.award_caption','school_award',?4,'success')").bind(crypto.randomUUID(),auth.organizationId,auth.userId,body.assetType),
  ]);
  return Response.json({ok:true});
}
