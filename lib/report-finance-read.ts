import {env} from "cloudflare:workers";
import {ensureReportBudgets} from "./report-budget-schema";
import {ensureFinanceOpeningIncomeSchema} from "./finance-opening-income";
import {ensureFinanceCashCutoffSchema} from "./finance-cash-cutoff";
import {ensureImportedLedgerRemovalSchema} from "./imported-ledger";

export async function readReportRows(key:string,sql:string,bindings:(string|number)[]){
  const read=()=>env.DB.prepare(sql).bind(...bindings).all<Record<string,unknown>>();
  try { return (await read()).results; }
  catch(error){
    const legacyLedger=sql.includes("student_historical_ledger_entries")&&sql.includes("deleted_at");
    if((!legacyLedger&&!/^(financial|capital)\./.test(key))||!/no such (table|column)/i.test(String(error)))throw error;
    if(sql.includes("finance_report_budgets"))await ensureReportBudgets(env.DB);
    if(sql.includes("finance_opening_income"))await ensureFinanceOpeningIncomeSchema();
    if(sql.includes("finance_cash_cutoff"))await ensureFinanceCashCutoffSchema();
    if(legacyLedger)await ensureImportedLedgerRemovalSchema();
    for(const table of ["staff_advance_recoveries","payroll_payments"]){
      if(!sql.includes(table))continue;
      const columns=await env.DB.prepare("PRAGMA table_info("+table+")").all<{name:string}>();
      if(columns.results.some(c=>c.name==="financial_account_id"))continue;
      try { await env.DB.prepare("ALTER TABLE "+table+" ADD COLUMN financial_account_id TEXT REFERENCES financial_accounts(id) ON DELETE SET NULL").run(); }
      catch(e){if(!/duplicate column name/i.test(String(e)))throw e;}
    }
    return (await read()).results;
  }
}
