import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../../lib/authorization";
import {
  enforceRateLimit,
  requireSameOrigin,
  safeMetadata,
} from "../../../../lib/security";
import { financialPeriodLockResponse } from "../../../../lib/financial-periods";

export const dynamic = "force-dynamic";
const clean = (value: unknown, length = 160) =>
  typeof value === "string" ? value.trim().slice(0, length) : "";
const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const methods = ["cash", "bank", "card", "online", "cheque"];

export async function GET(request:Request) {
  const auth = await authorize("fees.collect");
  if (!auth)
    return Response.json(
      { error: "You do not have permission to collect fees." },
      { status: 403 },
    );
  const campusId = auth.activeCampusId ?? null;
  if (!campusId && !auth.organizationWide)
    return Response.json(
      { error: "Select an active campus." },
      { status: 400 },
    );
  const denied = campusId && await requireCampusAccess(auth, campusId, "fees.collect");
  if (denied) return denied;
  const scopeParam=new URL(request.url).searchParams.get('invoiceIds');
  let scope:string[]|null=null;
  if(scopeParam!==null){try{scope=JSON.parse(scopeParam);if(!Array.isArray(scope)||!scope.length||scope.length>200||scope.some(id=>typeof id!=='string'||id.length>100))throw new Error();}catch{return Response.json({error:'Select 1–200 valid invoices.'},{status:400});}}
  const includeSettled=scope!==null&&new URL(request.url).searchParams.get('includeSettled')==='1';
  const [invoices, accounts, batches] = await Promise.all([
    env.DB.prepare(
      `SELECT i.id,i.student_id,i.invoice_number,i.billing_month,i.due_on,i.subtotal,i.discount_amount,i.late_fee,i.total_amount,i.paid_amount,i.balance_amount,
      trim(s.first_name||' '||coalesce(s.last_name,'')) student_name,s.admission_number,
      (SELECT f.id FROM student_guardians sg JOIN guardians g ON g.id=sg.guardian_id LEFT JOIN families f ON f.id=g.family_id AND f.organization_id=g.organization_id WHERE sg.student_id=s.id AND g.organization_id=s.organization_id ORDER BY sg.is_primary DESC LIMIT 1) family_id,
      (SELECT f.family_name FROM student_guardians sg JOIN guardians g ON g.id=sg.guardian_id LEFT JOIN families f ON f.id=g.family_id AND f.organization_id=g.organization_id WHERE sg.student_id=s.id AND g.organization_id=s.organization_id ORDER BY sg.is_primary DESC LIMIT 1) family_name
      FROM fee_invoices i JOIN students s ON s.id=i.student_id
      WHERE i.organization_id=?1 AND (?2 IS NULL OR i.campus_id=?2) AND (i.status IN ('unpaid','partial') AND i.balance_amount>0 OR ?4=1 AND i.status IN ('unpaid','partial','paid')) AND (?3 IS NULL OR i.id IN(SELECT value FROM json_each(?3)))
      ORDER BY coalesce(family_name,student_name),i.due_on,i.created_at`,
    )
      .bind(auth.organizationId, campusId,scope?JSON.stringify(scope):null,includeSettled?1:0)
      .all<Record<string, unknown>>(),
    env.DB.prepare(
      "SELECT id,name,account_type FROM financial_accounts WHERE organization_id=?1 AND (?2 IS NULL OR campus_id=?2 OR (campus_id IS NULL AND EXISTS(SELECT 1 FROM campuses main WHERE main.organization_id=?1 AND main.id=?2 AND main.is_main=1))) AND status='active' ORDER BY name",
    )
      .bind(auth.organizationId, campusId)
      .all(),
    env.DB.prepare(
      `SELECT b.*,f.family_name,u.display_name received_by_name,
      (SELECT count(*) FROM fee_payment_batch_items x WHERE x.batch_id=b.id) allocation_count
      FROM fee_payment_batches b LEFT JOIN families f ON f.id=b.family_id LEFT JOIN users u ON u.id=b.received_by
      WHERE b.organization_id=?1 AND (?2 IS NULL OR b.campus_id=?2) ORDER BY b.payment_date DESC,b.created_at DESC LIMIT 100`,
    )
      .bind(auth.organizationId, campusId)
      .all(),
  ]);
  return Response.json(
    {
      campusId,
      invoices: invoices.results,
      items: scope?(await env.DB.prepare("SELECT invoice_id,description,amount FROM fee_invoice_items WHERE organization_id=?1 AND invoice_id IN(SELECT value FROM json_each(?2)) ORDER BY created_at,id").bind(auth.organizationId,JSON.stringify(invoices.results.map(i=>i.id))).all()).results:[],
      financialAccounts: accounts.results,
      batches: batches.results,
      canViewFinancial: auth.permissions.has("fees.financial"),
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}

export async function POST(request: Request) {
  const same = requireSameOrigin(request);
  if (same) return same;
  const auth = await authorize("fees.collect");
  if (!auth)
    return Response.json(
      { error: "You do not have permission to collect fees." },
      { status: 403 },
    );
  if (!(await enforceRateLimit(auth, "fees.multi-collect", 60, 300)))
    return Response.json(
      { error: "Too many collection attempts. Try again later." },
      { status: 429 },
    );
  const body = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  const campusId = clean(body?.campusId),
    paymentDate = clean(body?.paymentDate, 10),
    paymentMethod = clean(body?.paymentMethod, 20),
    accountId = clean(body?.financialAccountId),
    reference = clean(body?.referenceNumber, 80) || null,
    notes = clean(body?.notes, 500) || null,
    familyId = clean(body?.familyId) || null;
  const allocations = Array.isArray(body?.allocations)
    ? body.allocations
        .slice(0, 50)
        .map((item) => ({
          invoiceId: clean((item as Record<string, unknown>)?.invoiceId),
          amount: Math.round(
            Number((item as Record<string, unknown>)?.amount) || 0,
          ),
        }))
        .filter((item) => item.invoiceId && item.amount > 0)
    : [];
  const received = Math.round(Number(body?.receivedAmount) || 0);
  if (
    !campusId ||
    !isoDate.test(paymentDate) ||
    !methods.includes(paymentMethod) ||
    !accountId ||
    received < 1 ||
    !allocations.length
  )
    return Response.json(
      {
        error: "Complete the payment details and allocate the received amount.",
      },
      { status: 400 },
    );
  if (
    new Set(allocations.map((item) => item.invoiceId)).size !==
    allocations.length
  )
    return Response.json(
      { error: "Each voucher can only be allocated once." },
      { status: 400 },
    );
  if (allocations.reduce((sum, item) => sum + item.amount, 0) !== received)
    return Response.json(
      { error: "The allocated total must exactly equal the amount received." },
      { status: 400 },
    );
  if (auth.activeCampusId && campusId !== auth.activeCampusId) return Response.json({error:"Choose the selected campus."},{status:403});
  const denied = await requireCampusAccess(auth, campusId, "fees.collect");
  if (denied) return denied;
  const locked = await financialPeriodLockResponse(
    auth.organizationId,
    campusId,
    paymentDate,
  );
  if (locked) return locked;
  const account = await env.DB.prepare(
    "SELECT id FROM financial_accounts WHERE id=?1 AND organization_id=?2 AND (campus_id IS NULL OR campus_id=?3) AND status='active'",
  )
    .bind(accountId, auth.organizationId, campusId)
    .first();
  if (!account)
    return Response.json(
      { error: "Select a valid financial account for this campus." },
      { status: 400 },
    );
  const invoiceRows = await Promise.all(
    allocations.map((item) =>
      env.DB.prepare(
        `SELECT i.id,i.student_id,i.balance_amount,
    (SELECT f.id FROM student_guardians sg JOIN guardians g ON g.id=sg.guardian_id LEFT JOIN families f ON f.id=g.family_id AND f.organization_id=g.organization_id WHERE sg.student_id=i.student_id AND g.organization_id=i.organization_id ORDER BY sg.is_primary DESC LIMIT 1) family_id
    FROM fee_invoices i WHERE i.id=?1 AND i.organization_id=?2 AND i.campus_id=?3 AND i.status IN ('unpaid','partial') AND i.balance_amount>0`,
      )
        .bind(item.invoiceId, auth.organizationId, campusId)
        .first<{
          id: string;
          student_id: string;
          balance_amount: number;
          family_id: string | null;
        }>(),
    ),
  );
  if (
    invoiceRows.some(
      (row, index) =>
        !row || allocations[index].amount > Number(row.balance_amount),
    )
  )
    return Response.json(
      {
        error:
          "An allocation exceeds its voucher balance or the voucher is unavailable.",
      },
      { status: 409 },
    );
  if (familyId && invoiceRows.some((row) => row?.family_id !== familyId))
    return Response.json(
      { error: "Every selected voucher must belong to the selected family." },
      { status: 400 },
    );
  const batchId = crypto.randomUUID(),
    receiptNumber = `FRC-${paymentDate.replaceAll("-", "")}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const statements = [
    env.DB.prepare(
      "INSERT INTO fee_payment_batches (id,organization_id,campus_id,family_id,receipt_number,total_amount,payment_date,payment_method,financial_account_id,reference_number,notes,received_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)",
    ).bind(
      batchId,
      auth.organizationId,
      campusId,
      familyId,
      receiptNumber,
      received,
      paymentDate,
      paymentMethod,
      accountId,
      reference,
      notes,
      auth.userId,
    ),
  ];
  allocations.forEach((allocation, index) => {
    const invoice = invoiceRows[index]!,
      paymentId = crypto.randomUUID(),
      balance = Number(invoice.balance_amount) - allocation.amount,
      status = balance === 0 ? "paid" : "partial";
    statements.push(
      env.DB.prepare(
        "INSERT INTO fee_payments (id,organization_id,campus_id,invoice_id,student_id,receipt_number,amount,payment_date,payment_method,reference_number,notes,received_by,financial_account_id) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)",
      ).bind(
        paymentId,
        auth.organizationId,
        campusId,
        invoice.id,
        invoice.student_id,
        `${receiptNumber}-${index + 1}`,
        allocation.amount,
        paymentDate,
        paymentMethod,
        reference,
        notes,
        auth.userId,
        accountId,
      ),
      env.DB.prepare(
        "INSERT INTO fee_payment_batch_items (id,organization_id,batch_id,payment_id,invoice_id,student_id,allocated_amount) VALUES (?1,?2,?3,?4,?5,?6,?7)",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        batchId,
        paymentId,
        invoice.id,
        invoice.student_id,
        allocation.amount,
      ),
      env.DB.prepare(
        "UPDATE fee_invoices SET paid_amount=paid_amount+?1,balance_amount=?2,status=?3,updated_at=unixepoch()*1000 WHERE id=?4 AND organization_id=?5 AND campus_id=?6",
      ).bind(
        allocation.amount,
        balance,
        status,
        invoice.id,
        auth.organizationId,
        campusId,
      ),
    );
  });
  statements.push(
    env.DB.prepare(
      "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'fee.payment.batch.collect','fee_payment_batch',?5,'success',?6)",
    ).bind(
      crypto.randomUUID(),
      auth.organizationId,
      campusId,
      auth.userId,
      batchId,
      safeMetadata({
        receiptNumber,
        received,
        allocationCount: allocations.length,
        familyId,
      }),
    ),
  );
  await env.DB.batch(statements);
  return Response.json({
    ok: true,
    id: batchId,
    receiptNumber,
    receiptUrl: `/api/fees/collections/${batchId}/receipt`,
  });
}
