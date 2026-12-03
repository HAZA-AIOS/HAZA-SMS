import {env} from "cloudflare:workers";
import {authorize} from "../../../../lib/authorization";

export const dynamic="force-dynamic";
const headers={"cache-control":"private, no-store"};

export async function GET(request:Request){
  const auth=await authorize("communications.view");
  const channel=new URL(request.url).searchParams.get("channel");
  if(channel!=="email"&&channel!=="whatsapp")return Response.json({error:"Choose a communication channel."},{status:400,headers});
  if(!auth?.organizationWide||auth.activeCampusId||auth.personalStaff||auth.personalParent||auth.personalStudent||
    !(auth.permissions.has(channel+".manage")||auth.permissions.has(channel+".send")))
    return Response.json({error:"Organization-wide channel access is required."},{status:403,headers});
  let source=channel==="email"
    ? "SELECT id,campus_id,subject label,status,created_at FROM email_message_logs WHERE organization_id=?1"
    : "SELECT id,campus_id,message_type label,status,created_at FROM whatsapp_message_logs WHERE organization_id=?1";
  if(channel==="whatsapp"){
    // The standalone delivery table is created on first use of a campus sender.
    const standalone=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='campus_whatsapp_delivery'").first();
    if(standalone)source+=" UNION ALL SELECT request_id,campus_id,template_name,status,created_at FROM campus_whatsapp_delivery WHERE organization_id=?1";
  }
  const [counts,deliveries]=await env.DB.batch<Record<string,unknown>>([
    env.DB.prepare(`SELECT count(*) total FROM (${source})`).bind(auth.organizationId),
    env.DB.prepare(`SELECT d.*,coalesce(c.name,(SELECT name FROM campuses WHERE organization_id=?1 AND is_main=1 LIMIT 1),'School') campus
      FROM (${source}) d LEFT JOIN campuses c ON c.organization_id=?1 AND c.id=d.campus_id ORDER BY d.created_at DESC,d.id LIMIT 100`).bind(auth.organizationId)
  ]);
  return Response.json({total:counts.results[0]?.total??0,deliveries:deliveries.results},{headers});
}
