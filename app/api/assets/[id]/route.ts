import {isRestrictedOfficialAsset,officialAssetLabels} from "../../../../lib/institution-profile";
import {familyChildren} from '../../../../lib/family-access';
import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../../lib/authorization";

export const dynamic="force-dynamic";
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){
  const auth=await authorize();if(!auth || (!auth.linkedStudentId && !auth.linkedGuardianId && !auth.permissions.has("assets.download") && !auth.permissions.has("settings.edit")))return Response.json({error:"You do not have permission to download files."},{status:403});
  const {id}=await params;
  const asset=await env.DB.prepare("SELECT asset_type,r2_key,original_name,content_type,campus_id FROM storage_assets WHERE id=?1 AND organization_id=?2").bind(id,auth.organizationId).first<{asset_type:string;r2_key:string;original_name:string;content_type:string;campus_id:string|null}>();
  if(!asset)return Response.json({error:"File not found."},{status:404});
  if(!auth.linkedStudentId && !auth.linkedGuardianId && !auth.permissions.has("assets.download") && !Object.hasOwn(officialAssetLabels,asset.asset_type))
    return Response.json({error:"You do not have permission to download files."},{status:403});
  if(isRestrictedOfficialAsset(asset.asset_type) && (!auth.permissions.has("settings.edit") || (!asset.campus_id && !auth.organizationWide)))
    return Response.json({error:"School settings permission is required to access this official file."},{status:403});
  if(asset.campus_id){const denied=await requireCampusAccess(auth,asset.campus_id,"asset.download");if(denied)return denied;}
  if(auth.linkedStudentId && !auth.organizationWide){
    if(!auth.permissions.has("portal.view"))return Response.json({error:"File not found."},{status:404});
    const visible=await env.DB.prepare(`SELECT id FROM learning_resources r WHERE r.organization_id=?1 AND r.asset_id=?2 AND r.status='published' AND EXISTS(SELECT 1 FROM enrollments e WHERE e.organization_id=r.organization_id AND e.student_id=?3 AND e.status='active' AND (r.campus_id IS NULL OR r.campus_id=e.campus_id) AND (r.academic_year_id IS NULL OR r.academic_year_id=e.academic_year_id) AND (r.class_id IS NULL OR r.class_id=e.class_id) AND (r.section_id IS NULL OR r.section_id=e.section_id))
      UNION ALL SELECT f.id FROM submission_attachments f JOIN assignment_submissions s ON s.id=f.submission_id AND s.organization_id=f.organization_id WHERE f.organization_id=?1 AND f.asset_id=?2 AND s.student_id=?3
      UNION ALL SELECT e.id FROM portfolio_entries e JOIN student_portfolios p ON p.id=e.portfolio_id AND p.organization_id=e.organization_id WHERE e.organization_id=?1 AND e.asset_id=?2 AND p.student_id=?3 LIMIT 1`).bind(auth.organizationId,id,auth.linkedStudentId).first();
    if(!visible)return Response.json({error:"File not found."},{status:404});
  }
  if(auth.linkedGuardianId&&!auth.organizationWide){
    const children=(await familyChildren(env.DB,auth)).filter(c=>c.receives_academic===1);let allowed=false;
    for(const child of children){
      const visible=await env.DB.prepare(`SELECT r.id FROM learning_resources r WHERE r.organization_id=?1 AND r.asset_id=?2 AND r.status='published' AND EXISTS(SELECT 1 FROM enrollments e WHERE e.organization_id=r.organization_id AND e.student_id=?3 AND e.status='active' AND (r.campus_id IS NULL OR r.campus_id=e.campus_id) AND (r.academic_year_id IS NULL OR r.academic_year_id=e.academic_year_id) AND (r.class_id IS NULL OR r.class_id=e.class_id) AND (r.section_id IS NULL OR r.section_id=e.section_id)) UNION ALL SELECT f.id FROM submission_attachments f JOIN assignment_submissions s ON s.id=f.submission_id AND s.organization_id=f.organization_id WHERE f.organization_id=?1 AND f.asset_id=?2 AND s.student_id=?3 UNION ALL SELECT e.id FROM portfolio_entries e JOIN student_portfolios p ON p.id=e.portfolio_id AND p.organization_id=e.organization_id WHERE e.organization_id=?1 AND e.asset_id=?2 AND p.student_id=?3 AND p.status='published' AND e.status='approved' AND p.visibility IN ('guardians','school') AND e.visibility IN ('guardians','school') LIMIT 1`).bind(auth.organizationId,id,child.id).first();
      if(visible){allowed=true;break;}
    }
    if(!allowed)return Response.json({error:"File not found."},{status:404});
  }
  const object=await env.BUCKET.get(asset.r2_key);if(!object)return Response.json({error:"Stored file is unavailable."},{status:404});
  await env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,'asset.download','storage_asset',?4,'success')").bind(crypto.randomUUID(),auth.organizationId,auth.userId,id).run();
  const safeName=asset.original_name.replace(/["\\\r\n]/g,"_"),preview=new URL(request.url).searchParams.get("preview")==="1"&&asset.content_type.startsWith("image/");
  return new Response(object.body as unknown as ReadableStream<Uint8Array>,{headers:{"content-type":asset.content_type,"content-disposition":`${preview?"inline":"attachment"}; filename="${safeName}"`,"cache-control":"private, no-store","x-content-type-options":"nosniff"}});
}
