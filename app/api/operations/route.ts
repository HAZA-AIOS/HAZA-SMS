import { env } from "cloudflare:workers";
import { authorize, canAccessCampus } from "../../../lib/authorization";
import { enforceRateLimit, requireSameOrigin } from "../../../lib/security";

export const dynamic = "force-dynamic";
const categories = new Set(["library", "assets", "transport", "visitors", "requests", "documents", "medical", "discipline", "events"]);
const statuses = new Set(["open", "in_progress", "issued", "scheduled", "resolved", "completed", "returned", "closed", "cancelled"]);
const clean = (value: unknown, max = 500) => String(value ?? "").trim().slice(0, max);

export async function GET() {
  const auth = await authorize("operations.view");
  if (!auth) return Response.json({ error: "You do not have permission to view operations." }, { status: 403 });
  if(!auth.activeCampusId&&!auth.organizationWide)return Response.json({error:"Select an authorized campus."},{status:403});
  const scope = auth.activeCampusId ? " AND (r.campus_id=?2 OR r.campus_id IS NULL)" : "";
  const statement = env.DB.prepare(`SELECT r.*,json_extract(r.details_json,'$.assetEvent') asset_event,c.name campus_name,u.display_name created_by_name FROM operation_records r LEFT JOIN campuses c ON c.id=r.campus_id JOIN users u ON u.id=r.created_by WHERE r.organization_id=?1${scope} ORDER BY CASE r.status WHEN 'open' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END,r.updated_at DESC LIMIT 500`);
  const records = auth.activeCampusId ? await statement.bind(auth.organizationId, auth.activeCampusId).all() : await statement.bind(auth.organizationId).all();
  const assetOptions=auth.permissions.has("operations.manage") ? await env.DB.prepare(`SELECT id,title,reference_code,campus_id
    FROM operation_records WHERE organization_id=?1 AND category='assets' AND status!='cancelled'
      AND json_extract(details_json,'$.assetEvent')='register' AND (?2 IS NULL OR campus_id=?2)
    ORDER BY title,reference_code,id`).bind(auth.organizationId,auth.activeCampusId||null).all() : {results:[]};
  return Response.json({ assetOptions:assetOptions.results,records: records.results, campuses: auth.campuses.filter(c=>!auth.activeCampusId||c.id===auth.activeCampusId), activeCampusId: auth.activeCampusId, canManage: auth.permissions.has("operations.manage") }, { headers: { "cache-control": "private, no-store" } });
}

export async function POST(request: Request) {
  const sameOrigin = requireSameOrigin(request); if (sameOrigin) return sameOrigin;
  const auth = await authorize("operations.manage");
  if (!auth) return Response.json({ error: "You do not have permission to manage operations." }, { status: 403 });
  if (!await enforceRateLimit(auth, "operations.create", 100, 300)) return Response.json({ error: "Too many changes. Try again shortly." }, { status: 429 });
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const category = clean(body?.category, 30), title = clean(body?.title, 180), campusId = clean(body?.campusId, 80) || auth.activeCampusId;
  if (!categories.has(category) || !title || (campusId && !canAccessCampus(auth, campusId))) return Response.json({ error: "Enter a title and choose a valid category and campus." }, { status: 400 });
  const id = crypto.randomUUID();
  const assetEvent=category==="assets"?clean(body?.assetEvent,20):"";
  if(assetEvent&&!["register","depreciation","disposal"].includes(assetEvent))return Response.json({error:"Choose a valid asset entry type."},{status:400});
  const linked=assetEvent==="depreciation"||assetEvent==="disposal";
  const parentId=linked?clean(body?.assetId,100):"",reference=clean(body?.referenceCode,80);
  const effectiveOn=clean(body?.effectiveOn,10),number=body?.amount==null||String(body.amount).trim()===""?null:Number(body.amount);
  const rawDate=Date.parse(effectiveOn+"T00:00:00Z");
  if(assetEvent){
    if((auth.activeCampusId&&campusId!==auth.activeCampusId)||(!auth.organizationWide&&!campusId)||(campusId&&!auth.campuses.some(c=>c.id===campusId)))return Response.json({error:"Choose the selected campus for this asset entry."},{status:403});
    if(!reference || (linked&&!parentId) || !/^\d{4}-\d{2}-\d{2}$/.test(effectiveOn) || !Number.isFinite(rawDate) || new Date(rawDate).toISOString().slice(0,10)!==effectiveOn)
      return Response.json({error:"Enter the record reference and a valid effective date, and choose the registered asset for an event."},{status:400});
    if((number!==null&&(!Number.isFinite(number)||number<0))||(assetEvent==="depreciation"&&!(number&&number>0)))
      return Response.json({error:"Enter a positive depreciation amount or a valid non-negative recorded amount."},{status:400});
  }
  const assetDetails=assetEvent?JSON.stringify({assetEvent,effectiveOn,...(linked?{assetId:parentId}:{})}):"{}";
  const fields=[id,auth.organizationId,campusId||null,category,title,reference||null,clean(body?.personName,160)||null,clean(body?.assignedTo,160)||null,
    assetEvent?"completed":statuses.has(String(body?.status))?String(body?.status):"open",["low","normal","high","urgent"].includes(String(body?.priority))?String(body?.priority):"normal",
    clean(body?.dueOn,10)||null,Number.isFinite(Number(body?.quantity))?Number(body?.quantity):null,number!==null&&Number.isFinite(number)?number:null,clean(body?.notes,3000)||null,assetDetails,auth.userId];
  // Recheck references and asset lifecycle in the insert, including concurrent submissions.
  const conditions=assetEvent?` WHERE NOT EXISTS(
      SELECT 1 FROM operation_records prior WHERE prior.organization_id=?2 AND prior.campus_id IS ?3 AND prior.category='assets' AND prior.status!='cancelled'
      AND prior.reference_code=?6 COLLATE NOCASE AND json_extract(prior.details_json,'$.assetEvent')=?17)
    AND (?18='' OR EXISTS(SELECT 1 FROM operation_records a WHERE a.id=?18 AND a.organization_id=?2 AND a.campus_id IS ?3 AND a.category='assets' AND a.status!='cancelled'
      AND json_extract(a.details_json,'$.assetEvent')='register' AND json_extract(a.details_json,'$.effectiveOn')<=?19))
    AND (?18='' OR NOT EXISTS(SELECT 1 FROM operation_records x WHERE x.organization_id=?2 AND x.campus_id IS ?3 AND x.category='assets' AND x.status!='cancelled'
      AND json_extract(x.details_json,'$.assetId')=?18 AND ((json_extract(x.details_json,'$.assetEvent')='disposal' AND (?17='disposal' OR json_extract(x.details_json,'$.effectiveOn')<?19))
        OR (?17='disposal' AND json_extract(x.details_json,'$.assetEvent')='depreciation' AND json_extract(x.details_json,'$.effectiveOn')>?19))))`:"";
  const result=await env.DB.batch([
    env.DB.prepare("INSERT INTO operation_records (id,organization_id,campus_id,category,title,reference_code,person_name,assigned_to,status,priority,due_on,quantity,amount,notes,details_json,created_by) SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16"+conditions)
      .bind(...fields,...(assetEvent?[assetEvent,parentId,effectiveOn]:[])),
    env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) SELECT ?1,?2,?3,?4,'operations.record.create','operation_record',?5,'success',?6 WHERE EXISTS (SELECT 1 FROM operation_records WHERE id=?5 AND organization_id=?2)").bind(crypto.randomUUID(),auth.organizationId,campusId||null,auth.userId,id,JSON.stringify({category,...(assetEvent?{assetEvent}:{})})),
  ]);
  if(!result[0].meta.changes)return Response.json({error:"Check the reference, selected asset and event date. References must be unique for the same entry type and campus, and events must fall within the asset’s registered life."},{status:409});
  return Response.json({ ok: true, id });
}

export async function PATCH(request: Request) {
  const sameOrigin = requireSameOrigin(request); if (sameOrigin) return sameOrigin;
  const auth = await authorize("operations.manage");
  if (!auth) return Response.json({ error: "You do not have permission to manage operations." }, { status: 403 });
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const id = clean(body?.id, 80), status = clean(body?.status, 30);
  if (!id || !statuses.has(status)) return Response.json({ error: "Choose a valid status." }, { status: 400 });
  const current = await env.DB.prepare("SELECT campus_id,json_extract(details_json,'$.assetEvent') asset_event FROM operation_records WHERE id=?1 AND organization_id=?2").bind(id, auth.organizationId).first<{campus_id:string|null;asset_event:string|null}>();
  if (!current || (current.campus_id && !canAccessCampus(auth, current.campus_id))) return Response.json({ error: "Record not found in your campus scope." }, { status: 404 });
  if(current.asset_event)return Response.json({error:"Recorded fixed-asset entries retain their original status."},{status:409});
  await env.DB.batch([
    env.DB.prepare("UPDATE operation_records SET status=?1,closed_at=CASE WHEN ?1 IN ('resolved','completed','returned','closed','cancelled') THEN unixepoch()*1000 ELSE NULL END,updated_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3").bind(status, id, auth.organizationId),
    env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'operations.record.status','operation_record',?5,'success',?6)").bind(crypto.randomUUID(), auth.organizationId, current.campus_id, auth.userId, id, JSON.stringify({ status })),
  ]);
  return Response.json({ ok: true });
}
