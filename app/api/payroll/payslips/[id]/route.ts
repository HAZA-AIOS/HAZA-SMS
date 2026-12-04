import {TemplateError} from "../../../../../lib/document-template-access";
import {renderFinancialDocument} from "../../../../../lib/financial-document-print";
import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../../../lib/authorization";

import {loadReportIdentity,reportMoney} from "../../../../../lib/report-identity";
import {renderReport,reportTable} from "../../../../../lib/report-layout";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize("payroll.view");
  if (!auth) return new Response("Forbidden", { status: 403 });
  const { id } = await params;
  const item = await env.DB.prepare(
    `SELECT i.*,p.name period_name,p.starts_on,p.ends_on,p.pay_date,p.status period_status,s.employee_number,s.first_name,s.last_name,s.designation,s.joined_on,s.photo_asset_id,s.father_name,s.department,(SELECT max(p.payment_date) FROM payroll_payments p WHERE p.organization_id=i.organization_id AND p.payroll_item_id=i.id) latest_payment_date,(SELECT p.payment_method FROM payroll_payments p WHERE p.organization_id=i.organization_id AND p.payroll_item_id=i.id ORDER BY p.payment_date DESC,p.id LIMIT 1) payment_method
     FROM payroll_items i JOIN payroll_periods p ON p.id=i.payroll_period_id AND p.organization_id=i.organization_id
     JOIN staff s ON s.id=i.staff_id AND s.organization_id=i.organization_id WHERE i.id=?1 AND i.organization_id=?2`,
  ).bind(id, auth.organizationId).first<Record<string, unknown>>();
  if(auth.personalStaff && item && String(item.staff_id)!==auth.linkedStaffId)return new Response("Payslip not found",{status:404});
  if (!item || (auth.activeCampusId && item.campus_id !== auth.activeCampusId)) return new Response("Payslip not found", { status: 404 });
  const denied = await requireCampusAccess(auth, String(item.campus_id), "payroll.view");
  if (denied) return denied;
  try { const html=await renderFinancialDocument(auth,"payslip",item,[],new URL(_request.url).searchParams.get("templateId")||"");
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store", "x-frame-options": "DENY" } }); }
 catch(e){if(e instanceof TemplateError)return new Response(e.message,{status:e.status});throw e;}
}
