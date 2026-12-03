import type {D1Database} from "@cloudflare/workers-types";

export async function ensureReportBudgets(db:D1Database){
  await db.prepare(`CREATE TABLE IF NOT EXISTS finance_report_budgets (
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  budget_month TEXT NOT NULL CHECK(length(budget_month)=7 AND budget_month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]' AND substr(budget_month,6,2) BETWEEN '01' AND '12'),
  head_key TEXT NOT NULL CHECK(length(head_key)>0),
  amount REAL NOT NULL CHECK(typeof(amount) IN ('integer','real') AND amount>=0),
  updated_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()*1000),
  PRIMARY KEY(organization_id,campus_id,budget_month,head_key)
)`).run();
}
