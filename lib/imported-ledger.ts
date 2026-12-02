import { env } from "cloudflare:workers";

/** Additive compatibility migration for reversible imported-ledger removal. */
export async function ensureImportedLedgerRemovalSchema() {
  for (const [column, definition] of [
    ["deleted_at", "INTEGER"],
    ["deleted_by", "TEXT REFERENCES users(id) ON DELETE SET NULL"],
    ["deleted_reason", "TEXT"],
  ] as const) {
    try {
      await env.DB.prepare(`ALTER TABLE student_historical_ledger_entries ADD COLUMN ${column} ${definition}`).run();
    } catch (error) {
      if (!String(error).toLowerCase().includes("duplicate column name")) throw error;
    }
  }
  await env.DB.prepare(
    "CREATE INDEX IF NOT EXISTS student_historical_ledger_active_idx ON student_historical_ledger_entries(organization_id,campus_id,student_id,deleted_at,transaction_date)",
  ).run();
}
