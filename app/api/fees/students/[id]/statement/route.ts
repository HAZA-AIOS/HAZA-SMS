import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../../../../lib/authorization";
import { ensureImportedLedgerRemovalSchema } from "../../../../../../lib/imported-ledger";

const esc = (value: unknown) =>
  String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;",
  })[character]!);
const money = (value: unknown) => `PKR ${Number(value || 0).toLocaleString()}`;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await authorize("fees.print");
  if (!auth || auth.personalParent || auth.personalStudent) return new Response("Forbidden", { status: 403 });
  const { id } = await params,
    campusId = auth.activeCampusId ?? auth.campuses[0]?.id;
  if (!campusId) return new Response("Select an active campus", { status: 400 });
  const denied = await requireCampusAccess(auth, campusId, "fees.print");
  if (denied) return denied;
  await ensureImportedLedgerRemovalSchema();
  const student = await env.DB.prepare(
    `SELECT s.id,s.admission_number,trim(s.first_name||' '||coalesce(s.last_name,'')) student_name,s.opening_balance_due,s.enrollment_status,
    o.name school_name,os.address school_address,os.phone school_phone,c.name campus_name,cs.address campus_address,
    y.name academic_year_name,g.name grade_name,cl.name class_name,se.name section_name,
    CASE WHEN g.name IS NULL OR g.name='' THEN coalesce(cl.name,'Unassigned') ELSE g.name||' — '||coalesce(cl.name,'Unassigned') END||CASE WHEN se.name IS NULL OR se.name='' THEN '' ELSE ' — '||se.name END placement,
    (SELECT trim(gu.first_name||' '||coalesce(gu.last_name,'')) FROM student_guardians sg JOIN guardians gu ON gu.id=sg.guardian_id AND gu.organization_id=s.organization_id WHERE sg.student_id=s.id ORDER BY sg.is_primary DESC LIMIT 1) guardian_name,
    (SELECT gu.primary_phone FROM student_guardians sg JOIN guardians gu ON gu.id=sg.guardian_id AND gu.organization_id=s.organization_id WHERE sg.student_id=s.id ORDER BY sg.is_primary DESC LIMIT 1) guardian_phone
    FROM students s JOIN organizations o ON o.id=s.organization_id LEFT JOIN organization_settings os ON os.organization_id=o.id
    LEFT JOIN enrollments e ON e.student_id=s.id AND e.organization_id=s.organization_id AND e.campus_id=?3 AND e.status='active' AND s.enrollment_status NOT IN ('archived','withdrawn')
    JOIN campuses c ON c.id=?3 AND c.organization_id=s.organization_id LEFT JOIN campus_settings cs ON cs.campus_id=c.id LEFT JOIN academic_years y ON y.id=e.academic_year_id
    LEFT JOIN classes cl ON cl.id=e.class_id LEFT JOIN grade_levels g ON g.id=cl.grade_level_id LEFT JOIN sections se ON se.id=e.section_id
    WHERE s.id=?1 AND s.organization_id=?2
      AND (e.id IS NOT NULL OR (s.home_campus_id=?3 AND s.enrollment_status IN ('archived','withdrawn')))
    ORDER BY e.id IS NULL,e.updated_at DESC,e.id LIMIT 1`,
  ).bind(id, auth.organizationId, campusId).first<Record<string, unknown>>();
  if (!student) return new Response("Student fee account not found", { status: 404 });
  const [invoices, payments, historical] = await Promise.all([
    env.DB.prepare("SELECT invoice_number,billing_month,issued_on,due_on,total_amount,discount_amount,late_fee,paid_amount,balance_amount,status FROM fee_invoices WHERE student_id=?1 AND organization_id=?2 AND campus_id=?3 AND status!='void' ORDER BY issued_on,created_at").bind(id, auth.organizationId, campusId).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT p.receipt_number,p.payment_date,p.amount,p.payment_method,p.reference_number,p.status,i.invoice_number FROM fee_payments p JOIN fee_invoices i ON i.id=p.invoice_id AND i.organization_id=p.organization_id WHERE p.student_id=?1 AND p.organization_id=?2 AND p.campus_id=?3 ORDER BY p.payment_date,p.created_at").bind(id, auth.organizationId, campusId).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT source_reference,transaction_date,transaction_type,description,debit,credit FROM student_historical_ledger_entries WHERE student_id=?1 AND organization_id=?2 AND campus_id=?3 AND deleted_at IS NULL ORDER BY transaction_date,created_at,id").bind(id, auth.organizationId, campusId).all<Record<string, unknown>>(),
  ]);
  const activePayments = payments.results.filter((row) => row.status === "posted"),
    historicalTotals = historical.results.reduce<{debit:number;credit:number}>((sum,row)=>({debit:sum.debit+Number(row.debit||0),credit:sum.credit+Number(row.credit||0)}),{debit:0,credit:0}),
    hasCarryForwardVoucher = invoices.results.some((row) => String(row.invoice_number || "").startsWith("LEGACY-BALANCE-") && row.status !== "void"),
    openingBalance = Math.max(0, Number(student.opening_balance_due || 0)),
    historicalNet = Math.max(0, historicalTotals.debit - historicalTotals.credit),
    historicalStartingBalance = hasCarryForwardVoucher ? openingBalance : Math.max(openingBalance, historicalNet),
    historicalStartingPaid = hasCarryForwardVoucher ? 0 : historicalTotals.credit,
    totals = invoices.results.reduce<{ billed: number; discount: number; fine: number; paid: number; balance: number }>((sum, row) => ({
      billed: sum.billed + Number(row.total_amount || 0),
      discount: sum.discount + Number(row.discount_amount || 0),
      fine: sum.fine + Number(row.late_fee || 0),
      paid: sum.paid + Number(row.paid_amount || 0),
      balance: sum.balance + Number(row.balance_amount || 0),
    }), { billed: historicalStartingBalance + historicalStartingPaid, discount: 0, fine: 0, paid: historicalStartingPaid, balance: historicalStartingBalance });
  await env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'fee.statement.print','student',?5,'success')")
    .bind(crypto.randomUUID(), auth.organizationId, campusId, auth.userId, id).run();
  let statementRunningBalance = 0;
  const historicalRows = historical.results.map((row) => {
    statementRunningBalance += Number(row.debit || 0) - Number(row.credit || 0);
    return `<tr><td>${esc(row.transaction_date)}</td><td>${esc(row.source_reference)}</td><td>${esc(row.description)}</td><td>${money(row.debit)}</td><td>${money(row.credit)}</td><td>${money(statementRunningBalance)}</td></tr>`;
  }).join(""),
    invoiceRows = invoices.results.map((row) => `<tr><td>${esc(row.invoice_number)}</td><td>${esc(row.billing_month)}</td><td>${esc(row.due_on)}</td><td>${money(row.total_amount)}</td><td>${money(row.discount_amount)}</td><td>${money(row.late_fee)}</td><td>${money(row.paid_amount)}</td><td>${money(row.balance_amount)}</td><td>${esc(row.status)}</td></tr>`).join("") || `<tr><td colspan="9">No invoices generated.</td></tr>`,
    paymentRows = activePayments.map((row) => `<tr><td>${esc(row.receipt_number)}</td><td>${esc(row.payment_date)}</td><td>${esc(row.invoice_number)}</td><td>${esc(String(row.payment_method).toUpperCase())}</td><td>${esc(row.reference_number || "—")}</td><td>${money(row.amount)}</td></tr>`).join("") || `<tr><td colspan="6">No posted payments.</td></tr>`;
  const historicalSection = historicalRows ? `<h3>Imported historical ledger</h3><table><thead><tr><th>Date</th><th>Reference</th><th>Description</th><th>Debit</th><th>Credit</th><th>Balance</th></tr></thead><tbody>${historicalRows}<tr><th colspan="3">Historical totals</th><th>${money(historicalTotals.debit)}</th><th>${money(historicalTotals.credit)}</th><th>${money(historicalNet)}</th></tr></tbody></table>` : "",
    historyNote = hasCarryForwardVoucher
      ? "Imported history remains visible for audit. Its outstanding amount is carried as a HAZA-SMS payable voucher and is not added a second time."
      : "The unpaid net amount in the imported historical ledger is included in the balance above and can be carried forward as a payable HAZA-SMS voucher.";
  const archived = student.enrollment_status === "archived" || student.enrollment_status === "withdrawn";
  const statementNote = archived ? "Historical statement. This student is not actively enrolled; no current fee voucher is created by viewing this statement." : historyNote;
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Fee statement - ${esc(student.student_name)}</title><style>@page{size:A4;margin:14mm}*{box-sizing:border-box}body{margin:0;color:#171a24;font:13px Arial,sans-serif}.sheet{max-width:1000px;margin:auto}.head{display:flex;align-items:center;gap:16px;border-bottom:4px solid #d3a322;padding-bottom:13px}.head img{width:70px;height:78px;object-fit:contain}.head h1{margin:0;color:#173f63;font-size:24px}.head p{margin:4px 0;color:#52616d}.title{text-align:center;margin:16px 0}.title h2{margin:0;color:#173f63}.student{display:grid;grid-template-columns:repeat(3,1fr);gap:8px 22px;border:1px solid #cad4dc;border-radius:10px;padding:13px}.student div{display:flex;justify-content:space-between;gap:8px}.summary{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin:14px 0}.summary div{border-radius:9px;background:#eef4f8;padding:10px;text-align:center}.summary b{display:block;margin-top:4px;color:#173f63}h3{margin:20px 0 8px;color:#173f63}table{width:100%;border-collapse:collapse;font-size:11px}th,td{border:1px solid #ccd5dc;padding:7px;text-align:left}th{background:#173f63;color:white}tr:nth-child(even){background:#f5f8fa}.note{margin-top:24px;text-align:center;color:#6b7480;font-size:11px}button{display:block;margin:18px auto;border:0;border-radius:8px;background:#173f63;color:white;padding:10px 18px}@media print{button{display:none}h3{break-after:avoid}table{break-inside:auto}tr{break-inside:avoid}}</style></head><body><main class="sheet"><header class="head"><img src="/tms-original-logo-transparent.png" alt="School logo"><div><h1>${esc(student.school_name)}</h1><p>${esc(student.campus_name)} · ${esc(student.campus_address || student.school_address)}</p><p>${esc(student.school_phone || "")}</p></div></header><div class="title"><h2>STUDENT FEE STATEMENT</h2>${archived ? "<p>Archived or withdrawn student</p>" : ""}<p>Generated ${esc(new Date().toISOString().slice(0,10))}</p></div><section class="student"><div><span>Student</span><b>${esc(student.student_name)}</b></div><div><span>Admission No.</span><b>${esc(student.admission_number)}</b></div><div><span>Academic year</span><b>${esc(student.academic_year_name || "—")}</b></div><div><span>Placement</span><b>${esc(student.placement)}</b></div><div><span>Guardian</span><b>${esc(student.guardian_name || "Not linked")}</b></div><div><span>Phone</span><b>${esc(student.guardian_phone || "—")}</b></div></section><section class="summary"><div>Billed<b>${money(totals.billed)}</b></div><div>Discount<b>${money(totals.discount)}</b></div><div>Fine<b>${money(totals.fine)}</b></div><div>Paid<b>${money(totals.paid)}</b></div><div>Balance<b>${money(totals.balance)}</b></div></section>${historicalSection}<h3>HAZA-SMS invoices</h3><table><thead><tr><th>Invoice</th><th>Month</th><th>Due</th><th>Total</th><th>Discount</th><th>Fine</th><th>Paid</th><th>Balance</th><th>Status</th></tr></thead><tbody>${invoiceRows}</tbody></table><h3>HAZA-SMS payments</h3><table><thead><tr><th>Receipt</th><th>Date</th><th>Invoice</th><th>Method</th><th>Reference</th><th>Amount</th></tr></thead><tbody>${paymentRows}</tbody></table><p class="note">${esc(statementNote)}</p></main><button onclick="window.print()">Print statement</button></body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" } });
}
