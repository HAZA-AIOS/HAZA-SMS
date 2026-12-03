import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../../../lib/authorization";

import {loadReportIdentity,reportMoney} from "../../../../../lib/report-identity";
import {renderReport,reportTable} from "../../../../../lib/report-layout";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize("payroll.view");
  if (!auth) return new Response("Forbidden", { status: 403 });
  const { id } = await params;
  const item = await env.DB.prepare(
    `SELECT i.*,p.name period_name,p.starts_on,p.ends_on,p.pay_date,p.status period_status,s.employee_number,s.first_name,s.last_name,s.designation,s.joined_on,s.photo_asset_id
     FROM payroll_items i JOIN payroll_periods p ON p.id=i.payroll_period_id AND p.organization_id=i.organization_id
     JOIN staff s ON s.id=i.staff_id AND s.organization_id=i.organization_id WHERE i.id=?1 AND i.organization_id=?2`,
  ).bind(id, auth.organizationId).first<Record<string, unknown>>();
  if (!item || (auth.activeCampusId && item.campus_id !== auth.activeCampusId)) return new Response("Payslip not found", { status: 404 });
  const denied = await requireCampusAccess(auth, String(item.campus_id), "payroll.view");
  if (denied) return denied;
  const gross = Number(item.base_salary) + Number(item.earnings), totalDeductions = Number(item.deductions) + Number(item.absence_deduction);
  const identity=await loadReportIdentity(env.DB,auth.organizationId,String(item.campus_id));
  const money=(value:unknown)=>reportMoney(value,identity.currency);
  const html=renderReport({identity,layout:"employee",title:"Staff Payslip",photoId:String(item.photo_asset_id||""),
    facts:[["Joining date",item.joined_on],["Employee name",[item.first_name,item.last_name].filter(Boolean).join(" ")],["Guardian name",""],["Designation",item.designation]],
    values:[["Gross pay",money(gross)],["Deductions",money(totalDeductions)],["Net salary",money(item.net_salary)]],
    content:reportTable(["Payroll detail","Value"],[["Employee no.",item.employee_number],["Payroll period",item.period_name],["Period starts",item.starts_on],["Period ends",item.ends_on],["Pay date",item.pay_date],["Status",item.status]])+
      reportTable(["Salary component","Amount"],[["Base salary",money(item.base_salary)],["Allowances",money(item.earnings)],["Salary deductions",money(item.deductions)],["Absence deduction",money(item.absence_deduction)]])+
      '<p class="note">Authorized signature</p>'});
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store", "x-frame-options": "DENY" } });
}
