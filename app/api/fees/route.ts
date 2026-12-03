import {collectiveFeeWorkspace,studentStatementCampus} from "../../../lib/collective-finance";
import type {AuthzContext} from "../../../lib/authorization";
import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../lib/authorization";
import {
  enforceRateLimit,
  requireSameOrigin,
  safeMetadata,
} from "../../../lib/security";
import { financialPeriodLockResponse } from "../../../lib/financial-periods";
import { queueFinancialWhatsApp } from "../../../lib/whatsapp-finance";
import { cashCutoffAmount } from "../../../lib/finance-cash-cutoff";
import { ensurePayrollCashAccountSchema } from "../../../lib/finance-cash";
import { ensureImportedLedgerRemovalSchema } from "../../../lib/imported-ledger";
export const dynamic = "force-dynamic";
const clean = (v: unknown, n = 140) =>
  typeof v === "string" ? v.trim().slice(0, n) : "";
const iso = /^\d{4}-\d{2}-\d{2}$/;
const mainAccountScope = "EXISTS(SELECT 1 FROM campuses main WHERE main.organization_id=?1 AND main.id=?2 AND main.is_main=1)";
const accountOpeningForCampus = `CASE WHEN a.campus_id=?2 OR ${mainAccountScope} THEN a.opening_balance ELSE 0 END`;
const feeAccountScope = `(a.campus_id=?2 OR (a.campus_id IS NULL AND (
  ${mainAccountScope}
  OR EXISTS(SELECT 1 FROM fee_payments p WHERE p.organization_id=?1 AND p.campus_id=?2 AND p.financial_account_id=a.id AND p.status='posted')
  OR EXISTS(SELECT 1 FROM income_entries i WHERE i.organization_id=?1 AND i.campus_id=?2 AND i.financial_account_id=a.id AND i.status='posted')
  OR EXISTS(SELECT 1 FROM expenses e WHERE e.organization_id=?1 AND e.campus_id=?2 AND e.financial_account_id=a.id AND e.status='posted')
  OR EXISTS(SELECT 1 FROM payroll_payments x WHERE x.organization_id=?1 AND x.campus_id=?2 AND x.financial_account_id=a.id)
  OR EXISTS(SELECT 1 FROM bank_deposit_transfers t WHERE t.organization_id=?1 AND t.campus_id=?2 AND t.status='posted' AND (t.source_account_id=a.id OR t.target_account_id=a.id))
)))`;

const financeReferenceKey = (value: unknown) =>
  clean(value, 180)
    .toUpperCase()
    .replace(/^GLO-EXP-\d+-/, "")
    .replace(/^GLO-/, "")
    .replace(/[^A-Z0-9]/g, "");
const monthNames = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
function normalizeMonth(value: unknown) {
  const raw = clean(value, 40).toLowerCase();
  if (/^\d{4}-\d{2}$/.test(raw)) {
    const monthNumber = Number(raw.slice(5));
    return monthNumber >= 1 && monthNumber <= 12 ? raw : "";
  }
  const numeric = raw.match(/^(\d{1,2})[\/-](\d{4})$/);
  if (numeric) {
    const monthNumber = Number(numeric[1]);
    return monthNumber >= 1 && monthNumber <= 12
      ? `${numeric[2]}-${String(monthNumber).padStart(2, "0")}`
      : "";
  }
  const named = raw.match(/^([a-z]+)\s+(\d{4})$/);
  if (!named) return "";
  const index = monthNames.findIndex((name) =>
    name.startsWith(named[1].slice(0, 3)),
  );
  return index < 0 ? "" : `${named[2]}-${String(index + 1).padStart(2, "0")}`;
}
function normalizeDate(value: unknown) {
  const raw = clean(value, 40);
  if (!raw) return "";
  const parts = iso.test(raw)
    ? [
        Number(raw.slice(8, 10)),
        Number(raw.slice(5, 7)),
        Number(raw.slice(0, 4)),
      ]
    : (raw
        .match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/)
        ?.slice(1)
        .map(Number) ?? []);
  if (parts.length !== 3) return "";
  const [day, monthNumber, year] = parts,
    normalized = `${year}-${String(monthNumber).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    parsed = new Date(`${normalized}T00:00:00Z`);
  return parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === monthNumber - 1 &&
    parsed.getUTCDate() === day
    ? normalized
    : "";
}
type LegacyCarryResult={ok:boolean;status?:number;error?:string;invoiceId?:string;invoiceNumber?:string;studentId?:string;studentName?:string;admissionNumber?:string;balance?:number;existing?:boolean};
async function prepareLegacyBalanceVoucher(params:{studentId:string;organizationId:string;campusId:string;userId:string;issuedOn:string}):Promise<LegacyCarryResult>{
  const {studentId,organizationId,campusId,userId,issuedOn}=params;
  const student=await env.DB.prepare(`SELECT s.id,s.admission_number,trim(s.first_name||' '||coalesce(s.last_name,'')) student_name,s.opening_balance_due,e.academic_year_id,e.class_id FROM students s JOIN enrollments e ON e.student_id=s.id AND e.organization_id=s.organization_id AND e.campus_id=?3 AND e.status='active' WHERE s.id=?1 AND s.organization_id=?2 AND s.enrollment_status='active' LIMIT 1`).bind(studentId,organizationId,campusId).first<{id:string;admission_number:string;student_name:string;opening_balance_due:number;academic_year_id:string;class_id:string}>();
  if(!student)return {ok:false,status:404,error:"The student is not actively enrolled in this campus."};
  const priorVouchers=await env.DB.prepare("SELECT id,invoice_number,status,balance_amount FROM fee_invoices WHERE organization_id=?1 AND campus_id=?2 AND student_id=?3 AND invoice_number LIKE 'LEGACY-BALANCE-%' ORDER BY created_at DESC").bind(organizationId,campusId,studentId).all<{id:string;invoice_number:string;status:string;balance_amount:number}>();
  const activeVoucher=priorVouchers.results.find(invoice=>invoice.status!=="void");
  if(activeVoucher)return {ok:true,invoiceId:activeVoucher.id,invoiceNumber:activeVoucher.invoice_number,studentName:student.student_name,admissionNumber:student.admission_number,balance:activeVoucher.balance_amount,existing:true};
  if(priorVouchers.results[0]?.status==="void")return {ok:false,status:409,error:"A historical balance voucher was previously voided. Review that invoice before creating another payable balance."};
  const outstandingInvoice=await env.DB.prepare("SELECT id,invoice_number FROM fee_invoices WHERE organization_id=?1 AND campus_id=?2 AND student_id=?3 AND status IN ('unpaid','partial') AND balance_amount>0 ORDER BY due_on,created_at LIMIT 1").bind(organizationId,campusId,studentId).first<{id:string;invoice_number:string}>();
  if(outstandingInvoice)return {ok:false,status:409,error:`Pay or review existing voucher ${outstandingInvoice.invoice_number} before carrying forward the historical balance.`};
  const historical=await env.DB.prepare("SELECT coalesce(sum(debit-credit),0) balance FROM student_historical_ledger_entries WHERE organization_id=?1 AND campus_id=?2 AND student_id=?3 AND deleted_at IS NULL").bind(organizationId,campusId,studentId).first<{balance:number}>();
  const amount=Math.max(0,Math.round(Math.max(Number(student.opening_balance_due||0),Number(historical?.balance||0))));
  if(!amount)return {ok:false,status:409,error:"No unpaid historical or opening balance remains for this student."};
  let feeAssignment=await env.DB.prepare("SELECT id,academic_year_id FROM student_fee_assignments WHERE organization_id=?1 AND campus_id=?2 AND student_id=?3 AND academic_year_id=?4 LIMIT 1").bind(organizationId,campusId,studentId,student.academic_year_id).first<{id:string;academic_year_id:string}>();
  if(!feeAssignment){
    const token=(value:string)=>value.replace(/[^A-Za-z0-9]/g,"").toUpperCase().slice(-6)||"CAMPUS",
      supportCode=`HISTBAL-${token(campusId)}-${token(student.academic_year_id)}-${token(student.class_id)}`.slice(0,30),
      supportName="Historical balance only — no recurring fees";
    let structure=await env.DB.prepare("SELECT id,status FROM fee_structures WHERE organization_id=?1 AND campus_id=?2 AND academic_year_id=?3 AND code=?4 LIMIT 1").bind(organizationId,campusId,student.academic_year_id,supportCode).first<{id:string;status:string}>();
    if(structure&&structure.status!=="inactive")return {ok:false,status:409,error:"The historical-only fee structure code is already in use by an active structure. Review it before preparing this balance."};
    if(!structure){
      const structureId=crypto.randomUUID();
      await env.DB.batch([
        env.DB.prepare("INSERT INTO fee_structures (id,organization_id,campus_id,academic_year_id,class_id,name,code,effective_from,due_day,status,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,10,'inactive',?9)").bind(structureId,organizationId,campusId,student.academic_year_id,student.class_id,supportName,supportCode,issuedOn,userId),
        env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'fee.structure.historical_only','fee_structure',?5,'success',?6)").bind(crypto.randomUUID(),organizationId,campusId,userId,structureId,safeMetadata({studentId,academicYearId:student.academic_year_id,classId:student.class_id,recurring:false})),
      ]);
      structure={id:structureId,status:"inactive"};
    }
    const assignmentId=crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO student_fee_assignments (id,organization_id,campus_id,academic_year_id,student_id,fee_structure_id,discount_type,discount_value,starts_on,ends_on,status,assigned_by) VALUES (?1,?2,?3,?4,?5,?6,'none',0,?7,?7,'inactive',?8) ON CONFLICT(academic_year_id,student_id) DO NOTHING").bind(assignmentId,organizationId,campusId,student.academic_year_id,studentId,structure.id,issuedOn,userId),
      env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'fee.assignment.historical_only','student',?5,'success',?6)").bind(crypto.randomUUID(),organizationId,campusId,userId,studentId,safeMetadata({academicYearId:student.academic_year_id,structureId:structure.id,recurring:false})),
    ]);
    feeAssignment=await env.DB.prepare("SELECT id,academic_year_id FROM student_fee_assignments WHERE organization_id=?1 AND campus_id=?2 AND student_id=?3 AND academic_year_id=?4 LIMIT 1").bind(organizationId,campusId,studentId,student.academic_year_id).first<{id:string;academic_year_id:string}>();
  }
  if(!feeAssignment)return {ok:false,status:500,error:"The historical balance support record could not be prepared. No payment was taken."};
  const safeAdmission=student.admission_number.replace(/[^A-Za-z0-9-]/g,"").slice(-32),
    invoiceNumber=`LEGACY-BALANCE-${safeAdmission}-${crypto.randomUUID().slice(0,6).toUpperCase()}`,
    invoiceId=crypto.randomUUID(),billingMonth=`LEGACY-${crypto.randomUUID().slice(0,8)}`;
  await env.DB.batch([
    env.DB.prepare("INSERT INTO fee_invoices (id,organization_id,campus_id,academic_year_id,student_id,fee_assignment_id,invoice_number,billing_month,issued_on,due_on,subtotal,total_amount,balance_amount,status,notes,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?9,?10,?10,?10,'unpaid',?11,?12)").bind(invoiceId,organizationId,campusId,feeAssignment.academic_year_id,studentId,feeAssignment.id,invoiceNumber,billingMonth,issuedOn,amount,"Payable carry-forward of the student's imported historical/opening balance. The original history remains preserved for audit.",userId),
    env.DB.prepare("UPDATE students SET opening_balance_due=0,updated_at=unixepoch()*1000 WHERE id=?1 AND organization_id=?2").bind(studentId,organizationId),
    env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'fee.historical_balance.carry_forward','fee_invoice',?5,'success',?6)").bind(crypto.randomUUID(),organizationId,campusId,userId,invoiceId,safeMetadata({studentId,invoiceNumber,amount,source:"student_historical_ledger_entries",issuedOn})),
  ]);
  return {ok:true,invoiceId,invoiceNumber,studentName:student.student_name,admissionNumber:student.admission_number,balance:amount};
}
export async function GET(request: Request) {
  const auth = await authorize("fees.view");
  if (!auth)
    return Response.json(
      { error: "You do not have permission to view fees." },
      { status: 403 },
    );
  const url=new URL(request.url);
  const requested=clean(url.searchParams.get("campusId"));
  if(requested && ((auth.activeCampusId && requested!==auth.activeCampusId)||!auth.campuses.some(c=>c.id===requested)))return Response.json({error:"Campus access denied."},{status:403});
  let campusId=auth.activeCampusId||requested;
  const studentId=clean(url.searchParams.get("studentId"));
  if(!campusId && auth.organizationWide && studentId){
    campusId=await studentStatementCampus(env.DB,auth.organizationId,studentId,auth.campuses)||"";
    if(!campusId)return Response.json({error:"Student fee account not found."},{status:404});
  }
  if(!campusId && (!auth.organizationWide || !auth.campuses.length))return Response.json({error:"Select an active campus."},{status:400});
  await ensurePayrollCashAccountSchema();
  await ensureImportedLedgerRemovalSchema();
  if(campusId)return readCampusFees(request,auth,campusId);
  const results=await Promise.all(auth.campuses.map(c=>readCampusFees(request,auth,c.id)));
  const error=results.find(r=>!r.ok);if(error)return error;
  const workspaces=await Promise.all(results.map(r=>r.json() as Promise<Record<string,unknown>>));
  return Response.json(collectiveFeeWorkspace(workspaces,auth.campuses),{headers:{"cache-control":"private, no-store"}});
}
async function readCampusFees(request:Request,auth:AuthzContext,campusId:string){
  const denied = await requireCampusAccess(auth, campusId, "fees.view");
  if (denied) return denied;
  const url = new URL(request.url),
    ledgerStudentId = clean(url.searchParams.get("studentId")),
    today = new Date().toISOString().slice(0, 10),
    from = iso.test(url.searchParams.get("from") || "")
      ? url.searchParams.get("from")!
      : `${today.slice(0, 4)}-01-01`,
    to = iso.test(url.searchParams.get("to") || "")
      ? url.searchParams.get("to")!
      : today;
  if (ledgerStudentId) {
    const student = await env.DB.prepare(
      `SELECT s.id,s.admission_number,trim(s.first_name||' '||coalesce(s.last_name,'')) student_name,s.opening_balance_due,
      y.name academic_year_name,g.name grade_name,cl.name class_name,se.name section_name,
      CASE WHEN g.name IS NULL OR g.name='' THEN coalesce(cl.name,'Unassigned') ELSE g.name||' — '||coalesce(cl.name,'Unassigned') END||CASE WHEN se.name IS NULL OR se.name='' THEN '' ELSE ' — '||se.name END placement,
      (SELECT trim(gu.first_name||' '||coalesce(gu.last_name,'')) FROM student_guardians sg JOIN guardians gu ON gu.id=sg.guardian_id AND gu.organization_id=s.organization_id WHERE sg.student_id=s.id ORDER BY sg.is_primary DESC LIMIT 1) guardian_name,
      (SELECT gu.primary_phone FROM student_guardians sg JOIN guardians gu ON gu.id=sg.guardian_id AND gu.organization_id=s.organization_id WHERE sg.student_id=s.id ORDER BY sg.is_primary DESC LIMIT 1) guardian_phone,
      (SELECT f.family_name FROM student_guardians sg JOIN guardians gu ON gu.id=sg.guardian_id AND gu.organization_id=s.organization_id LEFT JOIN families f ON f.id=gu.family_id AND f.organization_id=s.organization_id WHERE sg.student_id=s.id ORDER BY sg.is_primary DESC LIMIT 1) family_name
      FROM students s LEFT JOIN enrollments e ON e.student_id=s.id AND e.organization_id=s.organization_id AND e.campus_id=?3 AND e.status='active' AND s.enrollment_status NOT IN ('archived','withdrawn')
      LEFT JOIN academic_years y ON y.id=e.academic_year_id LEFT JOIN classes cl ON cl.id=e.class_id LEFT JOIN grade_levels g ON g.id=cl.grade_level_id LEFT JOIN sections se ON se.id=e.section_id
      WHERE s.id=?1 AND s.organization_id=?2 AND (e.id IS NOT NULL OR
        (s.home_campus_id=?3 AND s.enrollment_status IN ('archived','withdrawn') AND ?4=1))
      ORDER BY e.id IS NULL,e.updated_at DESC,e.id LIMIT 1`,
    )
      .bind(ledgerStudentId, auth.organizationId, campusId, auth.personalParent || auth.personalStudent ? 0 : 1)
      .first<Record<string, unknown>>();
    if (!student)
      return Response.json(
        { error: "Student fee account not found in this campus." },
        { status: 404 },
      );
    const [invoices, payments, historicalEntries] = await Promise.all([
      env.DB.prepare(
        `SELECT i.id,i.invoice_number,i.billing_month,i.issued_on,i.due_on,i.subtotal,i.discount_amount,i.late_fee,i.total_amount,i.paid_amount,i.balance_amount,i.status,i.notes,
        coalesce((SELECT group_concat(x.description,', ') FROM fee_invoice_items x WHERE x.organization_id=i.organization_id AND x.invoice_id=i.id),'Monthly fee') descriptions
        FROM fee_invoices i WHERE i.student_id=?1 AND i.organization_id=?2 AND i.campus_id=?3 ORDER BY i.issued_on DESC,i.created_at DESC`,
      )
        .bind(ledgerStudentId, auth.organizationId, campusId)
        .all<Record<string, unknown>>(),
      env.DB.prepare(
        `SELECT p.id,p.invoice_id,p.receipt_number,p.amount,p.payment_date,p.payment_method,p.reference_number,p.notes,p.status,i.invoice_number
        FROM fee_payments p JOIN fee_invoices i ON i.id=p.invoice_id AND i.organization_id=p.organization_id
        WHERE p.student_id=?1 AND p.organization_id=?2 AND p.campus_id=?3 ORDER BY p.payment_date DESC,p.created_at DESC`,
      )
        .bind(ledgerStudentId, auth.organizationId, campusId)
        .all<Record<string, unknown>>(),
      env.DB.prepare(
        "SELECT id,source_reference,transaction_date,transaction_type,description,debit,credit,running_balance FROM student_historical_ledger_entries WHERE student_id=?1 AND organization_id=?2 AND campus_id=?3 AND deleted_at IS NULL ORDER BY transaction_date,created_at,id",
      ).bind(ledgerStudentId, auth.organizationId, campusId).all<Record<string, unknown>>(),
    ]);
    const historicalTotals = historicalEntries.results.reduce<{debit:number;credit:number}>((sum,row)=>({debit:sum.debit+Number(row.debit||0),credit:sum.credit+Number(row.credit||0)}),{debit:0,credit:0}),
      hasCarryForwardVoucher = invoices.results.some((row) => String(row.invoice_number || "").startsWith("LEGACY-BALANCE-") && row.status !== "void"),
      openingBalance = Math.max(0, Number(student.opening_balance_due || 0)),
      historicalBalance = Math.max(0, historicalTotals.debit - historicalTotals.credit),
      historicalStartingBalance = hasCarryForwardVoucher ? openingBalance : Math.max(openingBalance, historicalBalance),
      historicalStartingPaid = hasCarryForwardVoucher ? 0 : historicalTotals.credit,
      adjustedHistoricalEntries = (() => {
        let runningBalance = 0;
        return historicalEntries.results.map((row) => {
          runningBalance += Number(row.debit || 0) - Number(row.credit || 0);
          return { ...row, running_balance: runningBalance };
        });
      })(),
      canViewFinancial = auth.permissions.has("fees.financial"),
      totals = invoices.results.reduce<{
        billed: number;
        paid: number;
        discount: number;
        fine: number;
        balance: number;
      }>(
        (sum, row) => ({
          billed: sum.billed + Number(row.total_amount || 0),
          paid: sum.paid + Number(row.paid_amount || 0),
          discount: sum.discount + Number(row.discount_amount || 0),
          fine: sum.fine + Number(row.late_fee || 0),
          balance: sum.balance + Number(row.balance_amount || 0),
        }),
        {
          billed: historicalStartingBalance + historicalStartingPaid,
          paid: historicalStartingPaid,
          discount: 0,
          fine: 0,
          balance: historicalStartingBalance,
        },
      ),
      hide = (rows: Record<string, unknown>[]) =>
        rows.map((row) => ({
          ...row,
          amount: null,
          subtotal: null,
          discount_amount: null,
          late_fee: null,
          total_amount: null,
          paid_amount: null,
          balance_amount: null,
          debit: null,
          credit: null,
          running_balance: null,
        }));
    return Response.json(
      {
        student:{...student,statement_campus_id:campusId},
        summary: canViewFinancial ? totals : null,
        invoices: canViewFinancial ? invoices.results : hide(invoices.results),
        payments: canViewFinancial ? payments.results : hide(payments.results),
        historicalEntries: canViewFinancial ? adjustedHistoricalEntries : hide(adjustedHistoricalEntries),
      },
      { headers: { "cache-control": "private, no-store" } },
    );
  }
  const [
    categories,
    structures,
    items,
    assignments,
    students,
    years,
    classes,
    invoices,
    payments,
    lateFeeRules,
    lateFeeApplications,
    expenseCategories,
    incomeCategories,
    expenses,
    incomeEntries,
    financialTotals,
    invoiceReport,
    paymentReport,
    expenseReport,
    incomeReport,
    financialAccounts,
    approvalRequests,
    accountSummaries,
    balanceRegister,
  ] = await Promise.all([
    env.DB.prepare(
      "SELECT * FROM fee_categories WHERE organization_id=?1 ORDER BY status='active' DESC,name",
    )
      .bind(auth.organizationId)
      .all(),
    env.DB.prepare(
      "SELECT f.*,y.name academic_year_name,c.name campus_name,CASE WHEN g.name IS NULL OR g.name='' THEN cl.name ELSE g.name||' — '||cl.name END class_name,coalesce(sum(i.amount),0) total_amount,coalesce(sum(CASE WHEN fc.frequency='monthly' THEN i.amount ELSE 0 END),0) monthly_amount,coalesce(sum(CASE WHEN fc.frequency!='monthly' THEN i.amount ELSE 0 END),0) optional_amount FROM fee_structures f JOIN academic_years y ON y.id=f.academic_year_id LEFT JOIN campuses c ON c.id=f.campus_id LEFT JOIN classes cl ON cl.id=f.class_id LEFT JOIN grade_levels g ON g.id=cl.grade_level_id AND g.organization_id=f.organization_id LEFT JOIN fee_structure_items i ON i.fee_structure_id=f.id LEFT JOIN fee_categories fc ON fc.id=i.fee_category_id WHERE f.organization_id=?1 AND (f.campus_id IS NULL OR f.campus_id=?2) GROUP BY f.id ORDER BY f.status='active' DESC,y.is_current DESC,f.name",
    )
      .bind(auth.organizationId, campusId)
      .all(),
    env.DB.prepare(
      "SELECT i.*,c.name category_name,c.frequency FROM fee_structure_items i JOIN fee_categories c ON c.id=i.fee_category_id AND c.organization_id=i.organization_id JOIN fee_structures f ON f.id=i.fee_structure_id AND f.organization_id=i.organization_id WHERE i.organization_id=?1 AND (f.campus_id IS NULL OR f.campus_id=?2) ORDER BY c.name",
    )
      .bind(auth.organizationId, campusId)
      .all(),
    env.DB.prepare(
      "SELECT a.*,s.created_at student_created_at,s.admission_number,s.first_name||' '||coalesce(s.last_name,'') student_name,f.name structure_name,coalesce(sum(i.amount),0) gross_amount,coalesce(sum(CASE WHEN c.frequency='monthly' THEN i.amount ELSE 0 END),0) monthly_amount,coalesce(sum(CASE WHEN c.frequency!='monthly' THEN i.amount ELSE 0 END),0) optional_amount FROM student_fee_assignments a JOIN students s ON s.id=a.student_id JOIN fee_structures f ON f.id=a.fee_structure_id LEFT JOIN fee_structure_items i ON i.fee_structure_id=f.id LEFT JOIN fee_categories c ON c.id=i.fee_category_id WHERE a.organization_id=?1 AND a.campus_id=?2 GROUP BY a.id ORDER BY a.status='active' DESC,student_name",
    )
      .bind(auth.organizationId, campusId)
      .all(),
    env.DB.prepare(
      "SELECT DISTINCT s.id,s.admission_number,trim(s.first_name||' '||coalesce(s.last_name,'')) student_name,e.class_id,e.section_id,e.academic_year_id,g.name grade_name,c.name class_name,se.name section_name,CASE WHEN g.name IS NULL OR g.name='' THEN coalesce(c.name,'Unassigned') ELSE g.name||' — '||coalesce(c.name,'Unassigned') END||CASE WHEN se.name IS NULL OR se.name='' THEN '' ELSE ' — '||se.name END placement FROM students s JOIN enrollments e ON e.student_id=s.id AND e.organization_id=s.organization_id AND e.status='active' LEFT JOIN classes c ON c.id=e.class_id AND c.organization_id=s.organization_id LEFT JOIN grade_levels g ON g.id=c.grade_level_id AND g.organization_id=s.organization_id LEFT JOIN sections se ON se.id=e.section_id AND se.organization_id=s.organization_id WHERE s.organization_id=?1 AND e.campus_id=?2 AND s.enrollment_status='active' ORDER BY s.first_name,s.last_name",
    )
      .bind(auth.organizationId, campusId)
      .all(),
    env.DB.prepare(
      "SELECT id,name,is_current,starts_on,ends_on FROM academic_years WHERE organization_id=?1 AND status!='archived' ORDER BY is_current DESC,starts_on DESC",
    )
      .bind(auth.organizationId)
      .all(),
    env.DB.prepare(
      "SELECT cl.id,CASE WHEN g.name IS NULL OR g.name='' THEN cl.name ELSE g.name||' — '||cl.name END name FROM classes cl LEFT JOIN grade_levels g ON g.id=cl.grade_level_id AND g.organization_id=cl.organization_id WHERE cl.organization_id=?1 AND cl.status='active' AND (cl.campus_id IS NULL OR cl.campus_id=?2) ORDER BY g.sort_order,cl.sort_order,cl.name",
    )
      .bind(auth.organizationId, campusId)
      .all(),
    env.DB.prepare(
      "SELECT i.*,s.admission_number,trim(s.first_name||' '||coalesce(s.last_name,'')) student_name,g.name grade_name,c.name class_name,se.name section_name,CASE WHEN g.name IS NULL OR g.name='' THEN coalesce(c.name,'Unassigned') ELSE g.name||' — '||coalesce(c.name,'Unassigned') END||CASE WHEN se.name IS NULL OR se.name='' THEN '' ELSE ' — '||se.name END placement FROM fee_invoices i JOIN students s ON s.id=i.student_id LEFT JOIN enrollments e ON e.student_id=s.id AND e.academic_year_id=i.academic_year_id AND e.status='active' LEFT JOIN classes c ON c.id=e.class_id LEFT JOIN grade_levels g ON g.id=c.grade_level_id LEFT JOIN sections se ON se.id=e.section_id WHERE i.organization_id=?1 AND i.campus_id=?2 ORDER BY i.billing_month DESC,i.created_at DESC LIMIT 500",
    )
      .bind(auth.organizationId, campusId)
      .all(),
    env.DB.prepare(
      "SELECT p.*,i.invoice_number,s.first_name||' '||coalesce(s.last_name,'') student_name FROM fee_payments p JOIN fee_invoices i ON i.id=p.invoice_id JOIN students s ON s.id=p.student_id WHERE p.organization_id=?1 AND p.campus_id=?2 ORDER BY p.payment_date DESC,p.created_at DESC LIMIT 300",
    )
      .bind(auth.organizationId, campusId)
      .all(),
    env.DB.prepare(
      "SELECT * FROM late_fee_rules WHERE organization_id=?1 AND (campus_id IS NULL OR campus_id=?2) ORDER BY status='active' DESC,created_at DESC",
    )
      .bind(auth.organizationId, campusId)
      .all(),
    env.DB.prepare(
      "SELECT a.*,i.invoice_number,s.first_name||' '||coalesce(s.last_name,'') student_name,r.name rule_name FROM fee_late_fee_applications a JOIN fee_invoices i ON i.id=a.invoice_id JOIN students s ON s.id=i.student_id JOIN late_fee_rules r ON r.id=a.rule_id WHERE a.organization_id=?1 AND a.campus_id=?2 ORDER BY a.applied_on DESC LIMIT 300",
    )
      .bind(auth.organizationId, campusId)
      .all(),
    env.DB.prepare(
      "SELECT * FROM expense_categories WHERE organization_id=?1 ORDER BY status='active' DESC,name",
    )
      .bind(auth.organizationId)
      .all(),
    env.DB.prepare(
      "SELECT * FROM income_categories WHERE organization_id=?1 ORDER BY status='active' DESC,name",
    )
      .bind(auth.organizationId)
      .all(),
    env.DB.prepare(
      "SELECT e.*,c.name category_name,c.code category_code,a.name account_name,u.display_name created_by_name FROM expenses e JOIN expense_categories c ON c.id=e.category_id LEFT JOIN financial_accounts a ON a.id=e.financial_account_id AND a.organization_id=e.organization_id LEFT JOIN users u ON u.id=e.created_by WHERE e.organization_id=?1 AND e.campus_id=?2 ORDER BY e.expense_date DESC,e.created_at DESC",
    )
      .bind(auth.organizationId, campusId)
      .all(),
    env.DB.prepare(
      "SELECT i.*,u.display_name created_by_name FROM income_entries i LEFT JOIN users u ON u.id=i.created_by WHERE i.organization_id=?1 AND i.campus_id=?2 ORDER BY i.income_date DESC,i.created_at DESC",
    )
      .bind(auth.organizationId, campusId)
      .all(),
    env.DB.prepare(
      `SELECT
       COALESCE((SELECT SUM(amount) FROM fee_payments WHERE organization_id=?1 AND campus_id=?2 AND status='posted'),0) fee_collected,
       COALESCE((SELECT SUM(amount) FROM income_entries WHERE organization_id=?1 AND campus_id=?2 AND status='posted'),0) other_income,
       COALESCE((SELECT SUM(amount) FROM expenses WHERE organization_id=?1 AND campus_id=?2 AND status='posted'),0) total_expenses,
       COALESCE((SELECT COUNT(*) FROM expenses WHERE organization_id=?1 AND campus_id=?2 AND status='posted' AND financial_account_id IS NULL),0) unallocated_expense_count,
       COALESCE((SELECT SUM(amount) FROM expenses WHERE organization_id=?1 AND campus_id=?2 AND status='posted' AND financial_account_id IS NULL),0) unallocated_expense_amount,
       COALESCE((SELECT COUNT(*) FROM payroll_payments WHERE organization_id=?1 AND campus_id=?2 AND financial_account_id IS NULL),0) unallocated_payroll_count,
       COALESCE((SELECT SUM(amount) FROM payroll_payments WHERE organization_id=?1 AND campus_id=?2 AND financial_account_id IS NULL),0) unallocated_payroll_amount,
       COALESCE((SELECT SUM(balance_amount) FROM fee_invoices WHERE organization_id=?1 AND campus_id=?2 AND status!='void'),0)+
       COALESCE((SELECT SUM(CASE WHEN EXISTS(SELECT 1 FROM fee_invoices li WHERE li.organization_id=s.organization_id AND li.campus_id=?2 AND li.student_id=s.id AND li.invoice_number LIKE 'LEGACY-BALANCE-%' AND li.status!='void') THEN 0 ELSE max(s.opening_balance_due,coalesce((SELECT SUM(h.debit-h.credit) FROM student_historical_ledger_entries h WHERE h.organization_id=s.organization_id AND h.campus_id=?2 AND h.student_id=s.id AND h.deleted_at IS NULL),0)) END)
       FROM students s WHERE s.organization_id=?1 AND EXISTS(SELECT 1 FROM enrollments e WHERE e.student_id=s.id AND e.organization_id=s.organization_id AND e.campus_id=?2)),0) outstanding_balance`,
    )
      .bind(auth.organizationId, campusId)
      .first<Record<string, number>>(),
    env.DB.prepare(
      "SELECT substr(issued_on,1,7) period,sum(total_amount) billed,sum(balance_amount) outstanding FROM fee_invoices WHERE organization_id=?1 AND campus_id=?2 AND issued_on BETWEEN ?3 AND ?4 GROUP BY period ORDER BY period",
    )
      .bind(auth.organizationId, campusId, from, to)
      .all(),
    env.DB.prepare(
      "SELECT substr(payment_date,1,7) period,sum(amount) collected FROM fee_payments WHERE organization_id=?1 AND campus_id=?2 AND status='posted' AND payment_date BETWEEN ?3 AND ?4 GROUP BY period ORDER BY period",
    )
      .bind(auth.organizationId, campusId, from, to)
      .all(),
    env.DB.prepare(
      "SELECT substr(expense_date,1,7) period,sum(amount) expenses FROM expenses WHERE organization_id=?1 AND campus_id=?2 AND status='posted' AND expense_date BETWEEN ?3 AND ?4 GROUP BY period ORDER BY period",
    )
      .bind(auth.organizationId, campusId, from, to)
      .all(),
    env.DB.prepare(
      "SELECT substr(income_date,1,7) period,sum(amount) other_income FROM income_entries WHERE organization_id=?1 AND campus_id=?2 AND status='posted' AND income_date BETWEEN ?3 AND ?4 GROUP BY period ORDER BY period",
    )
      .bind(auth.organizationId, campusId, from, to)
      .all(),
    env.DB.prepare(
      `SELECT a.*,(${accountOpeningForCampus}) scoped_opening FROM financial_accounts a WHERE a.organization_id=?1 AND ${feeAccountScope} ORDER BY a.status='active' DESC,a.account_type,a.name`,
    )
      .bind(auth.organizationId, campusId)
      .all(),
    env.DB.prepare(
      "SELECT r.*,e.expense_date,e.payee,e.description,c.name category_name,requester.display_name requested_by_name,decider.display_name decided_by_name FROM financial_approval_requests r JOIN expenses e ON e.id=r.entity_id AND r.entity_type='expense' JOIN expense_categories c ON c.id=e.category_id LEFT JOIN users requester ON requester.id=r.requested_by LEFT JOIN users decider ON decider.id=r.decided_by WHERE r.organization_id=?1 AND r.campus_id=?2 ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END,r.created_at DESC LIMIT 300",
    )
      .bind(auth.organizationId, campusId)
      .all(),
    env.DB.prepare(
      `SELECT a.*,(${accountOpeningForCampus}) scoped_opening,coalesce((SELECT sum(p.amount) FROM fee_payments p WHERE p.organization_id=a.organization_id AND p.campus_id=?2 AND p.financial_account_id=a.id AND p.status='posted' AND p.payment_date BETWEEN ?3 AND ?4),0)+coalesce((SELECT sum(i.amount) FROM income_entries i WHERE i.organization_id=a.organization_id AND i.campus_id=?2 AND i.financial_account_id=a.id AND i.status='posted' AND i.income_date BETWEEN ?3 AND ?4),0)+coalesce((SELECT sum(r.amount) FROM staff_advance_recoveries r JOIN staff_advances sa ON sa.id=r.advance_id AND sa.organization_id=r.organization_id WHERE r.organization_id=a.organization_id AND sa.campus_id=?2 AND r.financial_account_id=a.id AND r.recovered_on BETWEEN ?3 AND ?4),0)+coalesce((SELECT sum(t.amount) FROM bank_deposit_transfers t WHERE t.organization_id=a.organization_id AND t.campus_id=?2 AND t.target_account_id=a.id AND t.status='posted' AND t.deposit_date BETWEEN ?3 AND ?4),0) period_inflow,coalesce((SELECT sum(e.amount) FROM expenses e WHERE e.organization_id=a.organization_id AND e.campus_id=?2 AND e.financial_account_id=a.id AND e.status='posted' AND e.expense_date BETWEEN ?3 AND ?4),0)+coalesce((SELECT sum(x.amount) FROM payroll_payments x WHERE x.organization_id=a.organization_id AND x.campus_id=?2 AND x.financial_account_id=a.id AND x.payment_date BETWEEN ?3 AND ?4),0)+coalesce((SELECT sum(t.amount) FROM bank_deposit_transfers t WHERE t.organization_id=a.organization_id AND t.campus_id=?2 AND t.source_account_id=a.id AND t.status='posted' AND t.deposit_date BETWEEN ?3 AND ?4),0) period_outflow,(${accountOpeningForCampus})+${cashCutoffAmount("?4")}+coalesce((SELECT sum(p.amount) FROM fee_payments p WHERE p.organization_id=a.organization_id AND p.campus_id=?2 AND p.financial_account_id=a.id AND p.status='posted' AND p.payment_date<=?4),0)+coalesce((SELECT sum(i.amount) FROM income_entries i WHERE i.organization_id=a.organization_id AND i.campus_id=?2 AND i.financial_account_id=a.id AND i.status='posted' AND i.income_date<=?4),0)+coalesce((SELECT sum(r.amount) FROM staff_advance_recoveries r JOIN staff_advances sa ON sa.id=r.advance_id AND sa.organization_id=r.organization_id WHERE r.organization_id=a.organization_id AND sa.campus_id=?2 AND r.financial_account_id=a.id AND r.recovered_on<=?4),0)-coalesce((SELECT sum(e.amount) FROM expenses e WHERE e.organization_id=a.organization_id AND e.campus_id=?2 AND e.financial_account_id=a.id AND e.status='posted' AND e.expense_date<=?4),0)-coalesce((SELECT sum(x.amount) FROM payroll_payments x WHERE x.organization_id=a.organization_id AND x.campus_id=?2 AND x.financial_account_id=a.id AND x.payment_date<=?4),0)-coalesce((SELECT sum(t.amount) FROM bank_deposit_transfers t WHERE t.organization_id=a.organization_id AND t.campus_id=?2 AND t.source_account_id=a.id AND t.status='posted' AND t.deposit_date<=?4),0)+coalesce((SELECT sum(t.amount) FROM bank_deposit_transfers t WHERE t.organization_id=a.organization_id AND t.campus_id=?2 AND t.target_account_id=a.id AND t.status='posted' AND t.deposit_date<=?4),0) current_balance FROM financial_accounts a WHERE a.organization_id=?1 AND ${feeAccountScope} ORDER BY a.status='active' DESC,a.account_type,a.name`,
    )
      .bind(auth.organizationId, campusId, from, to)
      .all(),
    env.DB.prepare(
      `WITH historical AS (
        SELECT student_id,SUM(debit) debit,SUM(credit) credit,SUM(debit-credit) net
        FROM student_historical_ledger_entries WHERE organization_id=?1 AND campus_id=?2 AND deleted_at IS NULL GROUP BY student_id
      ), carried AS (
        SELECT student_id FROM fee_invoices WHERE organization_id=?1 AND campus_id=?2 AND invoice_number LIKE 'LEGACY-BALANCE-%' AND status!='void' GROUP BY student_id
      ), invoice_totals AS (
        SELECT student_id,SUM(total_amount) billed,SUM(discount_amount) discount,SUM(late_fee) fine,SUM(paid_amount) paid,SUM(balance_amount) balance,
          SUM(CASE WHEN status IN ('unpaid','partial') AND balance_amount>0 AND due_on<?3 THEN 1 ELSE 0 END) overdue_count
        FROM fee_invoices WHERE organization_id=?1 AND campus_id=?2 AND status!='void' GROUP BY student_id
      )
      SELECT s.id,s.admission_number,trim(s.first_name||' '||coalesce(s.last_name,'')) student_name,s.city,s.opening_balance_due,s.enrollment_status,
      e.academic_year_id,y.name academic_year_name,g.name grade_name,cl.name class_name,se.name section_name,
      CASE WHEN g.name IS NULL OR g.name='' THEN coalesce(cl.name,'Unassigned') ELSE g.name||' — '||coalesce(cl.name,'Unassigned') END||CASE WHEN se.name IS NULL OR se.name='' THEN '' ELSE ' — '||se.name END placement,
      (SELECT trim(gu.first_name||' '||coalesce(gu.last_name,'')) FROM student_guardians sg JOIN guardians gu ON gu.id=sg.guardian_id AND gu.organization_id=s.organization_id WHERE sg.student_id=s.id ORDER BY sg.is_primary DESC LIMIT 1) guardian_name,
      (SELECT gu.primary_phone FROM student_guardians sg JOIN guardians gu ON gu.id=sg.guardian_id AND gu.organization_id=s.organization_id WHERE sg.student_id=s.id ORDER BY sg.is_primary DESC LIMIT 1) guardian_phone,
      (SELECT gu.national_id FROM student_guardians sg JOIN guardians gu ON gu.id=sg.guardian_id AND gu.organization_id=s.organization_id WHERE sg.student_id=s.id ORDER BY sg.is_primary DESC LIMIT 1) guardian_national_id,
      (SELECT f.id FROM student_guardians sg JOIN guardians gu ON gu.id=sg.guardian_id AND gu.organization_id=s.organization_id LEFT JOIN families f ON f.id=gu.family_id AND f.organization_id=s.organization_id WHERE sg.student_id=s.id ORDER BY sg.is_primary DESC LIMIT 1) family_id,
      (SELECT f.family_name FROM student_guardians sg JOIN guardians gu ON gu.id=sg.guardian_id AND gu.organization_id=s.organization_id LEFT JOIN families f ON f.id=gu.family_id AND f.organization_id=s.organization_id WHERE sg.student_id=s.id ORDER BY sg.is_primary DESC LIMIT 1) family_name,
      CASE WHEN carried.student_id IS NOT NULL THEN s.opening_balance_due+coalesce(it.billed,0)
        ELSE max(s.opening_balance_due,coalesce(h.net,0))+coalesce(h.credit,0)+coalesce(it.billed,0) END total_billed,
      coalesce(it.discount,0) total_discount,coalesce(it.fine,0) total_fine,
      CASE WHEN carried.student_id IS NOT NULL THEN coalesce(it.paid,0) ELSE coalesce(h.credit,0)+coalesce(it.paid,0) END total_paid,
      CASE WHEN carried.student_id IS NOT NULL THEN s.opening_balance_due+coalesce(it.balance,0)
        ELSE max(s.opening_balance_due,coalesce(h.net,0))+coalesce(it.balance,0) END balance_due,
      CASE WHEN carried.student_id IS NOT NULL THEN coalesce(it.overdue_count,0)
        ELSE coalesce(it.overdue_count,0)+CASE WHEN max(s.opening_balance_due,coalesce(h.net,0))>0 THEN 1 ELSE 0 END END overdue_count,
      CASE WHEN carried.student_id IS NOT NULL THEN 0 ELSE max(s.opening_balance_due,coalesce(h.net,0)) END legacy_balance_due,
      (SELECT i.id FROM fee_invoices i WHERE i.student_id=s.id AND i.organization_id=s.organization_id AND i.campus_id=?2 AND i.status IN ('unpaid','partial') AND i.balance_amount>0 ORDER BY i.due_on,i.created_at LIMIT 1) next_invoice_id,
      (SELECT max(p.payment_date) FROM fee_payments p WHERE p.student_id=s.id AND p.organization_id=s.organization_id AND p.campus_id=?2 AND p.status='posted') last_payment_date
      FROM students s LEFT JOIN enrollments e ON e.student_id=s.id AND e.organization_id=s.organization_id AND e.campus_id=?2 AND e.status='active'
      LEFT JOIN academic_years y ON y.id=e.academic_year_id LEFT JOIN classes cl ON cl.id=e.class_id LEFT JOIN grade_levels g ON g.id=cl.grade_level_id LEFT JOIN sections se ON se.id=e.section_id
      LEFT JOIN historical h ON h.student_id=s.id LEFT JOIN carried ON carried.student_id=s.id LEFT JOIN invoice_totals it ON it.student_id=s.id
      WHERE s.organization_id=?1 AND ((s.enrollment_status NOT IN ('archived','withdrawn') AND EXISTS(SELECT 1 FROM enrollments hx WHERE hx.student_id=s.id AND hx.organization_id=s.organization_id AND hx.campus_id=?2))
        OR (?4=1 AND s.home_campus_id=?2 AND s.enrollment_status IN ('archived','withdrawn'))) ORDER BY g.sort_order,cl.sort_order,se.name,s.first_name,s.last_name`,
    )
      .bind(auth.organizationId, campusId, today, auth.personalParent || auth.personalStudent ? 0 : 1)
      .all(),
  ]);
  const periods = new Map<string, Record<string, unknown>>();
  for (const row of [
    ...invoiceReport.results,
    ...paymentReport.results,
    ...expenseReport.results,
    ...incomeReport.results,
  ]) {
    const period = String((row as Record<string, unknown>).period);
    periods.set(period, {
      ...(periods.get(period) || {
        period,
        billed: 0,
        collected: 0,
        expenses: 0,
        other_income: 0,
        outstanding: 0,
      }),
      ...row,
    });
  }
  const report = [...periods.values()]
    .sort((a, b) => String(a.period).localeCompare(String(b.period)))
    .map((row) => ({
      ...row,
      net:
        Number(row.collected || 0) +
        Number(row.other_income || 0) -
        Number(row.expenses || 0),
    }));
  const canViewFinancial = auth.permissions.has("fees.financial"),
    redact = (rows: unknown[]) =>
      canViewFinancial
        ? rows
        : rows.map((value) => {
            const row = { ...(value as Record<string, unknown>) };
            for (const key of [
              "amount",
              "gross_amount",
              "subtotal",
              "discount_amount",
              "late_fee",
              "total_amount",
              "paid_amount",
              "balance_amount",
              "billed",
              "collected",
              "expenses",
              "other_income",
              "outstanding",
              "net",
              "value",
              "maximum_amount",
              "opening_balance",
              "period_inflow",
              "period_outflow",
              "current_balance",
              "opening_balance_due",
              "total_billed",
              "total_discount",
              "total_fine",
              "total_paid",
              "balance_due",
              "legacy_balance_due",
            ])
              if (key in row) row[key] = null;
            return row;
          });
  const scopedAccounts = (rows:unknown[]) => rows.map(value=>{
    const {scoped_opening, ...row}=value as Record<string,unknown>;
    if(!row.campus_id && !auth.campuses.some(c=>c.id===campusId && c.isMain)) row.account_number_masked=null;
    return {...row,opening_balance:scoped_opening};
  });
  return Response.json(
    {
      campusId,
      campuses: auth.campuses.filter(c=>!auth.activeCampusId || c.id===auth.activeCampusId),
      categories: categories.results,
      structures: redact(structures.results),
      items: redact(items.results),
      assignments: redact(assignments.results),
      students: students.results,
      academicYears: years.results,
      classes: classes.results,
      invoices: redact(invoices.results),
      payments: redact(payments.results),
      lateFeeRules: redact(lateFeeRules.results),
      lateFeeApplications: redact(lateFeeApplications.results),
      expenseCategories: expenseCategories.results,
      incomeCategories: incomeCategories.results,
      expenses: redact(expenses.results),
      incomeEntries: redact(incomeEntries.results),
      financialTotals: canViewFinancial ? financialTotals : null,
      report: auth.permissions.has("finance.reports") ? redact(report) : [],
      reportFrom: from,
      reportTo: to,
      financialAccounts: redact(scopedAccounts(financialAccounts.results)),
      approvalRequests: redact(approvalRequests.results),
      accountSummaries: redact(scopedAccounts(accountSummaries.results)),
      balanceRegister: redact(balanceRegister.results).map(row=>({...row as Record<string,unknown>,statement_campus_id:campusId})),
      canCopyMainStructures: auth.organizationWide && auth.permissions.has("settings.edit") && auth.permissions.has("fees.manage") &&
        canViewFinancial && /^hadi campus$/i.test(auth.campuses.find(c=>c.id===campusId)?.name??""),
      canManage: auth.permissions.has("fees.manage"),
      canAssign: auth.permissions.has("fees.assign"),
      canInvoice: auth.permissions.has("fees.invoice"),
      canCollect: auth.permissions.has("fees.collect"),
      canLateFees: auth.permissions.has("fees.late_fees"),
      canManageExpenses: auth.permissions.has("expenses.manage"),
      canViewReports: auth.permissions.has("finance.reports"),
      canManageAccounts: auth.permissions.has("finance.accounts"),
      canApproveFinance: auth.permissions.has("finance.approve"),
      canExportFinance: auth.permissions.has("finance.export"),
      canViewFinancial,
      canPrint: auth.permissions.has("fees.print"),
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}
export async function POST(request: Request) {
  const same = requireSameOrigin(request);
  if (same) return same;
  const auth = await authorize();
  if (!auth)
    return Response.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  await ensureImportedLedgerRemovalSchema();
  if (!(await enforceRateLimit(auth, "fees.change", 80, 300)))
    return Response.json(
      { error: "Too many fee changes. Try again later." },
      { status: 429 },
    );
  const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null,
    action = clean(body?.action, 30),
    campusId = clean(body?.campusId),
    permission =
      action === "assign_student"
        ? "fees.assign"
        : action === "generate_invoices"
          ? "fees.invoice"
          : action === "collect_payment" || action === "carry_legacy_balance" || action === "carry_legacy_balances_batch"
            ? "fees.collect"
            : action === "create_late_fee_rule" || action === "apply_late_fees"
              ? "fees.late_fees"
              : action === "create_expense_category" ||
                  action === "create_income_category" ||
                  action === "record_expense" ||
                  action === "record_income" ||
                  action === "restore_financial_voids_batch"
                ? "expenses.manage"
                : action === "create_financial_account"
                  ? "finance.accounts"
                  : action === "approve_expense" || action === "reject_expense"
                    ? "finance.approve"
                    : "fees.manage";
  if (!auth.permissions.has(permission))
    return Response.json(
      { error: "You do not have permission for this action." },
      { status: 403 },
    );
  if(auth.activeCampusId && campusId!==auth.activeCampusId)return Response.json({error:"Select the target campus before changing its financial records."},{status:403});
  const denied = await requireCampusAccess(auth, campusId, permission);
  if (denied) return denied;
  const datedMutation = clean(
    body?.paymentDate ??
      body?.expenseDate ??
      body?.incomeDate ??
      body?.issuedOn ??
      body?.transactionDate,
    10,
  );
  if (datedMutation) {
    const locked = await financialPeriodLockResponse(
      auth.organizationId,
      campusId,
      datedMutation,
    );
    if (locked) return locked;
  }
  if (action === "restore_financial_voids_batch") {
    const entity = clean(body?.entity, 20);
    if (entity !== "expense" && entity !== "income")
      return Response.json(
        { error: "Select the income or expense register to restore." },
        { status: 400 },
      );
    const cursor = clean(body?.cursor, 100);
    const limit = Math.min(50, Math.max(1, Number(body?.limit) || 50));
    const expense = entity === "expense";
    const table = expense ? "expenses" : "income_entries";
    const dateColumn = expense ? "expense_date" : "income_date";
    const rows = await env.DB.prepare(
      `SELECT id,${dateColumn} transaction_date,amount,description,reference_number,status FROM ${table} WHERE organization_id=?1 AND campus_id=?2 AND status='void' AND id>?3 ORDER BY id LIMIT ?4`,
    )
      .bind(auth.organizationId, campusId, cursor, limit)
      .all<{
        id: string;
        transaction_date: string;
        amount: number;
        description: string | null;
        reference_number: string | null;
        status: string;
      }>();
    const [postedRows, locks] = await Promise.all([
      env.DB.prepare(
        `SELECT ${dateColumn} transaction_date,reference_number FROM ${table} WHERE organization_id=?1 AND campus_id=?2 AND status='posted'`,
      )
        .bind(auth.organizationId, campusId)
        .all<{ transaction_date: string; reference_number: string | null }>(),
      env.DB.prepare(
        "SELECT period_start,period_end FROM financial_period_locks WHERE organization_id=?1 AND campus_id=?2 AND status='locked'",
      )
        .bind(auth.organizationId, campusId)
        .all<{ period_start: string; period_end: string }>(),
    ]);
    const postedDates = new Set(postedRows.results.map((entry) => clean(entry.transaction_date, 10)));
    const postedReferences = new Set(
      postedRows.results.map((entry) => financeReferenceKey(entry.reference_number)).filter(Boolean),
    );
    const lockedDate = (date: string) =>
      locks.results.some((lock) => date >= lock.period_start && date <= lock.period_end);
    const datesRestoredInBatch = new Set<string>();
    const referencesRestoredInBatch = new Set<string>();
    let restoredCount = 0;
    let restoredAmount = 0;
    let skippedDuplicateCount = 0;
    let skippedLockedCount = 0;
    let skippedCount = 0;
    const samples: { reference: string; reason: string }[] = [];
    const updates: Array<{ row: (typeof rows.results)[number]; amount: number; transactionDate: string }> = [];
    for (const row of rows.results) {
      const transactionDate = clean(row.transaction_date, 10);
      if (!iso.test(transactionDate)) {
        skippedCount++;
        if (samples.length < 8)
          samples.push({ reference: clean(row.reference_number, 80) || row.id, reason: "invalid date" });
        continue;
      }
      if (lockedDate(transactionDate)) {
        skippedLockedCount++;
        if (samples.length < 8)
          samples.push({ reference: clean(row.reference_number, 80) || row.id, reason: "financial period locked" });
        continue;
      }
      const amount = Number(row.amount || 0);
      const referenceKey = financeReferenceKey(row.reference_number);
      const duplicateByReference = Boolean(referenceKey) && postedReferences.has(referenceKey);
      // Reconciliation rule: only one non-void finance record may be active per date.
      // This also collapses a same-day group of legacy/category copies to one record.
      if (
        duplicateByReference ||
        postedDates.has(transactionDate) ||
        datesRestoredInBatch.has(transactionDate) ||
        (referenceKey && referencesRestoredInBatch.has(referenceKey))
      ) {
        skippedDuplicateCount++;
        if (samples.length < 8)
          samples.push({ reference: clean(row.reference_number, 80) || row.id, reason: "same-day or matching-reference finance record already exists" });
        continue;
      }
      datesRestoredInBatch.add(transactionDate);
      if (referenceKey) referencesRestoredInBatch.add(referenceKey);
      updates.push({ row, amount, transactionDate });
    }
    if (updates.length) {
      const results = await env.DB.batch(
        updates.map(({ row }) => env.DB.prepare(
        `UPDATE ${table} SET status='posted',updated_at=unixepoch()*1000 WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND status='void'`,
      )
          .bind(row.id, auth.organizationId, campusId)),
      );
      const restored = updates.filter((_, index) => Number(results[index]?.meta?.changes || 0) > 0);
      skippedCount += updates.length - restored.length;
      if (restored.length) await env.DB.batch(restored.map(({ row, amount, transactionDate }) => env.DB.prepare(
        "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,?5,?6,?7,'success',?8)",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        campusId,
        auth.userId,
        `finance.${entity}.restore`,
        entity,
        row.id,
        safeMetadata({
          amount,
          transactionDate,
          reference: clean(row.reference_number, 120),
          source: "user-authorized historical reconciliation",
        }),
      )));
      restoredCount = restored.length;
      restoredAmount = restored.reduce((sum, entry) => sum + entry.amount, 0);
    }
    const lastId = rows.results.at(-1)?.id || "";
    return Response.json({
      ok: true,
      entity,
      processed: rows.results.length,
      restoredCount,
      restoredAmount,
      skippedDuplicateCount,
      skippedLockedCount,
      skippedCount,
      samples,
      cursor: rows.results.length === limit ? lastId : null,
    });
  }
  if(action==="carry_legacy_balance"){
    const studentId=clean(body?.studentId,100),issuedOn=iso.test(datedMutation)?datedMutation:new Date().toISOString().slice(0,10);
    if(!studentId)return Response.json({error:"Select a student for the historical balance voucher."},{status:400});
    const result=await prepareLegacyBalanceVoucher({studentId,organizationId:auth.organizationId,campusId,userId:auth.userId,issuedOn});
    return Response.json(result,{status:result.status||200});
  }
  if(action==="carry_legacy_balances_batch"){
    const issuedOn=iso.test(datedMutation)?datedMutation:new Date().toISOString().slice(0,10),cursor=clean(body?.cursor,100),limit=Math.min(25,Math.max(1,Number(body?.limit)||25));
    const candidates=await env.DB.prepare(`SELECT s.id,s.admission_number FROM students s JOIN enrollments e ON e.student_id=s.id AND e.organization_id=s.organization_id AND e.campus_id=?2 AND e.status='active' WHERE s.organization_id=?1 AND s.enrollment_status='active' AND s.id>?3 AND max(coalesce(s.opening_balance_due,0),coalesce((SELECT sum(h.debit-h.credit) FROM student_historical_ledger_entries h WHERE h.organization_id=s.organization_id AND h.campus_id=?2 AND h.student_id=s.id AND h.deleted_at IS NULL),0))>0 AND NOT EXISTS(SELECT 1 FROM fee_invoices carry WHERE carry.organization_id=s.organization_id AND carry.campus_id=?2 AND carry.student_id=s.id AND carry.invoice_number LIKE 'LEGACY-BALANCE-%' AND carry.status!='void') ORDER BY s.id LIMIT ?4`).bind(auth.organizationId,campusId,cursor,limit).all<{id:string;admission_number:string}>();
    const results:LegacyCarryResult[]=[];
    for(const candidate of candidates.results)results.push({...await prepareLegacyBalanceVoucher({studentId:candidate.id,organizationId:auth.organizationId,campusId,userId:auth.userId,issuedOn}),studentId:candidate.id,admissionNumber:candidate.admission_number});
    const created=results.filter(result=>result.ok&&!result.existing),createdTotal=created.reduce((sum,result)=>sum+Number(result.balance||0),0),last=candidates.results.at(-1)?.id||null;
    return Response.json({ok:true,created:created.length,createdTotal,results,cursor:candidates.results.length===limit?last:null});
  }
  if (action === "create_category") {
    const name = clean(body?.name),
      code = clean(body?.code, 30).toUpperCase(),
      frequency = clean(body?.frequency, 20),
      refundable = body?.refundable === true;
    if (
      !name ||
      !/^[A-Z][A-Z0-9-]{1,29}$/.test(code) ||
      !["once", "monthly", "quarterly", "annual"].includes(frequency)
    )
      return Response.json(
        {
          error:
            "Category code must start with a letter and use only letters, numbers or hyphens, for example TUITION-2027. Enter the PKR amount later in Fee Structures.",
        },
        { status: 400 },
      );
    const existing = await env.DB.prepare(
      "SELECT id,name,status FROM fee_categories WHERE organization_id=?1 AND code=?2",
    )
      .bind(auth.organizationId, code)
      .first<{ id: string; name: string; status: string }>();
    if (existing?.status === "active")
      return Response.json(
        {
          error: `Code ${code} is already used by “${existing.name}”. Edit that category instead of creating a duplicate.`,
          existingId: existing.id,
        },
        { status: 409 },
      );
    if (existing) {
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE fee_categories SET name=?1,frequency=?2,refundable=?3,status='active',updated_at=unixepoch()*1000 WHERE id=?4 AND organization_id=?5",
        ).bind(
          name,
          frequency,
          refundable ? 1 : 0,
          existing.id,
          auth.organizationId,
        ),
        env.DB.prepare(
          "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'fee.category.restore','fee_category',?5,'success',?6)",
        ).bind(
          crypto.randomUUID(),
          auth.organizationId,
          campusId,
          auth.userId,
          existing.id,
          safeMetadata({ code, previousStatus: existing.status }),
        ),
      ]);
      return Response.json({
        ok: true,
        id: existing.id,
        restored: true,
        message: `The archived ${code} category was restored and updated.`,
      });
    }
    const id = crypto.randomUUID();
    try {
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO fee_categories (id,organization_id,name,code,frequency,refundable,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7)",
        ).bind(
          id,
          auth.organizationId,
          name,
          code,
          frequency,
          refundable ? 1 : 0,
          auth.userId,
        ),
        env.DB.prepare(
          "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'fee.category.create','fee_category',?5,'success')",
        ).bind(
          crypto.randomUUID(),
          auth.organizationId,
          campusId,
          auth.userId,
          id,
        ),
      ]);
      return Response.json({ ok: true, id });
    } catch (error) {
      console.error("fee_category_create_failed", {
        organizationId: auth.organizationId,
        code,
        error: error instanceof Error ? error.message : "database_error",
      });
      return Response.json(
        {
          error:
            "The fee category could not be saved because of a database conflict. Refresh the list and try again.",
        },
        { status: 409 },
      );
    }
  }
  if (action === "create_structure") {
    const name = clean(body?.name),
      code = clean(body?.code, 30).toUpperCase(),
      academicYearId = clean(body?.academicYearId),
      classId = clean(body?.classId) || null,
      effectiveFrom = clean(body?.effectiveFrom, 10),
      dueDay = Math.max(1, Math.min(28, Number(body?.dueDay) || 10));
    if (!name || !code || !academicYearId || !iso.test(effectiveFrom))
      return Response.json(
        { error: "Complete the fee structure details." },
        { status: 400 },
      );
    const [year, klass] = await Promise.all([
      env.DB.prepare(
        "SELECT id FROM academic_years WHERE id=?1 AND organization_id=?2",
      )
        .bind(academicYearId, auth.organizationId)
        .first(),
      classId
        ? env.DB.prepare(
            "SELECT id FROM classes WHERE id=?1 AND organization_id=?2 AND (campus_id IS NULL OR campus_id=?3)",
          )
            .bind(classId, auth.organizationId, campusId)
            .first()
        : Promise.resolve({ id: null }),
    ]);
    if (!year || (classId && !klass))
      return Response.json(
        { error: "Invalid academic year or class." },
        { status: 400 },
      );
    const id = crypto.randomUUID();
    try {
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO fee_structures (id,organization_id,campus_id,academic_year_id,class_id,name,code,effective_from,due_day,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
        ).bind(
          id,
          auth.organizationId,
          campusId,
          academicYearId,
          classId,
          name,
          code,
          effectiveFrom,
          dueDay,
          auth.userId,
        ),
        env.DB.prepare(
          "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'fee.structure.create','fee_structure',?5,'success')",
        ).bind(
          crypto.randomUUID(),
          auth.organizationId,
          campusId,
          auth.userId,
          id,
        ),
      ]);
      return Response.json({ ok: true, id });
    } catch {
      return Response.json(
        { error: "That fee structure code already exists." },
        { status: 409 },
      );
    }
  }
  if (action === "add_item") {
    const structureId = clean(body?.structureId),
      categoryId = clean(body?.categoryId),
      amount = Math.max(0, Math.round(Number(body?.amount) || 0)),
      mandatory = body?.mandatory === true;
    const [structure, category] = await Promise.all([
      env.DB.prepare(
        "SELECT id FROM fee_structures WHERE id=?1 AND organization_id=?2 AND (campus_id IS NULL OR campus_id=?3)",
      )
        .bind(structureId, auth.organizationId, campusId)
        .first(),
      env.DB.prepare(
        "SELECT id FROM fee_categories WHERE id=?1 AND organization_id=?2 AND status='active'",
      )
        .bind(categoryId, auth.organizationId)
        .first(),
    ]);
    if (!structure || !category)
      return Response.json(
        { error: "Invalid fee structure or category." },
        { status: 400 },
      );
    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO fee_structure_items (id,organization_id,fee_structure_id,fee_category_id,amount,mandatory) VALUES (?1,?2,?3,?4,?5,?6) ON CONFLICT(fee_structure_id,fee_category_id) DO UPDATE SET amount=excluded.amount,mandatory=excluded.mandatory,updated_at=unixepoch()*1000",
      ).bind(
        id,
        auth.organizationId,
        structureId,
        categoryId,
        amount,
        mandatory ? 1 : 0,
      ),
      env.DB.prepare(
        "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'fee.structure.item.save','fee_structure',?5,'success',?6)",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        campusId,
        auth.userId,
        structureId,
        safeMetadata({ categoryId, amount }),
      ),
    ]);
    return Response.json({ ok: true });
  }
  if (action === "assign_student") {
    const studentId = clean(body?.studentId),
      structureId = clean(body?.structureId),
      discountType = clean(body?.discountType, 20) || "none",
      discountValue = Math.max(0, Math.round(Number(body?.discountValue) || 0)),
      discountReason = clean(body?.discountReason, 300) || null,
      startsOn = clean(body?.startsOn, 10);
    if (
      !studentId ||
      !structureId ||
      !iso.test(startsOn) ||
      !["none", "fixed", "percentage"].includes(discountType) ||
      (discountType === "percentage" && discountValue > 100)
    )
      return Response.json(
        { error: "Enter a valid student fee assignment." },
        { status: 400 },
      );
    const [student, structure] = await Promise.all([
      env.DB.prepare(
        "SELECT s.id,e.academic_year_id,e.class_id FROM students s JOIN enrollments e ON e.student_id=s.id AND e.status='active' WHERE s.id=?1 AND s.organization_id=?2 AND e.campus_id=?3",
      )
        .bind(studentId, auth.organizationId, campusId)
        .first<{ id: string; academic_year_id: string; class_id: string }>(),
      env.DB.prepare(
        "SELECT id,academic_year_id,class_id FROM fee_structures WHERE id=?1 AND organization_id=?2 AND (campus_id IS NULL OR campus_id=?3) AND status='active'",
      )
        .bind(structureId, auth.organizationId, campusId)
        .first<{
          id: string;
          academic_year_id: string;
          class_id: string | null;
        }>(),
    ]);
    if (
      !student ||
      !structure ||
      student.academic_year_id !== structure.academic_year_id ||
      (structure.class_id && structure.class_id !== student.class_id)
    )
      return Response.json(
        {
          error:
            "The selected structure does not match this student's enrollment.",
        },
        { status: 400 },
      );
    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO student_fee_assignments (id,organization_id,campus_id,academic_year_id,student_id,fee_structure_id,discount_type,discount_value,discount_reason,starts_on,assigned_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11) ON CONFLICT(academic_year_id,student_id) DO UPDATE SET fee_structure_id=excluded.fee_structure_id,discount_type=excluded.discount_type,discount_value=excluded.discount_value,discount_reason=excluded.discount_reason,starts_on=excluded.starts_on,ends_on=NULL,status='active',assigned_by=excluded.assigned_by,updated_at=unixepoch()*1000",
      ).bind(
        id,
        auth.organizationId,
        campusId,
        student.academic_year_id,
        studentId,
        structureId,
        discountType,
        discountValue,
        discountReason,
        startsOn,
        auth.userId,
      ),
      env.DB.prepare(
        "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'student.fee.assign','student',?5,'success',?6)",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        campusId,
        auth.userId,
        studentId,
        safeMetadata({ structureId, discountType, discountValue }),
      ),
    ]);
    return Response.json({ ok: true });
  }
  if (action === "generate_invoices") {
    const billingMonth = normalizeMonth(body?.billingMonth),
      issuedOn = normalizeDate(body?.issuedOn),
      dueOn = normalizeDate(body?.dueOn),
      voucherScope = clean(body?.voucherScope, 10),
      studentId = clean(body?.studentId),
      classIds = Array.isArray(body?.classIds)
        ? [
            ...new Set(
              body.classIds.map((value) => clean(value)).filter(Boolean),
            ),
          ].slice(0, 50)
        : [],
      confirmCampus = body?.confirmCampus === true,
      applyAdvanceCredit = body?.applyAdvanceCredit === true,
      optionalCategoryIds = Array.isArray(body?.optionalCategoryIds)
        ? [
            ...new Set(
              body.optionalCategoryIds
                .map((value) => clean(value))
                .filter(Boolean),
            ),
          ].slice(0, 50)
        : [];
    if (!billingMonth)
      return Response.json(
        { error: "Choose a valid billing month." },
        { status: 400 },
      );
    if (!issuedOn)
      return Response.json(
        { error: "Choose a valid invoice issue date." },
        { status: 400 },
      );
    if (!dueOn)
      return Response.json(
        { error: "Choose a valid invoice due date." },
        { status: 400 },
      );
    if (dueOn < issuedOn)
      return Response.json(
        { error: "The due date cannot be earlier than the issue date." },
        { status: 400 },
      );
    if (!["student", "class", "campus"].includes(voucherScope))
      return Response.json(
        {
          error:
            "Choose whether to create vouchers by campus, grade/class or student.",
        },
        { status: 400 },
      );
    if (voucherScope === "student" && !studentId)
      return Response.json(
        { error: "Select one student for this voucher." },
        { status: 400 },
      );
    if (voucherScope === "class" && !classIds.length)
      return Response.json(
        { error: "Select at least one class or batch." },
        { status: 400 },
      );
    if (voucherScope === "campus" && !confirmCampus)
      return Response.json(
        { error: "Confirm the campus-wide voucher action before continuing." },
        { status: 400 },
      );
    const assignmentRows = await env.DB.prepare(
      "SELECT a.*,s.admission_number,f.due_day,e.class_id FROM student_fee_assignments a JOIN students s ON s.id=a.student_id JOIN fee_structures f ON f.id=a.fee_structure_id LEFT JOIN enrollments e ON e.student_id=a.student_id AND e.academic_year_id=a.academic_year_id AND e.campus_id=a.campus_id AND e.status='active' WHERE a.organization_id=?1 AND a.campus_id=?2 AND a.status='active' AND a.starts_on<=?3 AND (a.ends_on IS NULL OR a.ends_on>=?3)",
    )
      .bind(auth.organizationId, campusId, `${billingMonth}-28`)
      .all<Record<string, unknown>>();
    const assignments = assignmentRows.results.filter(
      (assignment) =>
        voucherScope === "campus" ||
        (voucherScope === "student" &&
          String(assignment.student_id) === studentId) ||
        (voucherScope === "class" &&
          classIds.includes(String(assignment.class_id))),
    );
    let created = 0,
      skipped = 0,
      appliedCreditTotal = 0;
    for (const assignment of assignments) {
      const existing = await env.DB.prepare(
        "SELECT id FROM fee_invoices WHERE academic_year_id=?1 AND student_id=?2 AND billing_month=?3",
      )
        .bind(assignment.academic_year_id, assignment.student_id, billingMonth)
        .first();
      if (existing) {
        skipped++;
        continue;
      }
      const rows = await env.DB.prepare(
        "SELECT i.fee_category_id,i.amount,c.name,c.frequency FROM fee_structure_items i JOIN fee_categories c ON c.id=i.fee_category_id WHERE i.organization_id=?1 AND i.fee_structure_id=?2 AND c.status='active'",
      )
        .bind(auth.organizationId, assignment.fee_structure_id)
        .all<Record<string, unknown>>();
      const applicable: Record<string, unknown>[] = [];
      for (const item of rows.results) {
        const frequency = String(item.frequency);
        if (frequency === "monthly") {
          applicable.push(item);
          continue;
        }
        if (!optionalCategoryIds.includes(String(item.fee_category_id)))
          continue;
        let duplicateSql =
          "SELECT count(*) value FROM fee_invoice_items ii JOIN fee_invoices inv ON inv.id=ii.invoice_id WHERE ii.organization_id=?1 AND inv.student_id=?2 AND ii.fee_category_id=?3 AND inv.status!='void'";
        const bindings: unknown[] = [
          auth.organizationId,
          assignment.student_id,
          item.fee_category_id,
        ];
        if (frequency === "annual") {
          duplicateSql += " AND inv.academic_year_id=?4";
          bindings.push(assignment.academic_year_id);
        } else if (frequency === "quarterly") {
          const monthNumber = Number(billingMonth.slice(5)),
            quarterStart = Math.floor((monthNumber - 1) / 3) * 3 + 1,
            quarterEnd = quarterStart + 2;
          duplicateSql +=
            " AND substr(inv.billing_month,1,4)=?4 AND cast(substr(inv.billing_month,6,2) AS INTEGER) BETWEEN ?5 AND ?6";
          bindings.push(billingMonth.slice(0, 4), quarterStart, quarterEnd);
        }
        const charged = await env.DB.prepare(duplicateSql)
          .bind(...bindings)
          .first<{ value: number }>();
        if (!Number(charged?.value || 0)) applicable.push(item);
      }
      const subtotal = applicable.reduce((n, v) => n + Number(v.amount), 0),
        assignmentDiscount =
          assignment.discount_type === "percentage"
            ? Math.round((subtotal * Number(assignment.discount_value)) / 100)
            : assignment.discount_type === "fixed"
              ? Math.min(subtotal, Number(assignment.discount_value))
              : 0;
      const concessionRows = await env.DB.prepare(
        `SELECT id,name,concession_type,value,fee_category_id FROM fee_concessions
         WHERE organization_id=?1 AND campus_id=?2 AND academic_year_id=?3 AND student_id=?4
         AND status='approved' AND starts_on<=?5 AND (ends_on IS NULL OR ends_on>=?5)
         ORDER BY created_at,id`,
      )
        .bind(
          auth.organizationId,
          campusId,
          assignment.academic_year_id,
          assignment.student_id,
          dueOn,
        )
        .all<Record<string, unknown>>();
      let concessionDiscount = 0;
      const appliedConcessions: {
        row: Record<string, unknown>;
        amount: number;
      }[] = [];
      for (const concession of concessionRows.results) {
        const eligibleSubtotal = concession.fee_category_id
          ? applicable
              .filter(
                (item) => item.fee_category_id === concession.fee_category_id,
              )
              .reduce((sum, item) => sum + Number(item.amount || 0), 0)
          : subtotal;
        if (eligibleSubtotal <= 0) continue;
        const calculated =
          concession.concession_type === "percentage"
            ? Math.round(
                (eligibleSubtotal * Number(concession.value || 0)) / 100,
              )
            : Number(concession.value || 0);
        const remaining = Math.max(
          0,
          subtotal - assignmentDiscount - concessionDiscount,
        );
        const amount = Math.min(remaining, eligibleSubtotal, Math.max(0, calculated));
        if (amount > 0) {
          concessionDiscount += amount;
          appliedConcessions.push({ row: concession, amount });
        }
      }
      const discount = Math.min(
          subtotal,
          assignmentDiscount + concessionDiscount,
        ),
        total = Math.max(0, subtotal - discount),
        invoiceId = crypto.randomUUID(),
        invoiceNumber = `INV-${billingMonth.replace("-", "")}-${String(
          assignment.admission_number,
        )
          .replace(/[^A-Za-z0-9]/g, "")
          .slice(-12)}`;
      if (!applicable.length) {
        skipped++;
        continue;
      }
      let creditApplied = 0;
      if (applyAdvanceCredit && total > 0) {
        const balanceRow = await env.DB.prepare(
          "SELECT coalesce(sum(amount),0) balance FROM student_fee_credit_transactions WHERE organization_id=?1 AND campus_id=?2 AND student_id=?3 AND status='posted'",
        )
          .bind(auth.organizationId, campusId, assignment.student_id)
          .first<{ balance: number }>();
        creditApplied = Math.min(
          total,
          Math.max(0, Number(balanceRow?.balance || 0)),
        );
      }
      const balanceAmount = total - creditApplied,
        invoiceStatus = balanceAmount === 0
          ? "paid"
          : creditApplied > 0
            ? "partial"
            : "unpaid";
      const statements = [
        env.DB.prepare(
          "INSERT INTO fee_invoices (id,organization_id,campus_id,academic_year_id,student_id,fee_assignment_id,invoice_number,billing_month,issued_on,due_on,subtotal,discount_amount,total_amount,paid_amount,balance_amount,status,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17)",
        ).bind(
          invoiceId,
          auth.organizationId,
          campusId,
          assignment.academic_year_id,
          assignment.student_id,
          assignment.id,
          invoiceNumber,
          billingMonth,
          issuedOn,
          dueOn,
          subtotal,
          discount,
          total,
          creditApplied,
          balanceAmount,
          invoiceStatus,
          auth.userId,
        ),
        ...applicable.map((v) =>
          env.DB.prepare(
            "INSERT INTO fee_invoice_items (id,organization_id,invoice_id,fee_category_id,description,amount) VALUES (?1,?2,?3,?4,?5,?6)",
          ).bind(
            crypto.randomUUID(),
            auth.organizationId,
            invoiceId,
            v.fee_category_id,
            v.name,
            v.amount,
          ),
        ),
        ...appliedConcessions.map(({ row, amount }) =>
          env.DB.prepare(
            "INSERT INTO fee_invoice_concessions (id,organization_id,invoice_id,concession_id,description,applied_amount) VALUES (?1,?2,?3,?4,?5,?6)",
          ).bind(
            crypto.randomUUID(),
            auth.organizationId,
            invoiceId,
            row.id,
            row.name,
            amount,
          ),
        ),
        ...(creditApplied > 0
          ? [
              env.DB.prepare(
                "INSERT INTO student_fee_credit_transactions (id,organization_id,campus_id,student_id,invoice_id,transaction_type,amount,transaction_date,notes,created_by) VALUES (?1,?2,?3,?4,?5,'application',?6,?7,?8,?9)",
              ).bind(
                crypto.randomUUID(),
                auth.organizationId,
                campusId,
                assignment.student_id,
                invoiceId,
                -creditApplied,
                issuedOn,
                `Advance credit applied automatically to ${invoiceNumber} during voucher creation.`,
                auth.userId,
              ),
            ]
          : []),
        env.DB.prepare(
          "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'fee.invoice.generate','fee_invoice',?5,'success',?6)",
        ).bind(
          crypto.randomUUID(),
          auth.organizationId,
          campusId,
          auth.userId,
          invoiceId,
          safeMetadata({
            billingMonth,
            total,
            assignmentDiscount,
            concessionDiscount,
            creditApplied,
            balanceAmount,
          }),
        ),
        ...(creditApplied > 0
          ? [
              env.DB.prepare(
                "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'fee.credit.apply','student_fee_credit',?5,'success',?6)",
              ).bind(
                crypto.randomUUID(),
                auth.organizationId,
                campusId,
                auth.userId,
                invoiceId,
                safeMetadata({ invoiceId, studentId: assignment.student_id, amount: creditApplied, billingMonth, source: "voucher_creation" }),
              ),
            ]
          : []),
      ];
      await env.DB.batch(statements);
      if (creditApplied > 0) appliedCreditTotal += creditApplied;
      if (balanceAmount > 0)
        await queueFinancialWhatsApp({
          organizationId: auth.organizationId,
          campusId,
          eventCode: "fee_voucher",
          studentId: String(assignment.student_id),
          invoiceId,
          amount: balanceAmount,
          dueOn,
          referenceNumber: invoiceNumber,
          documentPath: `/api/fees/vouchers/${invoiceId}`,
          userId: auth.userId,
        });
      created++;
    }
    return Response.json({
      ok: true,
      created,
      skipped,
      appliedCreditTotal,
      message: `${created} voucher${created === 1 ? "" : "s"} created. ${skipped} skipped because a voucher already exists or no charge applies.${appliedCreditTotal > 0 ? ` PKR ${appliedCreditTotal.toLocaleString()} in advance credit applied.` : applyAdvanceCredit ? " No available advance credit was found for the created vouchers." : ""}`,
    });
  }
  if (action === "collect_payment") {
    const invoiceId = clean(body?.invoiceId),
      financialAccountId = clean(body?.financialAccountId),
      amount = Math.max(1, Math.round(Number(body?.amount) || 0)),
      paymentDate = clean(body?.paymentDate, 10),
      paymentMethod = clean(body?.paymentMethod, 20),
      referenceNumber = clean(body?.referenceNumber, 80) || null,
      notes = clean(body?.notes, 300) || null;
    if (
      !invoiceId ||
      !financialAccountId ||
      !iso.test(paymentDate) ||
      !["cash", "bank", "card", "online", "cheque"].includes(paymentMethod)
    )
      return Response.json(
        { error: "Enter valid payment details." },
        { status: 400 },
      );
    const invoice = await env.DB.prepare(
      "SELECT id,student_id,balance_amount FROM fee_invoices WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND status IN ('unpaid','partial')",
    )
      .bind(invoiceId, auth.organizationId, campusId)
      .first<{ id: string; student_id: string; balance_amount: number }>();
    const account = await env.DB.prepare(
      "SELECT id FROM financial_accounts WHERE id=?1 AND organization_id=?2 AND (campus_id IS NULL OR campus_id=?3) AND status='active'",
    )
      .bind(financialAccountId, auth.organizationId, campusId)
      .first();
    if (!invoice || !account)
      return Response.json(
        {
          error:
            "Select an outstanding invoice and financial account from this campus.",
        },
        { status: 400 },
      );
    if (amount > invoice.balance_amount)
      return Response.json(
        { error: "Payment cannot exceed the outstanding balance." },
        { status: 400 },
      );
    const id = crypto.randomUUID(),
      receiptNumber = `RCP-${paymentDate.replaceAll("-", "")}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      balance = invoice.balance_amount - amount,
      status = balance === 0 ? "paid" : "partial";
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO fee_payments (id,organization_id,campus_id,invoice_id,student_id,receipt_number,amount,payment_date,payment_method,reference_number,notes,received_by,financial_account_id) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)",
      ).bind(
        id,
        auth.organizationId,
        campusId,
        invoiceId,
        invoice.student_id,
        receiptNumber,
        amount,
        paymentDate,
        paymentMethod,
        referenceNumber,
        notes,
        auth.userId,
        financialAccountId,
      ),
      env.DB.prepare(
        "UPDATE fee_invoices SET paid_amount=paid_amount+?1,balance_amount=?2,status=?3,updated_at=unixepoch()*1000 WHERE id=?4 AND organization_id=?5 AND campus_id=?6",
      ).bind(amount, balance, status, invoiceId, auth.organizationId, campusId),
      env.DB.prepare(
        "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'fee.payment.collect','fee_payment',?5,'success',?6)",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        campusId,
        auth.userId,
        id,
        safeMetadata({ invoiceId, amount, receiptNumber }),
      ),
    ]);
    await queueFinancialWhatsApp({
      organizationId: auth.organizationId,
      campusId,
      eventCode: "payment_receipt",
      studentId: invoice.student_id,
      invoiceId,
      paymentId: id,
      amount,
      referenceNumber: receiptNumber,
      documentPath: `/api/fees/receipts/${id}`,
      userId: auth.userId,
    });
    return Response.json({ ok: true, id, receiptNumber });
  }
  if (action === "create_late_fee_rule") {
    const name = clean(body?.name),
      academicYearId = clean(body?.academicYearId) || null,
      calculationType = clean(body?.calculationType, 20),
      value = Math.max(0, Math.round(Number(body?.value) || 0)),
      graceDays = Math.max(
        0,
        Math.min(90, Math.round(Number(body?.graceDays) || 0)),
      ),
      maximumAmount = body?.maximumAmount
        ? Math.max(0, Math.round(Number(body.maximumAmount)))
        : null;
    if (
      !name ||
      !["fixed", "percentage"].includes(calculationType) ||
      value < 1 ||
      (calculationType === "percentage" && value > 100)
    )
      return Response.json(
        { error: "Enter a valid late-fee rule." },
        { status: 400 },
      );
    if (academicYearId) {
      const year = await env.DB.prepare(
        "SELECT id FROM academic_years WHERE id=?1 AND organization_id=?2",
      )
        .bind(academicYearId, auth.organizationId)
        .first();
      if (!year)
        return Response.json(
          { error: "Invalid academic year." },
          { status: 400 },
        );
    }
    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO late_fee_rules (id,organization_id,campus_id,academic_year_id,name,calculation_type,value,grace_days,maximum_amount,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
      ).bind(
        id,
        auth.organizationId,
        campusId,
        academicYearId,
        name,
        calculationType,
        value,
        graceDays,
        maximumAmount,
        auth.userId,
      ),
      env.DB.prepare(
        "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'fee.late_rule.create','late_fee_rule',?5,'success')",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        campusId,
        auth.userId,
        id,
      ),
    ]);
    return Response.json({ ok: true, id });
  }
  if (action === "apply_late_fees") {
    const ruleId = clean(body?.ruleId),
      appliedOn = clean(body?.appliedOn, 10);
    if (!ruleId || !iso.test(appliedOn))
      return Response.json(
        { error: "Select a rule and valid application date." },
        { status: 400 },
      );
    const rule = await env.DB.prepare(
      "SELECT * FROM late_fee_rules WHERE id=?1 AND organization_id=?2 AND (campus_id IS NULL OR campus_id=?3) AND status='active'",
    )
      .bind(ruleId, auth.organizationId, campusId)
      .first<Record<string, unknown>>();
    if (!rule)
      return Response.json(
        { error: "Late-fee rule not found for this campus." },
        { status: 404 },
      );
    const overdue = await env.DB.prepare(
      "SELECT i.id,i.balance_amount FROM fee_invoices i WHERE i.organization_id=?1 AND i.campus_id=?2 AND i.status IN ('unpaid','partial') AND date(i.due_on,'+'||?3||' days')<?4 AND (?5 IS NULL OR i.academic_year_id=?5) AND NOT EXISTS (SELECT 1 FROM fee_late_fee_applications a WHERE a.invoice_id=i.id AND a.rule_id=?6)",
    )
      .bind(
        auth.organizationId,
        campusId,
        Number(rule.grace_days),
        appliedOn,
        rule.academic_year_id || null,
        ruleId,
      )
      .all<{ id: string; balance_amount: number }>();
    let applied = 0,
      total = 0;
    for (const invoice of overdue.results) {
      let amount =
        rule.calculation_type === "percentage"
          ? Math.round((invoice.balance_amount * Number(rule.value)) / 100)
          : Number(rule.value);
      if (rule.maximum_amount)
        amount = Math.min(amount, Number(rule.maximum_amount));
      if (amount < 1) continue;
      const applicationId = crypto.randomUUID();
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO fee_late_fee_applications (id,organization_id,campus_id,invoice_id,rule_id,amount,applied_on,applied_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
        ).bind(
          applicationId,
          auth.organizationId,
          campusId,
          invoice.id,
          ruleId,
          amount,
          appliedOn,
          auth.userId,
        ),
        env.DB.prepare(
          "UPDATE fee_invoices SET late_fee=late_fee+?1,total_amount=total_amount+?1,balance_amount=balance_amount+?1,updated_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3 AND campus_id=?4",
        ).bind(amount, invoice.id, auth.organizationId, campusId),
        env.DB.prepare(
          "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'fee.late_fee.apply','fee_invoice',?5,'success',?6)",
        ).bind(
          crypto.randomUUID(),
          auth.organizationId,
          campusId,
          auth.userId,
          invoice.id,
          safeMetadata({ ruleId, amount, appliedOn }),
        ),
      ]);
      applied++;
      total += amount;
    }
    return Response.json({ ok: true, applied, total });
  }
  if (action === "create_expense_category") {
    const name = clean(body?.name),
      code = clean(body?.code, 30).toUpperCase();
    if (!name || !code)
      return Response.json(
        { error: "Enter an expense category name and code." },
        { status: 400 },
      );
    const id = crypto.randomUUID();
    try {
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO expense_categories (id,organization_id,name,code,created_by) VALUES (?1,?2,?3,?4,?5)",
        ).bind(id, auth.organizationId, name, code, auth.userId),
        env.DB.prepare(
          "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'expense.category.create','expense_category',?5,'success')",
        ).bind(
          crypto.randomUUID(),
          auth.organizationId,
          campusId,
          auth.userId,
          id,
        ),
      ]);
      return Response.json({ ok: true, id });
    } catch {
      return Response.json(
        { error: "That expense category code already exists." },
        { status: 409 },
      );
    }
  }
  if (action === "create_income_category") {
    const name = clean(body?.name),
      code = clean(body?.code, 30).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    if (!name || !code)
      return Response.json(
        { error: "Enter an income category name and code." },
        { status: 400 },
      );
    const id = crypto.randomUUID();
    try {
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO income_categories (id,organization_id,name,code,created_by) VALUES (?1,?2,?3,?4,?5)",
        ).bind(id, auth.organizationId, name, code, auth.userId),
        env.DB.prepare(
          "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'income.category.create','income_category',?5,'success')",
        ).bind(crypto.randomUUID(), auth.organizationId, campusId, auth.userId, id),
      ]);
      return Response.json({ ok: true, id });
    } catch {
      return Response.json(
        { error: "That income category code already exists." },
        { status: 409 },
      );
    }
  }
  if (action === "record_expense") {
    const categoryId = clean(body?.categoryId),
      financialAccountId = clean(body?.financialAccountId),
      expenseDate = clean(body?.expenseDate, 10),
      amount = Math.max(1, Math.round(Number(body?.amount) || 0)),
      payee = clean(body?.payee),
      description = clean(body?.description, 500),
      paymentMethod = clean(body?.paymentMethod, 20),
      referenceNumber = clean(body?.referenceNumber, 80) || null;
    if (
      !categoryId ||
      !financialAccountId ||
      !iso.test(expenseDate) ||
      !payee ||
      !description ||
      !["cash", "bank", "card", "online", "cheque"].includes(paymentMethod)
    )
      return Response.json(
        { error: "Complete all required expense details." },
        { status: 400 },
      );
    const [category, account] = await Promise.all([
      env.DB.prepare(
        "SELECT id FROM expense_categories WHERE id=?1 AND organization_id=?2 AND status='active'",
      )
        .bind(categoryId, auth.organizationId)
        .first(),
      env.DB.prepare(
        "SELECT id FROM financial_accounts WHERE id=?1 AND organization_id=?2 AND (campus_id IS NULL OR campus_id=?3) AND status='active'",
      )
        .bind(financialAccountId, auth.organizationId, campusId)
        .first(),
    ]);
    if (!category || !account)
      return Response.json(
        { error: "Invalid expense category or financial account." },
        { status: 400 },
      );
    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO expenses (id,organization_id,campus_id,category_id,expense_date,amount,payee,description,payment_method,reference_number,created_by,status,financial_account_id) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,'pending',?12)",
      ).bind(
        id,
        auth.organizationId,
        campusId,
        categoryId,
        expenseDate,
        amount,
        payee,
        description,
        paymentMethod,
        referenceNumber,
        auth.userId,
        financialAccountId,
      ),
      env.DB.prepare(
        "INSERT INTO financial_approval_requests (id,organization_id,campus_id,entity_type,entity_id,amount,requested_by) VALUES (?1,?2,?3,'expense',?4,?5,?6)",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        campusId,
        id,
        amount,
        auth.userId,
      ),
      env.DB.prepare(
        "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'expense.create','expense',?5,'success',?6)",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        campusId,
        auth.userId,
        id,
        safeMetadata({ amount, categoryId, expenseDate }),
      ),
    ]);
    return Response.json({ ok: true, id });
  }
  if (action === "record_income") {
    const financialAccountId = clean(body?.financialAccountId),
      incomeDate = clean(body?.incomeDate, 10),
      incomeType = clean(body?.incomeType, 30),
      amount = Math.max(1, Math.round(Number(body?.amount) || 0)),
      receivedFrom = clean(body?.receivedFrom),
      description = clean(body?.description, 500),
      paymentMethod = clean(body?.paymentMethod, 20),
      referenceNumber = clean(body?.referenceNumber, 80) || null;
    if (
      !financialAccountId ||
      !iso.test(incomeDate) ||
      !incomeType ||
      !receivedFrom ||
      !description ||
      !["cash", "bank", "card", "online", "cheque"].includes(paymentMethod)
    )
      return Response.json(
        { error: "Complete all required income details." },
        { status: 400 },
      );
    const [account, incomeCategory] = await Promise.all([
      env.DB.prepare(
        "SELECT id FROM financial_accounts WHERE id=?1 AND organization_id=?2 AND (campus_id IS NULL OR campus_id=?3) AND status='active'",
      ).bind(financialAccountId, auth.organizationId, campusId).first(),
      env.DB.prepare(
        "SELECT id FROM income_categories WHERE organization_id=?1 AND code=?2 AND status='active'",
      ).bind(auth.organizationId, incomeType).first(),
    ]);
    if (!account || !incomeCategory)
      return Response.json(
        { error: "Select a valid income category and active financial account." },
        { status: 400 },
      );
    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO income_entries (id,organization_id,campus_id,financial_account_id,income_date,income_type,amount,received_from,description,payment_method,reference_number,status,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,'posted',?12)",
      ).bind(
        id,
        auth.organizationId,
        campusId,
        financialAccountId,
        incomeDate,
        incomeType,
        amount,
        receivedFrom,
        description,
        paymentMethod,
        referenceNumber,
        auth.userId,
      ),
      env.DB.prepare(
        "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'income.create','income',?5,'success',?6)",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        campusId,
        auth.userId,
        id,
        safeMetadata({ amount, incomeType, incomeDate }),
      ),
    ]);
    return Response.json({ ok: true, id });
  }
  if (action === "create_financial_account") {
    const name = clean(body?.name),
      code = clean(body?.code, 30).toUpperCase(),
      accountType = clean(body?.accountType, 20),
      bankName = clean(body?.bankName) || null,
      accountNumberMasked = clean(body?.accountNumberMasked, 40) || null,
      openingBalance = Math.round(Number(body?.openingBalance) || 0),
      campusScope = body?.schoolWide === true ? null : campusId;
    if (!name || !code || !["cash", "bank"].includes(accountType))
      return Response.json(
        { error: "Enter a valid cash or bank account." },
        { status: 400 },
      );
    if (accountType === "bank" && !bankName)
      return Response.json(
        { error: "Bank name is required for bank accounts." },
        { status: 400 },
      );
    const id = crypto.randomUUID();
    try {
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO financial_accounts (id,organization_id,campus_id,name,code,account_type,bank_name,account_number_masked,opening_balance,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
        ).bind(
          id,
          auth.organizationId,
          campusScope,
          name,
          code,
          accountType,
          bankName,
          accountNumberMasked,
          openingBalance,
          auth.userId,
        ),
        env.DB.prepare(
          "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'finance.account.create','financial_account',?5,'success')",
        ).bind(
          crypto.randomUUID(),
          auth.organizationId,
          campusId,
          auth.userId,
          id,
        ),
      ]);
      return Response.json({ ok: true, id });
    } catch {
      return Response.json(
        { error: "That financial account code already exists." },
        { status: 409 },
      );
    }
  }
  if (action === "approve_expense" || action === "reject_expense") {
    const approvalId = clean(body?.approvalId),
      decisionNotes = clean(body?.decisionNotes, 300) || null,
      decision = action === "approve_expense" ? "approved" : "rejected";
    const approval = await env.DB.prepare(
      "SELECT id,entity_id,requested_by FROM financial_approval_requests WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND entity_type='expense' AND status='pending'",
    )
      .bind(approvalId, auth.organizationId, campusId)
      .first<{ id: string; entity_id: string; requested_by: string }>();
    if (!approval)
      return Response.json(
        { error: "Pending approval not found for this campus." },
        { status: 404 },
      );
    const selfDecision = approval.requested_by === auth.userId;
    if (selfDecision) {
      const alternateApprover = await env.DB.prepare(
        `SELECT count(DISTINCT om.user_id) value
         FROM organization_memberships om
         JOIN users u ON u.id=om.user_id AND u.status='active'
         JOIN membership_roles mr ON mr.membership_id=om.id
         JOIN roles r ON r.id=mr.role_id AND (r.organization_id=?1 OR r.organization_id IS NULL)
         JOIN role_permissions rp ON rp.role_id=r.id
         JOIN permissions p ON p.id=rp.permission_id AND p.code='finance.approve'
         WHERE om.organization_id=?1 AND om.status='active' AND om.user_id<>?2
           AND ((r.scope='organization' AND mr.campus_id IS NULL) OR mr.campus_id=?3)`,
      )
        .bind(auth.organizationId, auth.userId, campusId)
        .first<{ value: number }>();
      if (Number(alternateApprover?.value || 0) > 0)
        return Response.json(
          {
            error:
              "Another finance approver is available. Ask them to approve or reject this expense request.",
          },
          { status: 403 },
        );
    }
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE financial_approval_requests SET status=?1,decided_by=?2,decision_notes=?3,decided_at=unixepoch()*1000,updated_at=unixepoch()*1000 WHERE id=?4 AND organization_id=?5 AND campus_id=?6 AND status='pending'",
      ).bind(
        decision,
        auth.userId,
        decisionNotes,
        approvalId,
        auth.organizationId,
        campusId,
      ),
      env.DB.prepare(
        "UPDATE expenses SET status=?1,updated_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3 AND campus_id=?4 AND status='pending'",
      ).bind(
        decision === "approved" ? "posted" : "rejected",
        approval.entity_id,
        auth.organizationId,
        campusId,
      ),
      env.DB.prepare(
        "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,?5,'expense',?6,'success',?7)",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        campusId,
        auth.userId,
        `expense.${decision}`,
        approval.entity_id,
        safeMetadata({
          approvalId,
          decisionNotes,
          selfApprovalOverride: selfDecision,
          overrideReason: selfDecision
            ? "No other active finance approver was available for this campus."
            : null,
        }),
      ),
    ]);
    return Response.json({
      ok: true,
      message: selfDecision
        ? `Expense ${decision}. Sole-approver override recorded in the audit log.`
        : `Expense ${decision}.`,
    });
  }
  return Response.json({ error: "Unsupported action." }, { status: 400 });
}

const feeEntityPermission = (entity: string) =>
  entity === "assignment"
    ? "fees.assign"
    : entity === "late_rule"
      ? "fees.late_fees"
      : entity === "expense" ||
          entity === "expense_category" ||
          entity === "income_category" ||
          entity === "income"
        ? "expenses.manage"
        : entity === "account"
          ? "finance.accounts"
          : entity === "invoice"
            ? "fees.invoice"
            : entity === "payment"
              ? "fees.collect"
              : "fees.manage";

async function mutationContext(request: Request) {
  const same = requireSameOrigin(request);
  if (same) return { response: same } as const;
  const auth = await authorize();
  if (!auth)
    return {
      response: Response.json(
        { error: "Authentication required." },
        { status: 401 },
      ),
    } as const;
  if (!(await enforceRateLimit(auth, "fees.crud", 100, 300)))
    return {
      response: Response.json(
        { error: "Too many fee changes. Try again later." },
        { status: 429 },
      ),
    } as const;
  const body = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  const entity = clean(body?.entity, 30),
    id = clean(body?.id),
    campusId = clean(body?.campusId);
  const permission = feeEntityPermission(entity);
  if (!body || !entity || !id)
    return {
      response: Response.json(
        { error: "Select a valid finance record." },
        { status: 400 },
      ),
    } as const;
  if (!auth.permissions.has(permission))
    return {
      response: Response.json(
        { error: "You do not have permission for this action." },
        { status: 403 },
      ),
    } as const;
  if(auth.activeCampusId && campusId!==auth.activeCampusId)return {response:Response.json({error:"Select the target campus before changing its financial records."},{status:403})} as const;
  const denied = await requireCampusAccess(auth, campusId, permission);
  if (denied) return { response: denied } as const;
  return { auth, body, entity, id, campusId } as const;
}

export async function PATCH(request: Request) {
  const context = await mutationContext(request);
  if ("response" in context) return context.response;
  const { auth, body, entity, id, campusId } = context;
  const status = clean(body.status, 20);
  try {
    if (entity === "category") {
      const name = clean(body.name),
        code = clean(body.code, 30).toUpperCase(),
        frequency = clean(body.frequency, 20),
        refundable = body.refundable === true;
      if (
        !name ||
        !/^[A-Z][A-Z0-9-]{1,29}$/.test(code) ||
        !["once", "monthly", "quarterly", "annual"].includes(frequency) ||
        !["active", "inactive"].includes(status)
      )
        return Response.json(
          {
            error:
              "Category code must start with a letter and use only letters, numbers or hyphens, for example TUITION-2027.",
          },
          { status: 400 },
        );
      const result = await env.DB.prepare(
        "UPDATE fee_categories SET name=?1,code=?2,frequency=?3,refundable=?4,status=?5,updated_at=unixepoch()*1000 WHERE id=?6 AND organization_id=?7",
      )
        .bind(
          name,
          code,
          frequency,
          refundable ? 1 : 0,
          status,
          id,
          auth.organizationId,
        )
        .run();
      if (!result.meta.changes)
        return Response.json(
          { error: "Fee category not found." },
          { status: 404 },
        );
    } else if (entity === "structure") {
      const name = clean(body.name),
        code = clean(body.code, 30).toUpperCase(),
        academicYearId = clean(body.academicYearId),
        classId = clean(body.classId) || null,
        effectiveFrom = clean(body.effectiveFrom, 10),
        dueDay = Math.max(
          1,
          Math.min(28, Math.round(Number(body.dueDay) || 10)),
        );
      if (
        !name ||
        !code ||
        !academicYearId ||
        !iso.test(effectiveFrom) ||
        !["active", "inactive"].includes(status)
      )
        return Response.json(
          { error: "Complete the fee structure details." },
          { status: 400 },
        );
      const [year, klass] = await Promise.all([
        env.DB.prepare(
          "SELECT id FROM academic_years WHERE id=?1 AND organization_id=?2",
        )
          .bind(academicYearId, auth.organizationId)
          .first(),
        classId
          ? env.DB.prepare(
              "SELECT id FROM classes WHERE id=?1 AND organization_id=?2 AND (campus_id IS NULL OR campus_id=?3)",
            )
              .bind(classId, auth.organizationId, campusId)
              .first()
          : Promise.resolve({ id: null }),
      ]);
      if (!year || (classId && !klass))
        return Response.json(
          { error: "Invalid academic year or class." },
          { status: 400 },
        );
      const result = await env.DB.prepare(
        "UPDATE fee_structures SET name=?1,code=?2,academic_year_id=?3,class_id=?4,effective_from=?5,due_day=?6,status=?7,updated_at=unixepoch()*1000 WHERE id=?8 AND organization_id=?9 AND (campus_id IS NULL OR campus_id=?10)",
      )
        .bind(
          name,
          code,
          academicYearId,
          classId,
          effectiveFrom,
          dueDay,
          status,
          id,
          auth.organizationId,
          campusId,
        )
        .run();
      if (!result.meta.changes)
        return Response.json(
          { error: "Fee structure not found." },
          { status: 404 },
        );
    } else if (entity === "item") {
      const amount = Math.max(0, Math.round(Number(body.amount) || 0)),
        mandatory = body.mandatory === true;
      const result = await env.DB.prepare(
        "UPDATE fee_structure_items SET amount=?1,mandatory=?2,updated_at=unixepoch()*1000 WHERE id=?3 AND organization_id=?4 AND fee_structure_id IN (SELECT id FROM fee_structures WHERE organization_id=?4 AND (campus_id IS NULL OR campus_id=?5))",
      )
        .bind(amount, mandatory ? 1 : 0, id, auth.organizationId, campusId)
        .run();
      if (!result.meta.changes)
        return Response.json({ error: "Fee item not found." }, { status: 404 });
    } else if (entity === "assignment") {
      const structureId = clean(body.structureId),
        discountType = clean(body.discountType, 20),
        discountValue = Math.max(
          0,
          Math.round(Number(body.discountValue) || 0),
        ),
        discountReason = clean(body.discountReason, 300) || null,
        startsOn = clean(body.startsOn, 10),
        endsOn = clean(body.endsOn, 10) || null;
      if (
        !structureId ||
        !["none", "fixed", "percentage"].includes(discountType) ||
        (discountType === "percentage" && discountValue > 100) ||
        !iso.test(startsOn) ||
        (endsOn && !iso.test(endsOn)) ||
        !["active", "inactive"].includes(status)
      )
        return Response.json(
          { error: "Enter valid fee assignment details." },
          { status: 400 },
        );
      const row = await env.DB.prepare(
        "SELECT a.student_id,a.academic_year_id,e.class_id FROM student_fee_assignments a JOIN enrollments e ON e.student_id=a.student_id AND e.academic_year_id=a.academic_year_id AND e.status='active' WHERE a.id=?1 AND a.organization_id=?2 AND a.campus_id=?3",
      )
        .bind(id, auth.organizationId, campusId)
        .first<{
          student_id: string;
          academic_year_id: string;
          class_id: string;
        }>();
      const structure = await env.DB.prepare(
        "SELECT academic_year_id,class_id FROM fee_structures WHERE id=?1 AND organization_id=?2 AND (campus_id IS NULL OR campus_id=?3) AND status='active'",
      )
        .bind(structureId, auth.organizationId, campusId)
        .first<{ academic_year_id: string; class_id: string | null }>();
      if (
        !row ||
        !structure ||
        row.academic_year_id !== structure.academic_year_id ||
        (structure.class_id && row.class_id !== structure.class_id)
      )
        return Response.json(
          {
            error:
              "The selected structure does not match this student’s active enrollment.",
          },
          { status: 400 },
        );
      await env.DB.prepare(
        "UPDATE student_fee_assignments SET fee_structure_id=?1,discount_type=?2,discount_value=?3,discount_reason=?4,starts_on=?5,ends_on=?6,status=?7,updated_at=unixepoch()*1000 WHERE id=?8 AND organization_id=?9 AND campus_id=?10",
      )
        .bind(
          structureId,
          discountType,
          discountValue,
          discountReason,
          startsOn,
          endsOn,
          status,
          id,
          auth.organizationId,
          campusId,
        )
        .run();
    } else if (entity === "late_rule") {
      const name = clean(body.name),
        academicYearId = clean(body.academicYearId) || null,
        calculationType = clean(body.calculationType, 20),
        value = Math.max(0, Math.round(Number(body.value) || 0)),
        graceDays = Math.max(
          0,
          Math.min(90, Math.round(Number(body.graceDays) || 0)),
        ),
        maximumAmount =
          body.maximumAmount === "" || body.maximumAmount == null
            ? null
            : Math.max(0, Math.round(Number(body.maximumAmount) || 0));
      if (
        !name ||
        !["fixed", "percentage"].includes(calculationType) ||
        value < 1 ||
        (calculationType === "percentage" && value > 100) ||
        !["active", "inactive"].includes(status)
      )
        return Response.json(
          { error: "Enter a valid late-fee rule." },
          { status: 400 },
        );
      if (
        academicYearId &&
        !(await env.DB.prepare(
          "SELECT id FROM academic_years WHERE id=?1 AND organization_id=?2",
        )
          .bind(academicYearId, auth.organizationId)
          .first())
      )
        return Response.json(
          { error: "Invalid academic year." },
          { status: 400 },
        );
      const result = await env.DB.prepare(
        "UPDATE late_fee_rules SET name=?1,academic_year_id=?2,calculation_type=?3,value=?4,grace_days=?5,maximum_amount=?6,status=?7,updated_at=unixepoch()*1000 WHERE id=?8 AND organization_id=?9 AND (campus_id IS NULL OR campus_id=?10)",
      )
        .bind(
          name,
          academicYearId,
          calculationType,
          value,
          graceDays,
          maximumAmount,
          status,
          id,
          auth.organizationId,
          campusId,
        )
        .run();
      if (!result.meta.changes)
        return Response.json(
          { error: "Late-fee rule not found." },
          { status: 404 },
        );
    } else if (entity === "expense_category") {
      const name = clean(body.name),
        code = clean(body.code, 30).toUpperCase();
      if (!name || !code || !["active", "inactive"].includes(status))
        return Response.json(
          { error: "Enter a valid expense category." },
          { status: 400 },
        );
      const result = await env.DB.prepare(
        "UPDATE expense_categories SET name=?1,code=?2,status=?3,updated_at=unixepoch()*1000 WHERE id=?4 AND organization_id=?5",
      )
        .bind(name, code, status, id, auth.organizationId)
        .run();
      if (!result.meta.changes)
        return Response.json(
          { error: "Expense category not found." },
          { status: 404 },
        );
    } else if (entity === "income_category") {
      const name = clean(body.name),
        code = clean(body.code, 30).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
      if (!name || !code || !["active", "inactive"].includes(status))
        return Response.json(
          { error: "Enter a valid income category." },
          { status: 400 },
        );
      const result = await env.DB.prepare(
        "UPDATE income_categories SET name=?1,code=?2,status=?3,updated_at=unixepoch()*1000 WHERE id=?4 AND organization_id=?5",
      ).bind(name, code, status, id, auth.organizationId).run();
      if (!result.meta.changes)
        return Response.json(
          { error: "Income category not found." },
          { status: 404 },
        );
    } else if (entity === "expense") {
      const categoryId = clean(body.categoryId),
        financialAccountId = clean(body.financialAccountId),
        expenseDate = clean(body.expenseDate, 10),
        amount = Math.max(1, Math.round(Number(body.amount) || 0)),
        payee = clean(body.payee),
        description = clean(body.description, 500),
        paymentMethod = clean(body.paymentMethod, 20),
        referenceNumber = clean(body.referenceNumber, 80) || null;
      if (
        !categoryId ||
        !financialAccountId ||
        !iso.test(expenseDate) ||
        !payee ||
        !description ||
        !["cash", "bank", "card", "online", "cheque"].includes(paymentMethod)
      )
        return Response.json(
          { error: "Complete all required expense details." },
          { status: 400 },
        );
      const current = await env.DB.prepare(
        "SELECT status,expense_date FROM expenses WHERE id=?1 AND organization_id=?2 AND campus_id=?3",
      )
        .bind(id, auth.organizationId, campusId)
        .first<{ status: string; expense_date: string }>();
      if (!current)
        return Response.json({ error: "Expense not found." }, { status: 404 });
      if (current.status === "void")
        return Response.json(
          { error: "Voided expenses cannot be edited." },
          { status: 409 },
        );
      const currentPeriodLocked = await financialPeriodLockResponse(
        auth.organizationId,
        campusId,
        current.expense_date,
      );
      if (currentPeriodLocked) return currentPeriodLocked;
      if (expenseDate !== current.expense_date) {
        const targetPeriodLocked = await financialPeriodLockResponse(
          auth.organizationId,
          campusId,
          expenseDate,
        );
        if (targetPeriodLocked) return targetPeriodLocked;
      }
      const [category, account] = await Promise.all([
        env.DB.prepare(
          "SELECT id FROM expense_categories WHERE id=?1 AND organization_id=?2 AND status='active'",
        )
          .bind(categoryId, auth.organizationId)
          .first(),
        env.DB.prepare(
          "SELECT id FROM financial_accounts WHERE id=?1 AND organization_id=?2 AND (campus_id IS NULL OR campus_id=?3) AND status='active'",
        )
          .bind(financialAccountId, auth.organizationId, campusId)
          .first(),
      ]);
      if (!category || !account)
        return Response.json(
          { error: "Invalid expense category or financial account." },
          { status: 400 },
        );
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE expenses SET category_id=?1,financial_account_id=?2,expense_date=?3,amount=?4,payee=?5,description=?6,payment_method=?7,reference_number=?8,updated_at=unixepoch()*1000 WHERE id=?9 AND organization_id=?10 AND campus_id=?11 AND status!='void'",
        ).bind(
          categoryId,
          financialAccountId,
          expenseDate,
          amount,
          payee,
          description,
          paymentMethod,
          referenceNumber,
          id,
          auth.organizationId,
          campusId,
        ),
        env.DB.prepare(
          "UPDATE financial_approval_requests SET amount=?1,updated_at=unixepoch()*1000 WHERE organization_id=?2 AND campus_id=?3 AND entity_type='expense' AND entity_id=?4 AND status='pending'",
        ).bind(amount, auth.organizationId, campusId, id),
      ]);
    } else if (entity === "income") {
      const financialAccountId = clean(body.financialAccountId),
        incomeDate = clean(body.incomeDate, 10),
        incomeType = clean(body.incomeType, 30),
        amount = Math.max(1, Math.round(Number(body.amount) || 0)),
        receivedFrom = clean(body.receivedFrom),
        description = clean(body.description, 500),
        paymentMethod = clean(body.paymentMethod, 20),
        referenceNumber = clean(body.referenceNumber, 80) || null;
      if (
        !financialAccountId ||
        !iso.test(incomeDate) ||
        !incomeType ||
        !receivedFrom ||
        !description ||
        !["cash", "bank", "card", "online", "cheque"].includes(paymentMethod)
      )
        return Response.json(
          { error: "Complete all required income details." },
          { status: 400 },
        );
      const locked = await financialPeriodLockResponse(
        auth.organizationId,
        campusId,
        incomeDate,
      );
      if (locked) return locked;
      const [account, incomeCategory] = await Promise.all([
        env.DB.prepare(
          "SELECT id FROM financial_accounts WHERE id=?1 AND organization_id=?2 AND (campus_id IS NULL OR campus_id=?3) AND status='active'",
        ).bind(financialAccountId, auth.organizationId, campusId).first(),
        env.DB.prepare(
          "SELECT id FROM income_categories WHERE organization_id=?1 AND code=?2 AND (status='active' OR code=(SELECT income_type FROM income_entries WHERE id=?3 AND organization_id=?1))",
        ).bind(auth.organizationId, incomeType, id).first(),
      ]);
      if (!account || !incomeCategory)
        return Response.json(
          { error: "Select a valid income category and active financial account." },
          { status: 400 },
        );
      const result = await env.DB.prepare(
        "UPDATE income_entries SET financial_account_id=?1,income_date=?2,income_type=?3,amount=?4,received_from=?5,description=?6,payment_method=?7,reference_number=?8,updated_at=unixepoch()*1000 WHERE id=?9 AND organization_id=?10 AND campus_id=?11 AND status='posted'",
      )
        .bind(
          financialAccountId,
          incomeDate,
          incomeType,
          amount,
          receivedFrom,
          description,
          paymentMethod,
          referenceNumber,
          id,
          auth.organizationId,
          campusId,
        )
        .run();
      if (!result.meta.changes)
        return Response.json(
          { error: "Active income entry not found." },
          { status: 404 },
        );
    } else if (entity === "account") {
      const name = clean(body.name),
        code = clean(body.code, 30).toUpperCase(),
        accountType = clean(body.accountType, 20),
        bankName = clean(body.bankName) || null,
        accountNumberMasked = clean(body.accountNumberMasked, 40) || null;
      if (
        !name ||
        !code ||
        !["cash", "bank"].includes(accountType) ||
        (accountType === "bank" && !bankName) ||
        !["active", "inactive"].includes(status)
      )
        return Response.json(
          { error: "Enter valid cash or bank account details." },
          { status: 400 },
        );
      const result = await env.DB.prepare(
        "UPDATE financial_accounts SET name=?1,code=?2,account_type=?3,bank_name=?4,account_number_masked=?5,status=?6,updated_at=unixepoch()*1000 WHERE id=?7 AND organization_id=?8 AND (campus_id IS NULL OR campus_id=?9)",
      )
        .bind(
          name,
          code,
          accountType,
          bankName,
          accountNumberMasked,
          status,
          id,
          auth.organizationId,
          campusId,
        )
        .run();
      if (!result.meta.changes)
        return Response.json(
          { error: "Financial account not found." },
          { status: 404 },
        );
    } else if (entity === "invoice") {
      const dueOn = clean(body.dueOn, 10),
        notes = clean(body.notes, 300) || null;
      if (!iso.test(dueOn))
        return Response.json(
          { error: "Enter a valid due date." },
          { status: 400 },
        );
      const result = await env.DB.prepare(
        "UPDATE fee_invoices SET due_on=?1,notes=?2,updated_at=unixepoch()*1000 WHERE id=?3 AND organization_id=?4 AND campus_id=?5 AND status IN ('unpaid','partial')",
      )
        .bind(dueOn, notes, id, auth.organizationId, campusId)
        .run();
      if (!result.meta.changes)
        return Response.json(
          { error: "Only unpaid or partially paid invoices can be edited." },
          { status: 409 },
        );
    } else
      return Response.json(
        { error: "Unsupported finance record." },
        { status: 400 },
      );
  } catch {
    return Response.json(
      {
        error:
          "A record with that code already exists, or the update conflicts with financial history.",
      },
      { status: 409 },
    );
  }
  await env.DB.prepare(
    "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,?5,?6,?7,'success',?8)",
  )
    .bind(
      crypto.randomUUID(),
      auth.organizationId,
      campusId,
      auth.userId,
      `finance.${entity}.update`,
      entity,
      id,
      safeMetadata({ status }),
    )
    .run();
  return Response.json({ ok: true });
}

export async function DELETE(request: Request) {
  const context = await mutationContext(request);
  if ("response" in context) return context.response;
  const { auth, entity, id, campusId } = context;
  const today = new Date().toISOString().slice(0, 10);
  let outcome = "deleted";
  if (entity === "category") {
    const references = await env.DB.prepare(
      "SELECT (SELECT count(*) FROM fee_structure_items WHERE organization_id=?1 AND fee_category_id=?2)+(SELECT count(*) FROM fee_invoice_items WHERE organization_id=?1 AND fee_category_id=?2) value",
    )
      .bind(auth.organizationId, id)
      .first<{ value: number }>();
    if (Number(references?.value || 0)) {
      await env.DB.prepare(
        "UPDATE fee_categories SET status='inactive',updated_at=unixepoch()*1000 WHERE id=?1 AND organization_id=?2",
      )
        .bind(id, auth.organizationId)
        .run();
      outcome = "archived";
    } else
      await env.DB.prepare(
        "DELETE FROM fee_categories WHERE id=?1 AND organization_id=?2",
      )
        .bind(id, auth.organizationId)
        .run();
  } else if (entity === "structure") {
    const references = await env.DB.prepare(
      "SELECT count(*) value FROM student_fee_assignments WHERE organization_id=?1 AND fee_structure_id=?2",
    )
      .bind(auth.organizationId, id)
      .first<{ value: number }>();
    if (Number(references?.value || 0)) {
      await env.DB.prepare(
        "UPDATE fee_structures SET status='inactive',updated_at=unixepoch()*1000 WHERE id=?1 AND organization_id=?2 AND (campus_id IS NULL OR campus_id=?3)",
      )
        .bind(id, auth.organizationId, campusId)
        .run();
      outcome = "archived";
    } else
      await env.DB.prepare(
        "DELETE FROM fee_structures WHERE id=?1 AND organization_id=?2 AND (campus_id IS NULL OR campus_id=?3)",
      )
        .bind(id, auth.organizationId, campusId)
        .run();
  } else if (entity === "item") {
    await env.DB.prepare(
      "DELETE FROM fee_structure_items WHERE id=?1 AND organization_id=?2 AND fee_structure_id IN (SELECT id FROM fee_structures WHERE organization_id=?2 AND (campus_id IS NULL OR campus_id=?3))",
    )
      .bind(id, auth.organizationId, campusId)
      .run();
  } else if (entity === "assignment") {
    const references = await env.DB.prepare(
      "SELECT count(*) value FROM fee_invoices WHERE organization_id=?1 AND fee_assignment_id=?2",
    )
      .bind(auth.organizationId, id)
      .first<{ value: number }>();
    if (Number(references?.value || 0)) {
      await env.DB.prepare(
        "UPDATE student_fee_assignments SET status='inactive',ends_on=coalesce(ends_on,?1),updated_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3 AND campus_id=?4",
      )
        .bind(today, id, auth.organizationId, campusId)
        .run();
      outcome = "archived";
    } else
      await env.DB.prepare(
        "DELETE FROM student_fee_assignments WHERE id=?1 AND organization_id=?2 AND campus_id=?3",
      )
        .bind(id, auth.organizationId, campusId)
        .run();
  } else if (entity === "late_rule") {
    const references = await env.DB.prepare(
      "SELECT count(*) value FROM fee_late_fee_applications WHERE organization_id=?1 AND rule_id=?2",
    )
      .bind(auth.organizationId, id)
      .first<{ value: number }>();
    if (Number(references?.value || 0)) {
      await env.DB.prepare(
        "UPDATE late_fee_rules SET status='inactive',updated_at=unixepoch()*1000 WHERE id=?1 AND organization_id=?2 AND (campus_id IS NULL OR campus_id=?3)",
      )
        .bind(id, auth.organizationId, campusId)
        .run();
      outcome = "archived";
    } else
      await env.DB.prepare(
        "DELETE FROM late_fee_rules WHERE id=?1 AND organization_id=?2 AND (campus_id IS NULL OR campus_id=?3)",
      )
        .bind(id, auth.organizationId, campusId)
        .run();
  } else if (entity === "expense_category") {
    const references = await env.DB.prepare(
      "SELECT count(*) value FROM expenses WHERE organization_id=?1 AND category_id=?2",
    )
      .bind(auth.organizationId, id)
      .first<{ value: number }>();
    if (Number(references?.value || 0)) {
      await env.DB.prepare(
        "UPDATE expense_categories SET status='inactive',updated_at=unixepoch()*1000 WHERE id=?1 AND organization_id=?2",
      )
        .bind(id, auth.organizationId)
        .run();
      outcome = "archived";
    } else
      await env.DB.prepare(
        "DELETE FROM expense_categories WHERE id=?1 AND organization_id=?2",
      )
        .bind(id, auth.organizationId)
        .run();
  } else if (entity === "income_category") {
    const category = await env.DB.prepare(
      "SELECT code FROM income_categories WHERE id=?1 AND organization_id=?2",
    ).bind(id, auth.organizationId).first<{ code: string }>();
    if (!category)
      return Response.json({ error: "Income category not found." }, { status: 404 });
    const references = await env.DB.prepare(
      "SELECT count(*) value FROM income_entries WHERE organization_id=?1 AND income_type=?2",
    ).bind(auth.organizationId, category.code).first<{ value: number }>();
    if (Number(references?.value || 0)) {
      await env.DB.prepare(
        "UPDATE income_categories SET status='inactive',updated_at=unixepoch()*1000 WHERE id=?1 AND organization_id=?2",
      ).bind(id, auth.organizationId).run();
      outcome = "archived";
    } else
      await env.DB.prepare(
        "DELETE FROM income_categories WHERE id=?1 AND organization_id=?2",
      ).bind(id, auth.organizationId).run();
  } else if (entity === "expense") {
    const row = await env.DB.prepare(
      "SELECT status,expense_date FROM expenses WHERE id=?1 AND organization_id=?2 AND campus_id=?3",
    )
      .bind(id, auth.organizationId, campusId)
      .first<{ status: string; expense_date: string }>();
    if (!row)
      return Response.json({ error: "Expense not found." }, { status: 404 });
    if (row.status === "void")
      return Response.json(
        { error: "Expense is already voided." },
        { status: 409 },
      );
    const locked = await financialPeriodLockResponse(
      auth.organizationId,
      campusId,
      row.expense_date,
    );
    if (locked) return locked;
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE expenses SET status='void',updated_at=unixepoch()*1000 WHERE id=?1 AND organization_id=?2 AND campus_id=?3",
      ).bind(id, auth.organizationId, campusId),
      env.DB.prepare(
        "UPDATE financial_approval_requests SET status='cancelled',decided_by=?1,decided_at=unixepoch()*1000,decision_notes='Voided by an authorized user',updated_at=unixepoch()*1000 WHERE organization_id=?2 AND campus_id=?3 AND entity_type='expense' AND entity_id=?4 AND status='pending'",
      ).bind(auth.userId, auth.organizationId, campusId, id),
    ]);
    outcome = "voided";
  } else if (entity === "income") {
    const row = await env.DB.prepare(
      "SELECT status,income_date FROM income_entries WHERE id=?1 AND organization_id=?2 AND campus_id=?3",
    )
      .bind(id, auth.organizationId, campusId)
      .first<{ status: string; income_date: string }>();
    if (!row)
      return Response.json(
        { error: "Income entry not found." },
        { status: 404 },
      );
    const locked = await financialPeriodLockResponse(
      auth.organizationId,
      campusId,
      row.income_date,
    );
    if (locked) return locked;
    await env.DB.prepare(
      "UPDATE income_entries SET status='void',updated_at=unixepoch()*1000 WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND status!='void'",
    )
      .bind(id, auth.organizationId, campusId)
      .run();
    outcome = "voided";
  } else if (entity === "account") {
    const references = await env.DB.prepare(
      "SELECT (SELECT count(*) FROM fee_payments WHERE organization_id=?1 AND financial_account_id=?2)+(SELECT count(*) FROM expenses WHERE organization_id=?1 AND financial_account_id=?2)+(SELECT count(*) FROM income_entries WHERE organization_id=?1 AND financial_account_id=?2) value",
    )
      .bind(auth.organizationId, id)
      .first<{ value: number }>();
    if (Number(references?.value || 0)) {
      await env.DB.prepare(
        "UPDATE financial_accounts SET status='inactive',updated_at=unixepoch()*1000 WHERE id=?1 AND organization_id=?2 AND (campus_id IS NULL OR campus_id=?3)",
      )
        .bind(id, auth.organizationId, campusId)
        .run();
      outcome = "archived";
    } else
      await env.DB.prepare(
        "DELETE FROM financial_accounts WHERE id=?1 AND organization_id=?2 AND (campus_id IS NULL OR campus_id=?3)",
      )
        .bind(id, auth.organizationId, campusId)
        .run();
  } else if (entity === "invoice") {
    const row = await env.DB.prepare(
      "SELECT paid_amount FROM fee_invoices WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND status!='void'",
    )
      .bind(id, auth.organizationId, campusId)
      .first<{ paid_amount: number }>();
    if (!row)
      return Response.json({ error: "Invoice not found." }, { status: 404 });
    if (Number(row.paid_amount) > 0)
      return Response.json(
        {
          error: "A paid invoice cannot be voided. Reverse its payments first.",
        },
        { status: 409 },
      );
    await env.DB.prepare(
      "UPDATE fee_invoices SET status='void',balance_amount=0,updated_at=unixepoch()*1000 WHERE id=?1 AND organization_id=?2 AND campus_id=?3",
    )
      .bind(id, auth.organizationId, campusId)
      .run();
    outcome = "voided";
  } else if (entity === "payment") {
    const payment = await env.DB.prepare(
      "SELECT invoice_id,amount FROM fee_payments WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND status='posted'",
    )
      .bind(id, auth.organizationId, campusId)
      .first<{ invoice_id: string; amount: number }>();
    if (!payment)
      return Response.json(
        { error: "Posted payment not found." },
        { status: 404 },
      );
    const invoice = await env.DB.prepare(
      "SELECT paid_amount,balance_amount FROM fee_invoices WHERE id=?1 AND organization_id=?2 AND campus_id=?3",
    )
      .bind(payment.invoice_id, auth.organizationId, campusId)
      .first<{ paid_amount: number; balance_amount: number }>();
    if (!invoice)
      return Response.json(
        { error: "Related invoice not found." },
        { status: 404 },
      );
    const paid = Math.max(
        0,
        Number(invoice.paid_amount) - Number(payment.amount),
      ),
      balance = Number(invoice.balance_amount) + Number(payment.amount),
      invoiceStatus = paid > 0 ? "partial" : "unpaid";
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE fee_payments SET status='reversed' WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND status='posted'",
      ).bind(id, auth.organizationId, campusId),
      env.DB.prepare(
        "UPDATE fee_invoices SET paid_amount=?1,balance_amount=?2,status=?3,updated_at=unixepoch()*1000 WHERE id=?4 AND organization_id=?5 AND campus_id=?6",
      ).bind(
        paid,
        balance,
        invoiceStatus,
        payment.invoice_id,
        auth.organizationId,
        campusId,
      ),
    ]);
    outcome = "reversed";
  } else
    return Response.json(
      { error: "Unsupported finance record." },
      { status: 400 },
    );
  await env.DB.prepare(
    "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,?5,?6,?7,'success',?8)",
  )
    .bind(
      crypto.randomUUID(),
      auth.organizationId,
      campusId,
      auth.userId,
      `finance.${entity}.${outcome}`,
      entity,
      id,
      safeMetadata({ outcome }),
    )
    .run();
  return Response.json({ ok: true, outcome });
}
