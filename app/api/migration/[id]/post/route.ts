import { env } from "cloudflare:workers";
import { ensureImportedLedgerRemovalSchema } from "../../../../../lib/imported-ledger";
import { authorize, requireCampusAccess } from "../../../../../lib/authorization";
import { postAttendanceHistory } from "../../../../../lib/attendance-history-import";
import { requireSameOrigin } from "../../../../../lib/security";

type LedgerRow = {
  transaction_reference?: string;
  admission_number?: string;
  transaction_date?: string;
  transaction_type?: string;
  description?: string;
  debit?: string;
  credit?: string;
  running_balance?: string;
};

type ImportedExpense = {
  date?: string;
  code?: string;
  campus_code?: string;
  reference?: string;
  description?: string;
  cash_account_name?: string;
  amount?: string;
  head_name?: string;
  expense_reference?: string;
  expense_date?: string;
  category_code?: string;
  payee?: string;
  payment_method?: string;
  account_code?: string;
  created_by?: string;
  created_date_time?: string;
  updated_by?: string;
  updated_date_time?: string;
};

const expenseHeads = [
  "Advance as Loan", "Advertisement and Taxation", "Bad Debits", "Canteen Purchasing",
  "Classes Stationary", "Communication", "Construction and Renovation", "Credit Payments",
  "Energy", "Gardening", "Loan Returned", "Medical & Emergency", "Mussawar Hussain",
  "Repairing and Cleaning", "Sake of Allah سبحان و تعالی", "School Equipment and Maintenance",
  "School Functions", "School Refreshments", "School Registration", "School Stationary",
  "Shahid Hussain", "Staff Salaries", "Transportation",
];
const normalizedHead = (value: string) => value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^glo_/, "");
const canonicalExpenseHead = (value: string) => expenseHeads.find((head) => normalizedHead(head) === normalizedHead(value)) ?? value.trim();

const amount = (value: string | undefined) => {
  const parsed = Number(String(value ?? "0").replaceAll(",", ""));
  return Number.isFinite(parsed) && Number.isInteger(parsed) ? parsed : Number.NaN;
};

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const origin = requireSameOrigin(request);
  if (origin) return origin;
  const auth = await authorize();
  if (!auth?.organizationWide || !auth.permissions.has("settings.edit")) {
    return Response.json({ error: "Posting migration data requires organization-wide settings permission." }, { status: 403 });
  }
  await ensureImportedLedgerRemovalSchema();
  const { id } = await params;
  const batch = await env.DB.prepare(
    "SELECT id,campus_id,import_type,status,total_rows,invalid_rows,warning_rows FROM migration_batches WHERE id=?1 AND organization_id=?2",
  ).bind(id, auth.organizationId).first<Record<string, unknown>>();
  if (!batch) return Response.json({ error: "Migration batch was not found." }, { status: 404 });
  if (!["student_ledger", "attendance_history", "expenses", "glosims_expenses", "glosims_transactions"].includes(String(batch.import_type))) return Response.json({ error: "This migration type does not support live posting." }, { status: 409 });
  if (batch.status !== "validated") return Response.json({ error: batch.status === "posted" ? "This batch has already been posted." : "This batch is not ready for posting." }, { status: 409 });
  if (Number(batch.invalid_rows)) return Response.json({ error: "Correct all invalid rows before posting." }, { status: 409 });
  if (batch.campus_id) {
    const denied = await requireCampusAccess(auth, String(batch.campus_id), "migration.post");
    if (denied) return denied;
  }

  if (batch.import_type === "attendance_history") {
    if (!batch.campus_id || Number(batch.warning_rows))
      return Response.json({ error: "Select a campus and resolve every warning before posting attendance history." }, { status: 409 });
    try {
      const rows = await postAttendanceHistory(env.DB, auth.organizationId, String(batch.campus_id), auth.userId, id, Number(batch.total_rows));
      return Response.json({ ok: true, rows });
    } catch (error) {
      return Response.json({ error: (error as Error).message }, { status: 409 });
    }
  }

  if (batch.import_type === "glosims_transactions") {
    const stagedRows = await env.DB.prepare(
      "SELECT row_number,data_json FROM migration_staging_rows WHERE batch_id=?1 AND status!='invalid' ORDER BY row_number",
    ).bind(id).all<{ row_number: number; data_json: string }>();
    if (!stagedRows.results.length || stagedRows.results.length !== Number(batch.total_rows)) {
      return Response.json({ error: "The GloSIMS transaction batch is incomplete and cannot be posted." }, { status: 409 });
    }
    const rows = stagedRows.results.map((row) => ({ rowNumber: row.row_number, data: JSON.parse(row.data_json) as ImportedExpense }));
    const campusId = String(batch.campus_id ?? "");
    if (!campusId) return Response.json({ error: "Select the Main Campus for this batch before posting." }, { status: 409 });

    const parsedRows: Array<{ rowNumber: number; data: ImportedExpense; code: string; date: string; signedAmount: number; category: string; targetReference: string }> = [];
    for (const { rowNumber, data } of rows) {
      const code = String(data.code ?? "").trim();
      const date = String(data.date ?? "").trim();
      const parsedAmount = Number(String(data.amount ?? "").replaceAll(",", ""));
      const signedAmount = Number.isFinite(parsedAmount) ? Math.round(parsedAmount * 100) / 100 : Number.NaN;
      if (!code || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(signedAmount) || Math.abs(parsedAmount - signedAmount) > 0.0001 || signedAmount === 0) {
        return Response.json({ error: `Row ${rowNumber} needs a source code, YYYY-MM-DD date, and non-zero signed amount with at most two decimal places. No rows were posted.` }, { status: 409 });
      }
      parsedRows.push({ rowNumber, data, code, date, signedAmount, category: String(data.head_name ?? "").trim(), targetReference: "" });
    }

    const [existingExpenseRefs, existingIncomeRefs] = await Promise.all([
      env.DB.prepare("SELECT reference_number FROM expenses WHERE organization_id=?1 AND status!='void' AND (upper(reference_number) LIKE 'GLO-CP-13-%' OR upper(reference_number) LIKE 'GLO-CR-13-%')").bind(auth.organizationId).all<{ reference_number: string | null }>(),
      env.DB.prepare("SELECT reference_number FROM income_entries WHERE organization_id=?1 AND status!='void' AND (upper(reference_number) LIKE 'GLO-CP-13-%' OR upper(reference_number) LIKE 'GLO-CR-13-%')").bind(auth.organizationId).all<{ reference_number: string | null }>(),
    ]);
    const targetReferences = new Set([...existingExpenseRefs.results, ...existingIncomeRefs.results].map((row) => String(row.reference_number ?? "").toUpperCase()).filter(Boolean));
    const sourceOccurrences = new Map<string, number>();
    for (const row of parsedRows) {
      const sourceCode = row.code.toUpperCase();
      let occurrence = (sourceOccurrences.get(sourceCode) ?? 0) + 1;
      let targetReference = occurrence === 1 ? `GLO-${sourceCode}` : `GLO-${sourceCode}-DUP${occurrence}`;
      while (targetReferences.has(targetReference)) {
        occurrence++;
        targetReference = `GLO-${sourceCode}-DUP${occurrence}`;
      }
      sourceOccurrences.set(sourceCode, occurrence);
      row.targetReference = targetReference;
      targetReferences.add(targetReference);
    }

    const accountBySourceName = new Map<string, string>();
    const accountStatements: ReturnType<typeof env.DB.prepare>[] = [];
    const accountNameRows = [...new Set(parsedRows.map((row) => String(row.data.cash_account_name ?? "").trim()).filter(Boolean))];
    for (const accountName of accountNameRows) {
      const account = await env.DB.prepare(
        "SELECT id FROM financial_accounts WHERE organization_id=?1 AND lower(name)=lower(?2) AND status='active' AND (campus_id IS NULL OR campus_id=?3) LIMIT 1",
      ).bind(auth.organizationId, accountName, campusId).first<{ id: string }>();
      if (account) accountBySourceName.set(accountName.toLowerCase(), account.id);
      else {
        const id = crypto.randomUUID();
        let code = `GLO_CASH_${normalizedHead(accountName).toUpperCase().slice(0, 16) || id.slice(0, 8)}`;
        const collision = await env.DB.prepare("SELECT id,name FROM financial_accounts WHERE organization_id=?1 AND upper(code)=upper(?2) LIMIT 1").bind(auth.organizationId, code).first<{ id: string; name: string }>();
        if (collision && collision.name.toLowerCase() === accountName.toLowerCase()) { accountBySourceName.set(accountName.toLowerCase(), collision.id); continue; }
        if (collision) code = `${code}_${id.slice(0, 6).toUpperCase()}`;
        accountBySourceName.set(accountName.toLowerCase(), id);
        accountStatements.push(env.DB.prepare("INSERT INTO financial_accounts (id,organization_id,campus_id,name,code,account_type,opening_balance,status,created_by) VALUES (?1,?2,?3,?4,?5,'cash',0,'active',?6)").bind(id, auth.organizationId, campusId, accountName, code, auth.userId));
      }
    }
    const unmappedRows = parsedRows.filter((row) => {
      const sourceName = String(row.data.cash_account_name ?? "").trim();
      return !sourceName || !accountBySourceName.has(sourceName.toLowerCase());
    });
    let unallocatedAccountId: string | null = null;
    if (unmappedRows.length) {
      const existing = await env.DB.prepare(
        "SELECT id FROM financial_accounts WHERE organization_id=?1 AND campus_id=?2 AND code='GLO-UNALLOCATED' LIMIT 1",
      ).bind(auth.organizationId, campusId).first<{ id: string }>();
      unallocatedAccountId = existing?.id ?? crypto.randomUUID();
    }

    const expenseRows = parsedRows.filter((row) => row.signedAmount < 0);
    const incomeRows = parsedRows.filter((row) => row.signedAmount > 0);
    const expenseCategoryNames = [...new Set(expenseRows.map((row) => row.category || "GloSIMS migrated expense"))];
    const incomeCategoryNames = [...new Set(incomeRows.map((row) => row.category || "Other income"))];
    const expenseCategoryByName = new Map<string, string>();
    const incomeCategoryByName = new Map<string, string>();
    const statements: ReturnType<typeof env.DB.prepare>[] = [...accountStatements];
    const categoryCode = (name: string) => `GLO_${normalizedHead(name).toUpperCase().slice(0, 20) || "OTHER"}`;
    for (const name of expenseCategoryNames) {
      const existing = await env.DB.prepare("SELECT id FROM expense_categories WHERE organization_id=?1 AND lower(name)=lower(?2) LIMIT 1").bind(auth.organizationId, name).first<{ id: string }>();
      if (existing) expenseCategoryByName.set(name, existing.id);
      else {
        const code = categoryCode(name), codeMatch = await env.DB.prepare("SELECT id FROM expense_categories WHERE organization_id=?1 AND upper(code)=upper(?2) LIMIT 1").bind(auth.organizationId, code).first<{ id: string }>();
        if (codeMatch) expenseCategoryByName.set(name, codeMatch.id);
        else { const categoryId = crypto.randomUUID(); expenseCategoryByName.set(name, categoryId); statements.push(env.DB.prepare("INSERT INTO expense_categories (id,organization_id,name,code,created_by) VALUES (?1,?2,?3,?4,?5)").bind(categoryId, auth.organizationId, name, code, auth.userId)); }
      }
    }
    for (const name of incomeCategoryNames) {
      const existing = await env.DB.prepare("SELECT id,code FROM income_categories WHERE organization_id=?1 AND lower(name)=lower(?2) AND status='active' LIMIT 1").bind(auth.organizationId, name).first<{ id: string; code: string }>();
      if (existing) incomeCategoryByName.set(name, existing.code);
      else {
        const fallback = await env.DB.prepare("SELECT id,code,name FROM income_categories WHERE organization_id=?1 AND lower(name)='other income' AND status='active' LIMIT 1").bind(auth.organizationId).first<{ id: string; code: string; name: string }>();
        if (fallback) incomeCategoryByName.set(name, fallback.code);
        else return Response.json({ error: "An active 'Other income' category is required before posting positive GloSIMS transactions." }, { status: 409 });
      }
    }
    if (unallocatedAccountId && !await env.DB.prepare("SELECT id FROM financial_accounts WHERE id=?1").bind(unallocatedAccountId).first()) {
      statements.push(env.DB.prepare("INSERT INTO financial_accounts (id,organization_id,campus_id,name,code,account_type,opening_balance,status,created_by) VALUES (?1,?2,?3,'Unallocated GloSIMS Account','GLO-UNALLOCATED','cash',0,'active',?4)").bind(unallocatedAccountId, auth.organizationId, campusId, auth.userId));
    }

    const categoryTotals: Record<string, number> = {};
    let totalExpense = 0, totalIncome = 0, unallocatedCount = 0;
    for (const row of parsedRows) {
      const amount = Math.abs(row.signedAmount);
      const sourceAccountName = String(row.data.cash_account_name ?? "").trim();
      const accountId = sourceAccountName ? accountBySourceName.get(sourceAccountName.toLowerCase()) ?? unallocatedAccountId : unallocatedAccountId;
      if (!sourceAccountName || !accountBySourceName.has(sourceAccountName.toLowerCase())) unallocatedCount++;
      const description = String(row.data.description ?? "").trim().slice(0, 500);
      const category = row.category || (row.signedAmount < 0 ? "GloSIMS migrated expense" : "Other income");
      categoryTotals[`${row.signedAmount < 0 ? "expense" : "income"}:${category}`] = (categoryTotals[`${row.signedAmount < 0 ? "expense" : "income"}:${category}`] ?? 0) + amount;
      if (row.signedAmount < 0) {
        totalExpense += amount;
        statements.push(env.DB.prepare("INSERT INTO expenses (id,organization_id,campus_id,category_id,expense_date,amount,payee,description,payment_method,reference_number,created_by,status,financial_account_id) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,'cash',?9,?10,'posted',?11)").bind(crypto.randomUUID(), auth.organizationId, campusId, expenseCategoryByName.get(category)!, row.date, amount, "", description, row.targetReference, auth.userId, accountId));
      } else {
        totalIncome += amount;
        const incomeCategory = incomeCategoryByName.get(category) ?? incomeCategoryByName.get("Other income");
        if (!incomeCategory) return Response.json({ error: `Could not map income category ${category}. No rows were posted.` }, { status: 409 });
        statements.push(env.DB.prepare("INSERT INTO income_entries (id,organization_id,campus_id,financial_account_id,income_date,income_type,amount,received_from,description,payment_method,reference_number,status,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,'GloSIMS legacy transaction',?8,'cash',?9,'posted',?10)").bind(crypto.randomUUID(), auth.organizationId, campusId, accountId!, row.date, incomeCategory, amount, description, row.targetReference, auth.userId));
      }
    }
    statements.push(
      env.DB.prepare("UPDATE migration_batches SET status='posted',posted_by=?1,posted_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3 AND status='validated'").bind(auth.userId, id, auth.organizationId),
      env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'migration.glosims_transactions.post','migration_batch',?5,'success',?6)").bind(crypto.randomUUID(), auth.organizationId, campusId, auth.userId, id, JSON.stringify({ rows: parsedRows.length, expenseRows: expenseRows.length, incomeRows: incomeRows.length, totalExpense, totalIncome, net: totalIncome - totalExpense, categoryTotals, unallocatedAccountRows: unallocatedCount, source: "GloSIMS signed transaction register" })),
    );
    try { await env.DB.batch(statements); }
    catch { return Response.json({ error: "GloSIMS transactions could not be posted. The database transaction was rolled back; check that references are unique and retry only after reviewing the register." }, { status: 409 }); }
    return Response.json({ ok: true, rows: parsedRows.length, expenseRows: expenseRows.length, incomeRows: incomeRows.length, totalExpense, totalIncome, net: totalIncome - totalExpense, categoryTotals, unallocatedAccountRows: unallocatedCount });
  }

  if (batch.import_type === "glosims_expenses" || batch.import_type === "expenses") {
    const stagedExpenses = await env.DB.prepare(
      "SELECT row_number,data_json FROM migration_staging_rows WHERE batch_id=?1 AND status!='invalid' ORDER BY row_number",
    ).bind(id).all<{ row_number: number; data_json: string }>();
    if (!stagedExpenses.results.length || stagedExpenses.results.length !== Number(batch.total_rows)) {
      return Response.json({ error: "The expense batch is incomplete and cannot be posted." }, { status: 409 });
    }

    const rows = stagedExpenses.results.map((row) => ({ rowNumber: row.row_number, data: JSON.parse(row.data_json) as ImportedExpense }));
    let campusId = String(batch.campus_id ?? "");
    if (!campusId) {
      const campusCodes = rows.map(({ data }) => String(data.campus_code ?? "").trim().toUpperCase());
      const uniqueCodes = [...new Set(campusCodes)];
      if (campusCodes.some((code) => !code) || uniqueCodes.length !== 1) {
        return Response.json({ error: "Every expense row must map to the same active campus before posting." }, { status: 409 });
      }
      const campus = await env.DB.prepare(
        "SELECT id FROM campuses WHERE organization_id=?1 AND upper(code)=?2 AND status='active' LIMIT 1",
      ).bind(auth.organizationId, uniqueCodes[0]).first<{ id: string }>();
      if (!campus) return Response.json({ error: `Active campus code ${uniqueCodes[0]} was not found. No rows were posted.` }, { status: 409 });
      campusId = campus.id;
      const denied = await requireCampusAccess(auth, campusId, "migration.post");
      if (denied) return denied;
    }
    const expenseData: Array<{ rowNumber: number; data: ImportedExpense; code: string; date: string; head: string; description: string; amount: number }> = [];
    for (const { rowNumber, data } of rows) {
      const code = String(data.code ?? data.expense_reference ?? "").trim();
      const date = String(data.date ?? data.expense_date ?? "").trim();
      const head = canonicalExpenseHead(String(data.head_name ?? data.category_code ?? "").trim());
      const description = String(data.description ?? "").trim().slice(0, 500);
      const amount = Number(String(data.amount ?? "").replaceAll(",", ""));
      if (!code || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !head || !Number.isFinite(amount) || amount < 0) {
        return Response.json({ error: `Row ${rowNumber} contains invalid GloSIMS expense data. No rows were posted.` }, { status: 409 });
      }
      expenseData.push({ rowNumber, data, code, date, head, description, amount });
    }

    const duplicateRefs = new Set<string>();
    for (const row of expenseData) {
      const ref = row.code.toUpperCase();
      if (duplicateRefs.has(ref)) return Response.json({ error: `Repeated GloSIMS code ${row.code} in this batch. Add a distinct suffix to repeated source codes.` }, { status: 409 });
      duplicateRefs.add(ref);
      const exists = await env.DB.prepare(
        "SELECT id FROM expenses WHERE organization_id=?1 AND upper(reference_number)=?2 LIMIT 1",
      ).bind(auth.organizationId, ref).first();
      if (exists) return Response.json({ error: `Expense reference ${row.code} already exists in HAZA-SMS. The batch was not posted.` }, { status: 409 });
    }

    const categoryByName = new Map<string, string>();
    const categoryInserts: ReturnType<typeof env.DB.prepare>[] = [];
    for (const head of [...new Set(expenseData.map((row) => row.head))]) {
      const existing = await env.DB.prepare(
        "SELECT id FROM expense_categories WHERE organization_id=?1 AND lower(name)=lower(?2) LIMIT 1",
      ).bind(auth.organizationId, head).first<{ id: string }>();
      if (existing) {
        categoryByName.set(head, existing.id);
        continue;
      }
      const slug = normalizedHead(head).toUpperCase().slice(0, 24) || "OTHER";
      const code = `GLO_${slug}`;
      const codeMatch = await env.DB.prepare(
        "SELECT id FROM expense_categories WHERE organization_id=?1 AND upper(code)=upper(?2) LIMIT 1",
      ).bind(auth.organizationId, code).first<{ id: string }>();
      if (codeMatch) {
        categoryByName.set(head, codeMatch.id);
        continue;
      }
      const categoryId = crypto.randomUUID();
      categoryByName.set(head, categoryId);
      categoryInserts.push(env.DB.prepare(
        "INSERT INTO expense_categories (id,organization_id,name,code,created_by) VALUES (?1,?2,?3,?4,?5)",
      ).bind(categoryId, auth.organizationId, head, code, auth.userId));
    }

    const statements: ReturnType<typeof env.DB.prepare>[] = [...categoryInserts];
    let totalAmount = 0;
    const categoryTotals: Record<string, number> = {};
    const sourceCashAccounts: Record<string, number> = {};
    const financialAccounts = (await env.DB.prepare(
      "SELECT id,name,code FROM financial_accounts WHERE organization_id=?1 AND (campus_id=?2 OR campus_id IS NULL) AND status='active' ORDER BY CASE WHEN campus_id=?2 THEN 0 ELSE 1 END",
    ).bind(auth.organizationId, campusId).all<{ id: string; name: string; code: string }>()).results;
    const accountBySourceName = new Map<string, string>();
    for (const account of financialAccounts) {
      accountBySourceName.set(account.name.trim().toLowerCase(), account.id);
      accountBySourceName.set(account.code.trim().toLowerCase(), account.id);
    }
    let unallocatedAccountRows = 0;
    const unmatchedCashAccounts: Record<string, number> = {};
    for (const row of expenseData) {
      const accountName = String(row.data.cash_account_name ?? row.data.account_code ?? "").trim();
      const paymentMethod = String(row.data.payment_method ?? (accountName ? "cash" : "")).trim();
      const accountId = accountName ? accountBySourceName.get(accountName.toLowerCase()) ?? null : null;
      if (!accountId) {
        unallocatedAccountRows++;
        if (accountName) unmatchedCashAccounts[accountName] = (unmatchedCashAccounts[accountName] ?? 0) + row.amount;
      }
      const categoryId = categoryByName.get(row.head);
      if (!categoryId) return Response.json({ error: `Could not map expense head ${row.head}. No rows were posted.` }, { status: 409 });
      totalAmount += row.amount;
      categoryTotals[row.head] = (categoryTotals[row.head] ?? 0) + row.amount;
      if (accountName) sourceCashAccounts[accountName] = (sourceCashAccounts[accountName] ?? 0) + row.amount;
      statements.push(env.DB.prepare(
        "INSERT INTO expenses (id,organization_id,campus_id,category_id,expense_date,amount,payee,description,payment_method,reference_number,created_by,status,financial_account_id) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,'posted',?12)",
      ).bind(
        crypto.randomUUID(), auth.organizationId, campusId, categoryId, row.date, row.amount,
        String(row.data.payee ?? "").trim(), row.description, paymentMethod, row.code,
        auth.userId, accountId,
      ));
    }
    statements.push(
      env.DB.prepare("UPDATE migration_batches SET status='posted',posted_by=?1,posted_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3 AND status='validated'").bind(auth.userId, id, auth.organizationId),
      env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'migration.expense_history.post','migration_batch',?5,'success',?6)").bind(crypto.randomUUID(), auth.organizationId, campusId, auth.userId, id, JSON.stringify({ rows: expenseData.length, totalAmount, categoryTotals, sourceCashAccounts, linkedAccountRows: expenseData.length - unallocatedAccountRows, unallocatedAccountRows, unmatchedCashAccounts, source: "GloSIMS Expense Detail" })),
    );
    try {
      await env.DB.batch(statements);
    } catch {
      return Response.json({ error: "The expense history could not be posted. No success was recorded; review the batch and retry only after checking the live expense register." }, { status: 409 });
    }
    return Response.json({ ok: true, rows: expenseData.length, totalAmount, categoryTotals, linkedAccountRows: expenseData.length - unallocatedAccountRows, unallocatedAccountRows, unmatchedCashAccounts });
  }

  const staged = await env.DB.prepare(
    "SELECT row_number,data_json FROM migration_staging_rows WHERE batch_id=?1 AND status!='invalid' ORDER BY row_number",
  ).bind(id).all<{ row_number: number; data_json: string }>();
  if (!staged.results.length || staged.results.length !== Number(batch.total_rows)) return Response.json({ error: "The batch is incomplete and cannot be posted." }, { status: 409 });

  const rows = staged.results.map((row) => ({ rowNumber: row.row_number, data: JSON.parse(row.data_json) as LedgerRow }));
  const admissions = [...new Set(rows.map((row) => String(row.data.admission_number ?? "").trim().toUpperCase()))];
  const students = new Map<string, { id: string; campusId: string }>();
  for (const admission of admissions) {
    const student = await env.DB.prepare(
      "SELECT id,home_campus_id FROM students WHERE organization_id=?1 AND upper(admission_number)=?2 LIMIT 1",
    ).bind(auth.organizationId, admission).first<{ id: string; home_campus_id: string }>();
    if (!student) return Response.json({ error: `Student ${admission} was not found in the live register.` }, { status: 409 });
    students.set(admission, { id: student.id, campusId: String(batch.campus_id || student.home_campus_id) });
  }

  const balances = new Map<string, number>();
  const statements: ReturnType<typeof env.DB.prepare>[] = [];
  let totalDebit = 0, totalCredit = 0;
  for (const row of rows) {
    const data = row.data, admission = String(data.admission_number ?? "").trim().toUpperCase(), student = students.get(admission);
    const debit = amount(data.debit), credit = amount(data.credit), runningBalance = amount(data.running_balance);
    if (!student || !data.transaction_reference || !data.transaction_date || !data.description || [debit, credit, runningBalance].some(Number.isNaN) || debit < 0 || credit < 0 || (debit > 0 && credit > 0)) {
      return Response.json({ error: `Ledger row ${row.rowNumber} contains invalid financial data.` }, { status: 409 });
    }
    const expected = (balances.get(admission) ?? 0) + debit - credit;
    if (expected !== runningBalance) return Response.json({ error: `Ledger row ${row.rowNumber} does not reconcile. Expected balance ${expected}, received ${runningBalance}.` }, { status: 409 });
    balances.set(admission, runningBalance); totalDebit += debit; totalCredit += credit;
    statements.push(env.DB.prepare(
      `INSERT INTO student_historical_ledger_entries
       (id,organization_id,campus_id,student_id,migration_batch_id,source_system,source_reference,transaction_date,transaction_type,description,debit,credit,running_balance,created_by)
       VALUES (?1,?2,?3,?4,?5,'legacy_sms',?6,?7,?8,?9,?10,?11,?12,?13)
       ON CONFLICT(organization_id,source_system,source_reference) DO UPDATE SET
       campus_id=excluded.campus_id,student_id=excluded.student_id,migration_batch_id=excluded.migration_batch_id,transaction_date=excluded.transaction_date,
       transaction_type=excluded.transaction_type,description=excluded.description,debit=excluded.debit,credit=excluded.credit,running_balance=excluded.running_balance,
       deleted_at=NULL,deleted_by=NULL,deleted_reason=NULL`,
    ).bind(crypto.randomUUID(), auth.organizationId, student.campusId, student.id, id, String(data.transaction_reference), String(data.transaction_date), String(data.transaction_type || (credit ? "payment" : "fee_charge")), String(data.description).slice(0, 500), debit, credit, runningBalance, auth.userId));
  }
  statements.push(
    env.DB.prepare("UPDATE migration_batches SET status='posted',posted_by=?1,posted_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3 AND status='validated'").bind(auth.userId, id, auth.organizationId),
    env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'migration.student_ledger.post','migration_batch',?5,'success',?6)").bind(crypto.randomUUID(), auth.organizationId, batch.campus_id, auth.userId, id, JSON.stringify({ rows: rows.length, students: admissions, totalDebit, totalCredit, closingBalances: Object.fromEntries(balances) })),
  );
  await env.DB.batch(statements);
  return Response.json({ ok: true, rows: rows.length, students: admissions.length, totalDebit, totalCredit, closingBalances: Object.fromEntries(balances) });
}
