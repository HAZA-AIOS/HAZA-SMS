import { env } from "cloudflare:workers";

/** Stores cumulative legacy income separately from cash activity. */
export async function ensureFinanceOpeningIncomeSchema() {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS finance_opening_income (
    id TEXT PRIMARY KEY NOT NULL,
    organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
    amount INTEGER NOT NULL DEFAULT 0 CHECK (amount >= 0),
    expense_adjustment INTEGER NOT NULL DEFAULT 0 CHECK (expense_adjustment <= 0),
    expense_adjustment_signed INTEGER,
    starting_balance_equity REAL,
    retained_earnings REAL NOT NULL DEFAULT 0 CHECK (retained_earnings >= 0),
    cutoff_date TEXT NOT NULL,
    created_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    updated_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at INTEGER NOT NULL DEFAULT (unixepoch()*1000),
    updated_at INTEGER NOT NULL DEFAULT (unixepoch()*1000),
    UNIQUE (organization_id,campus_id)
  )`).run();
  try {
    await env.DB.prepare("ALTER TABLE finance_opening_income ADD COLUMN expense_adjustment INTEGER NOT NULL DEFAULT 0 CHECK (expense_adjustment <= 0)").run();
  } catch (error) {
    if (!String(error).toLowerCase().includes("duplicate column name")) throw error;
  }
  // Existing deployments retain the legacy non-positive column and its CHECK.
  try {
    await env.DB.prepare("ALTER TABLE finance_opening_income ADD COLUMN expense_adjustment_signed INTEGER").run();
  } catch (error) {
    if (!String(error).toLowerCase().includes("duplicate column name")) throw error;
  }
  try {
    await env.DB.prepare("ALTER TABLE finance_opening_income ADD COLUMN retained_earnings REAL NOT NULL DEFAULT 0 CHECK (retained_earnings >= 0)").run();
  } catch (error) {
    if (!String(error).toLowerCase().includes("duplicate column name")) throw error;
  }
  try {
    await env.DB.prepare("ALTER TABLE finance_opening_income ADD COLUMN starting_balance_equity REAL").run();
  } catch (error) {
    if (!String(error).toLowerCase().includes("duplicate column name")) throw error;
  }
}
