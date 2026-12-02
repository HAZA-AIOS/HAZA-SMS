import { env } from "cloudflare:workers";
import { ensureFinanceCashCutoffSchema } from "./finance-cash-cutoff";

/** Additive, idempotent compatibility migration for payroll cash-account links. */
export async function ensurePayrollCashAccountSchema() {
  await ensureFinanceCashCutoffSchema();
  try {
    await env.DB.prepare(
      "ALTER TABLE payroll_payments ADD COLUMN financial_account_id TEXT REFERENCES financial_accounts(id) ON DELETE RESTRICT",
    ).run();
  } catch (error) {
    if (!String(error).toLowerCase().includes("duplicate column name")) throw error;
  }
  await env.DB.prepare(
    "CREATE INDEX IF NOT EXISTS payroll_payments_account_date_idx ON payroll_payments(organization_id,campus_id,financial_account_id,payment_date)",
  ).run();
  for (const [table, column] of [
    ["staff_advances", "instrument_type TEXT NOT NULL DEFAULT 'advance'"],
    ["staff_advance_recoveries", "financial_account_id TEXT REFERENCES financial_accounts(id) ON DELETE RESTRICT"],
  ]) {
    try {
      await env.DB.prepare(`ALTER TABLE ${table} ADD COLUMN ${column}`).run();
    } catch (error) {
      if (!String(error).toLowerCase().includes("duplicate column name")) throw error;
    }
  }
  await env.DB.prepare("UPDATE staff_advances SET instrument_type='loan' WHERE lower(title) LIKE '%glosims%loan opening balance%' AND instrument_type='advance'").run();
}
