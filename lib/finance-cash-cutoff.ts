import { env } from "cloudflare:workers";

export async function ensureFinanceCashCutoffSchema() {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS finance_cash_cutoff (
    organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
    account_id TEXT NOT NULL REFERENCES financial_accounts(id) ON DELETE RESTRICT,
    amount INTEGER NOT NULL,
    cutoff_date TEXT NOT NULL,
    PRIMARY KEY (organization_id,campus_id,account_id)
  )`).run();
}

export function cashCutoffAmount(asOf: "?3" | "?4", campusSql = "?2") {
  return `coalesce((SELECT c.amount FROM finance_cash_cutoff c WHERE c.organization_id=a.organization_id AND c.campus_id=${campusSql} AND c.account_id=a.id AND c.cutoff_date<=${asOf}),0)`;
}
