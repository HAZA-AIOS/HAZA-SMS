import {loadOfficeStaffPersonalProfile} from "../../../../lib/staff-personal-profile";
import {staffProfileValues,staffFinancialValues,staffProfileFields,staffFinancialFields} from "../../../../lib/staff-profile";
import { env } from "cloudflare:workers";
import { authorize,requireCampusAccess } from "../../../../lib/authorization";
import { requireSameOrigin, safeMetadata } from "../../../../lib/security";
export const dynamic = "force-dynamic";
const clean = (v: unknown, n = 300) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const validDate = (v: string) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v);
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize("staff.view");
  if (!auth) return Response.json({ error: "Permission denied." }, { status: 403 });
  const { id } = await params,
    record = await env.DB.prepare("SELECT s.*,c.name campus_name FROM staff s JOIN campuses c ON c.id=s.campus_id WHERE s.id=?1 AND s.organization_id=?2").bind(id, auth.organizationId).first<Record<string, unknown>>();
  if (!record) return Response.json({ error: "Staff member not found." }, { status: 404 });
  const denied=auth.activeCampusId && auth.activeCampusId!==record.campus_id ? Response.json({error:"Record not found in this campus."},{status:404}) : await requireCampusAccess(auth,String(record.campus_id),"staff.profile");if(denied)return denied;
  if (!auth.permissions.has("staff.financial")) {
    delete record.bank_name;
    delete record.bank_account_title;
    delete record.bank_account_number;
    delete record.tax_number;
    delete record.base_salary;
    delete record.payroll_notes;
  }
  const [documents, qualifications, experience, transfers] = await Promise.all([env.DB.prepare("SELECT d.*,a.original_name,a.size_bytes,a.id asset_id FROM staff_documents d JOIN storage_assets a ON a.id=d.asset_id WHERE d.staff_id=?1 AND d.organization_id=?2 ORDER BY d.created_at DESC").bind(id, auth.organizationId).all(), env.DB.prepare("SELECT * FROM staff_qualifications WHERE staff_id=?1 AND organization_id=?2 ORDER BY completed_on DESC").bind(id, auth.organizationId).all(), env.DB.prepare("SELECT * FROM staff_experience WHERE staff_id=?1 AND organization_id=?2 ORDER BY started_on DESC").bind(id, auth.organizationId).all(), env.DB.prepare("SELECT e.*,fc.name from_campus_name,tc.name to_campus_name,u.display_name performed_by_name FROM staff_transfer_events e JOIN campuses fc ON fc.id=e.from_campus_id JOIN campuses tc ON tc.id=e.to_campus_id LEFT JOIN users u ON u.id=e.performed_by WHERE e.staff_id=?1 AND e.organization_id=?2 ORDER BY e.created_at DESC").bind(id, auth.organizationId).all()]);
  const personalProfile=auth.permissions.has("staff.edit") && !auth.personalStaff && !auth.personalStudent && !auth.personalParent
    ? await loadOfficeStaffPersonalProfile(env.DB,auth.organizationId,id) : null;
  return Response.json(
    {
      staff: record,
      personalProfile,
      documents: documents.results,
      qualifications: qualifications.results,
      experience: experience.results,
      transfers: transfers.results,
      canViewFinancial: auth.permissions.has("staff.financial"),
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const origin = requireSameOrigin(request);
    if (origin) return origin;
    const { id } = await params,
      b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!b) return Response.json({ error: "Invalid staff update request." }, { status: 400 });
    const action = clean(b.action, 20) || "save",
      auth = await authorize(action === "archive" || action === "restore" ? "staff.archive" : action === "financial" ? "staff.financial" : "staff.edit");
    if (!auth) return Response.json({ error: "Permission denied." }, { status: 403 });
    const current = await env.DB.prepare("SELECT campus_id,status FROM staff WHERE id=?1 AND organization_id=?2").bind(id, auth.organizationId).first<{ campus_id: string; status: string }>();
    if (!current) return Response.json({ error: "Staff member not found." }, { status: 404 });
    const denied=await requireCampusAccess(auth,current.campus_id,"staff.update");if(denied)return denied;
    if (action === "financial") {
      const baseSalary = b.baseSalary === "" || b.baseSalary == null ? null : Number(b.baseSalary);
      if (baseSalary !== null && (!Number.isFinite(baseSalary) || baseSalary < 0)) return Response.json({ error: "Base salary must be a valid amount of zero or more." }, { status: 400 });
      await env.DB.batch([env.DB.prepare("UPDATE staff SET bank_name=?1,bank_account_title=?2,bank_account_number=?3,tax_number=?4,base_salary=?5,payroll_notes=?6,updated_at=unixepoch()*1000 WHERE id=?7 AND organization_id=?8").bind(clean(b.bankName, 100) || null, clean(b.bankAccountTitle, 120) || null, clean(b.bankAccountNumber, 80) || null, clean(b.taxNumber, 80) || null, baseSalary, clean(b.payrollNotes, 600) || null, id, auth.organizationId), env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'staff.financial.update','staff',?5,'success')").bind(crypto.randomUUID(), auth.organizationId, current.campus_id, auth.userId, id)]);
      return Response.json({ ok: true });
    }
    if (action === "archive" || action === "restore") {
      const status = action === "archive" ? "archived" : "active";
      await env.DB.batch([env.DB.prepare("UPDATE staff SET status=?1,archived_at=?2,archived_by=?3,updated_at=unixepoch()*1000 WHERE id=?4 AND organization_id=?5").bind(status, action === "archive" ? Date.now() : null, action === "archive" ? auth.userId : null, id, auth.organizationId), env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,?5,'staff',?6,'success')").bind(crypto.randomUUID(), auth.organizationId, current.campus_id, auth.userId, `staff.${action}`, id)]);
      return Response.json({ ok: true, status });
    }
    const previous=await env.DB.prepare('SELECT * FROM staff WHERE id=?1 AND organization_id=?2').bind(id,auth.organizationId).first<Record<string,unknown>>();
    const merged:Record<string,unknown>={};for(const [key,column]of Object.entries(staffProfileFields))merged[key]=b[key]===undefined?String(previous?.[column]??''):b[key];
    let values:Record<string,string|number|null>;try{values=staffProfileValues(merged);}catch(error){return Response.json({error:(error as Error).message},{status:400});}
    if(!values.first_name||!values.phone||!values.designation||!values.joined_on)return Response.json({error:'Complete the required staff fields.'},{status:400});
    if(Object.keys(staffFinancialFields).some(key=>b[key]!==undefined)){
      if(!auth.permissions.has('staff.financial'))return Response.json({error:'Staff financial permission is required.'},{status:403});
      try{Object.assign(values,staffFinancialValues(b));}catch(error){return Response.json({error:(error as Error).message},{status:400});}
    }
    const columns=Object.keys(values);await env.DB.batch([env.DB.prepare(`UPDATE staff SET ${columns.map((column,i)=>column+'=?'+(i+1)).join(',')},updated_at=unixepoch()*1000 WHERE id=?${columns.length+1} AND organization_id=?${columns.length+2}`).bind(...Object.values(values),id,auth.organizationId),env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'staff.update','staff',?5,'success',?6)").bind(crypto.randomUUID(),auth.organizationId,current.campus_id,auth.userId,id,safeMetadata({section:'profile'}))]);
    return Response.json({ ok: true });
  } catch (error) {
    console.error("Staff update failed", error);
    return Response.json({ error: "The staff profile could not be saved. Please try again." }, { status: 500 });
  }
}
