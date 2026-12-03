import {summarizeRecordedAssets} from '../../../lib/recorded-finance-assets';
import {env} from 'cloudflare:workers';
import {authorize,requireCampusAccess} from '../../../lib/authorization';
import {cashCutoffAmount} from '../../../lib/finance-cash-cutoff';
import {ensurePayrollCashAccountSchema} from '../../../lib/finance-cash';
import {ensureImportedLedgerRemovalSchema} from '../../../lib/imported-ledger';
import {ensureFinanceOpeningIncomeSchema} from '../../../lib/finance-opening-income';
import {collectiveFinanceDashboard} from '../../../lib/collective-finance';
import type {AuthzContext} from '../../../lib/authorization';
export const dynamic='force-dynamic';
const validDate=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
export async function GET(request:Request){
 const a=await authorize();
 if(!a||!a.permissions.has('fees.financial')||!a.permissions.has('staff.financial')||(!a.organizationWide&&(a.personalStudent||a.personalParent||a.personalStaff||a.linkedStudentId||a.linkedGuardianId)))return Response.json({error:'School financial overview permission is required.'},{status:403});
 const p=new URL(request.url).searchParams,today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Karachi'}),year=Number(today.slice(0,4))-(Number(today.slice(5,7))<4?1:0),from=p.get('from')||`${year}-04-01`,to=p.get('to')||today;
 if(!validDate(from)||!validDate(to)||from>to||to>today)return Response.json({error:'Choose valid dates, with the end date no later than today.'},{status:400});
 const requested=p.get('campusId')||'';
 if(requested && ((a.activeCampusId && requested!==a.activeCampusId)||!a.campuses.some(c=>c.id===requested)))return Response.json({error:'Campus access denied.'},{status:403});
 const campusId=a.activeCampusId||requested;
 if(campusId)return readCampus(a,campusId,from,to,today);
 if(!a.organizationWide||!a.campuses.length)return Response.json({error:'Select a campus.'},{status:400});
 const results=await Promise.all(a.campuses.map(c=>readCampus(a,c.id,from,to,today)));
 const error=results.find(r=>!r.ok);if(error)return error;
 const reports=await Promise.all(results.map(r=>r.json() as Promise<Record<string,unknown>>));
 return Response.json(collectiveFinanceDashboard(reports,a.campuses),{headers:{'cache-control':'private, no-store'}});
}
async function readCampus(a:AuthzContext,campusId:string,from:string,to:string,today:string){
 const denied=await requireCampusAccess(a,campusId,'dashboard.finance.view');if(denied)return denied;
 await ensurePayrollCashAccountSchema();
 await ensureImportedLedgerRemovalSchema();
 await ensureFinanceOpeningIncomeSchema();
 const bind=[a.organizationId,campusId,from,to];
 const rows=async(sql:string)=>(await env.DB.prepare(sql).bind(...bind).all<Record<string,any>>()).results;
 const current=async(sql:string)=>(await env.DB.prepare(sql).bind(a.organizationId,campusId).all<Record<string,any>>()).results;
 const [flows,receivables,payables,advances,credits,security,employeeSecurityRows,closings,legacyFees,legacyStaff,legacyMonths,cashBalances,historicalStaffLedger,unallocatedCash,allTimeTotals]=await Promise.all([
 rows(`SELECT substr(payment_date,1,7) month,'Fee collections' category,'income' kind,sum(amount) amount FROM fee_payments WHERE organization_id=?1 AND campus_id=?2 AND status='posted' AND payment_date BETWEEN ?3 AND ?4 GROUP BY month
 UNION ALL SELECT substr(i.income_date,1,7),coalesce(c.name,i.income_type),'income',sum(i.amount) FROM income_entries i LEFT JOIN income_categories c ON c.organization_id=i.organization_id AND c.code=i.income_type WHERE i.organization_id=?1 AND i.campus_id=?2 AND i.status='posted' AND i.income_date BETWEEN ?3 AND ?4 GROUP BY 1,2
 UNION ALL SELECT substr(e.expense_date,1,7),coalesce(c.name,'Other expenses'),'expense',sum(e.amount) FROM expenses e LEFT JOIN expense_categories c ON c.id=e.category_id AND c.organization_id=e.organization_id WHERE e.organization_id=?1 AND e.campus_id=?2 AND e.status='posted' AND e.expense_date BETWEEN ?3 AND ?4 GROUP BY 1,2
 UNION ALL SELECT substr(payment_date,1,7),'Salary payments','payroll',sum(amount) FROM payroll_payments WHERE organization_id=?1 AND campus_id=?2 AND payment_date BETWEEN ?3 AND ?4 GROUP BY 1`),
 current(`WITH historical AS (
   SELECT student_id,SUM(debit-credit) net FROM student_historical_ledger_entries
   WHERE organization_id=?1 AND campus_id=?2 AND deleted_at IS NULL GROUP BY student_id
 ), carried AS (
   SELECT student_id FROM fee_invoices WHERE organization_id=?1 AND campus_id=?2
     AND invoice_number LIKE 'LEGACY-BALANCE-%' AND status!='void' GROUP BY student_id
 ), invoice_totals AS (
   SELECT student_id,SUM(balance_amount) balance FROM fee_invoices
   WHERE organization_id=?1 AND campus_id=?2 AND status!='void' GROUP BY student_id
 )
 SELECT s.id,
   CASE WHEN carried.student_id IS NOT NULL
     THEN s.opening_balance_due+coalesce(it.balance,0)
     ELSE max(s.opening_balance_due,coalesce(h.net,0))+coalesce(it.balance,0)
   END balance
 FROM students s
 LEFT JOIN historical h ON h.student_id=s.id
 LEFT JOIN carried ON carried.student_id=s.id
 LEFT JOIN invoice_totals it ON it.student_id=s.id
 WHERE s.organization_id=?1 AND EXISTS(SELECT 1 FROM enrollments e WHERE e.student_id=s.id AND e.organization_id=s.organization_id AND e.campus_id=?2)`),
 current(`SELECT max(0,i.net_salary-coalesce((SELECT sum(p.amount) FROM payroll_payments p WHERE p.payroll_item_id=i.id AND p.organization_id=i.organization_id),0)) balance FROM payroll_items i JOIN payroll_periods r ON r.id=i.payroll_period_id AND r.organization_id=i.organization_id WHERE i.organization_id=?1 AND i.campus_id=?2 AND r.status IN ('approved','paid')`),
 current("SELECT outstanding_amount balance,instrument_type FROM staff_advances WHERE organization_id=?1 AND campus_id=?2 AND status='active'"),
 current("SELECT student_id,sum(amount) balance FROM student_fee_credit_transactions WHERE organization_id=?1 AND campus_id=?2 AND status='posted' GROUP BY student_id"),
 current("SELECT student_id,sum(amount) balance FROM student_security_deposit_transactions WHERE organization_id=?1 AND campus_id=?2 AND status='posted' GROUP BY student_id"),
 current("SELECT outstanding_amount balance FROM staff_deduction_balances WHERE organization_id=?1 AND campus_id=?2 AND status='active' AND lower(trim(title)) IN ('employee security','employee security deposit','your security deposit')"),
 current(`SELECT c.closing_date,c.counted_amount,a.name,a.account_type FROM financial_reconciliation_closings c JOIN financial_accounts a ON a.id=c.financial_account_id AND a.organization_id=c.organization_id WHERE c.organization_id=?1 AND c.campus_id=?2 AND c.status='approved' AND a.account_type IN ('cash','bank') AND NOT EXISTS(SELECT 1 FROM financial_reconciliation_closings n WHERE n.organization_id=c.organization_id AND n.campus_id=c.campus_id AND n.financial_account_id=c.financial_account_id AND n.status='approved' AND n.closing_date>c.closing_date)`),
 rows("SELECT count(*) entries,count(DISTINCT student_id) people,coalesce(sum(debit),0) debit,coalesce(sum(credit),0) credit FROM student_historical_ledger_entries WHERE organization_id=?1 AND campus_id=?2 AND deleted_at IS NULL AND transaction_date BETWEEN ?3 AND ?4"),
 rows("SELECT data_json FROM person_historical_records WHERE organization_id=?1 AND campus_id=?2 AND record_type='staff_ledger' AND json_extract(data_json,'$.transaction_date') BETWEEN ?3 AND ?4"),
 rows("SELECT substr(transaction_date,1,7) month,sum(debit) debit,sum(credit) credit FROM student_historical_ledger_entries WHERE organization_id=?1 AND campus_id=?2 AND deleted_at IS NULL AND transaction_date BETWEEN ?3 AND ?4 GROUP BY month ORDER BY month"),
 env.DB.prepare(`SELECT a.id,a.name,a.code,a.account_type,a.campus_id,
   ${cashCutoffAmount("?3")} cutoff_cash_adjustment,
   (SELECT c.cutoff_date FROM finance_cash_cutoff c WHERE c.organization_id=a.organization_id AND c.campus_id=?2 AND c.account_id=a.id) cash_cutoff_date,
   a.opening_balance + ${cashCutoffAmount("?3")}
     +coalesce((SELECT sum(p.amount) FROM fee_payments p WHERE p.organization_id=a.organization_id AND p.campus_id=?2 AND p.financial_account_id=a.id AND p.status='posted' AND p.payment_date<=?3),0)
     +coalesce((SELECT sum(i.amount) FROM income_entries i WHERE i.organization_id=a.organization_id AND i.campus_id=?2 AND i.financial_account_id=a.id AND i.status='posted' AND i.income_date<=?3),0)
     +coalesce((SELECT sum(r.amount) FROM staff_advance_recoveries r JOIN staff_advances sa ON sa.id=r.advance_id AND sa.organization_id=r.organization_id WHERE r.organization_id=a.organization_id AND sa.campus_id=?2 AND r.financial_account_id=a.id AND r.recovered_on<=?3),0)
     -coalesce((SELECT sum(e.amount) FROM expenses e WHERE e.organization_id=a.organization_id AND e.campus_id=?2 AND e.financial_account_id=a.id AND e.status='posted' AND e.expense_date<=?3),0)
     -coalesce((SELECT sum(x.amount) FROM payroll_payments x WHERE x.organization_id=a.organization_id AND x.campus_id=?2 AND x.financial_account_id=a.id AND x.payment_date<=?3),0)
     -coalesce((SELECT sum(t.amount) FROM bank_deposit_transfers t WHERE t.organization_id=a.organization_id AND t.campus_id=?2 AND t.source_account_id=a.id AND t.status='posted' AND t.deposit_date<=?3),0)
     +coalesce((SELECT sum(t.amount) FROM bank_deposit_transfers t WHERE t.organization_id=a.organization_id AND t.campus_id=?2 AND t.target_account_id=a.id AND t.status='posted' AND t.deposit_date<=?3),0) balance
   FROM financial_accounts a WHERE a.organization_id=?1 AND (a.campus_id=?2 OR (a.campus_id IS NULL AND EXISTS(SELECT 1 FROM campuses main WHERE main.organization_id=a.organization_id AND main.id=?2 AND main.is_main=1))) AND a.status='active' AND a.account_type IN ('cash','bank') ORDER BY a.name`).bind(a.organizationId,campusId,today).all<Record<string,any>>().then(r=>r.results),
 current(`SELECT
   (SELECT count(*) FROM fee_payments WHERE organization_id=?1 AND campus_id=?2 AND status='posted' AND financial_account_id IS NULL) fee_count,
   (SELECT coalesce(sum(amount),0) FROM fee_payments WHERE organization_id=?1 AND campus_id=?2 AND status='posted' AND financial_account_id IS NULL) fee_amount,
   (SELECT count(*) FROM income_entries WHERE organization_id=?1 AND campus_id=?2 AND status='posted' AND financial_account_id IS NULL) income_count,
   (SELECT coalesce(sum(amount),0) FROM income_entries WHERE organization_id=?1 AND campus_id=?2 AND status='posted' AND financial_account_id IS NULL) income_amount,
   (SELECT count(*) FROM expenses WHERE organization_id=?1 AND campus_id=?2 AND status='posted' AND financial_account_id IS NULL) expense_count,
   (SELECT coalesce(sum(amount),0) FROM expenses WHERE organization_id=?1 AND campus_id=?2 AND status='posted' AND financial_account_id IS NULL) expense_amount,
   (SELECT count(*) FROM payroll_payments WHERE organization_id=?1 AND campus_id=?2 AND financial_account_id IS NULL) payroll_count,
   (SELECT coalesce(sum(amount),0) FROM payroll_payments WHERE organization_id=?1 AND campus_id=?2 AND financial_account_id IS NULL) payroll_amount`),
 current("SELECT data_json FROM person_historical_records WHERE organization_id=?1 AND campus_id=?2 AND record_type='staff_ledger'"),
 env.DB.prepare(`SELECT
   coalesce((SELECT sum(amount) FROM fee_payments WHERE organization_id=?1 AND campus_id=?2 AND status='posted' AND payment_date<=?3),0)
   +coalesce((SELECT sum(amount) FROM income_entries WHERE organization_id=?1 AND campus_id=?2 AND status='posted' AND income_date<=?3),0) posted_income,
   coalesce((SELECT amount FROM finance_opening_income WHERE organization_id=?1 AND campus_id=?2),0) historical_income,
   coalesce((SELECT coalesce(expense_adjustment_signed,expense_adjustment) FROM finance_opening_income WHERE organization_id=?1 AND campus_id=?2),0) expense_adjustment,
   (SELECT starting_balance_equity FROM finance_opening_income WHERE organization_id=?1 AND campus_id=?2) starting_balance_equity,
   coalesce((SELECT retained_earnings FROM finance_opening_income WHERE organization_id=?1 AND campus_id=?2),0) retained_earnings,
   coalesce((SELECT sum(amount) FROM fee_payments WHERE organization_id=?1 AND campus_id=?2 AND status='posted' AND payment_date<=?3),0)
   +coalesce((SELECT sum(amount) FROM income_entries WHERE organization_id=?1 AND campus_id=?2 AND status='posted' AND income_date<=?3),0)
   +coalesce((SELECT amount FROM finance_opening_income WHERE organization_id=?1 AND campus_id=?2),0) income,
   coalesce((SELECT sum(amount) FROM expenses WHERE organization_id=?1 AND campus_id=?2 AND status='posted' AND expense_date<=?3),0)
   +coalesce((SELECT sum(amount) FROM payroll_payments WHERE organization_id=?1 AND campus_id=?2 AND payment_date<=?3),0)
   +coalesce((SELECT coalesce(expense_adjustment_signed,expense_adjustment) FROM finance_opening_income WHERE organization_id=?1 AND campus_id=?2),0) expenses`).bind(a.organizationId,campusId,today).first<Record<string,any>>(),
 ]);
 const totals={feeCollections:0,otherIncome:0,expenses:0,payrollPaid:0};
 for(const f of flows){const n=Number(f.amount)||0;if(f.kind==='expense')totals.expenses+=n;else if(f.kind==='payroll')totals.payrollPaid+=n;else if(f.category==='Fee collections')totals.feeCollections+=n;else totals.otherIncome+=n;}
 const sum=(rs:Record<string,any>[])=>rs.reduce((n,r)=>n+Math.max(0,Number(r.balance)||0),0);
 const legacy=legacyStaff.map(r=>{try{return JSON.parse(r.data_json)}catch{return {}}});
 const legacyStaffAll=historicalStaffLedger.map(r=>{try{return JSON.parse(r.data_json)}catch{return {}}});
 const loanAdvanceEntries=legacyStaffAll.filter(d=>/(loan|advance)/i.test(String(d.transaction_type||'')));
 const moneyValue=(value:unknown)=>Number(String(value??'0').replaceAll(',',''))||0;
 const staffLoanAdvanceReceivable=loanAdvanceEntries.length?Math.max(0,loanAdvanceEntries.reduce((total,d)=>total+moneyValue(d.debit)-moneyValue(d.credit),0)):0;
 const cashAccounts=cashBalances.filter(row=>row.account_type==='cash'),bankAccounts=cashBalances.filter(row=>row.account_type==='bank');
 const primaryCashAccount=cashAccounts.find(row=>row.code==='CASH-SCHOOL')||(cashAccounts.length===1?cashAccounts[0]:null);
 const cashBalanceByType={cash:primaryCashAccount?Number(primaryCashAccount.balance)||0:null,bank:bankAccounts.reduce((total,row)=>total+(Number(row.balance)||0),0),cashAccountName:primaryCashAccount?String(primaryCashAccount.name):'',cashAccountCode:primaryCashAccount?String(primaryCashAccount.code):'',cashCutoffAccountId:primaryCashAccount?.campus_id===campusId?String(primaryCashAccount.id):'',cashCutoffAmount:Number(primaryCashAccount?.cutoff_cash_adjustment)||0,cashCutoffDate:String(primaryCashAccount?.cash_cutoff_date||'')};
 const staffMonths=new Map<string,{month:string;debit:number;credit:number}>();for(const d of legacy){const month=String(d.transaction_date||'').slice(0,7);if(!/^\d{4}-\d{2}$/.test(month))continue;const m=staffMonths.get(month)||{month,debit:0,credit:0};m.debit+=Number(String(d.debit||0).replaceAll(',',''))||0;m.credit+=Number(String(d.credit||0).replaceAll(',',''))||0;staffMonths.set(month,m);}
 const legacyAmount=(key:string)=>legacy.reduce((n,d)=>n+(Number(String(d[key]||'0').replaceAll(',',''))||0),0);
 const employeeSecurity=sum(employeeSecurityRows);
 const studentCreditBalances=receivables.reduce((n,r)=>n+Math.max(0,-Number(r.balance)||0),0),liabilities=sum(payables)+sum(credits)+studentCreditBalances+sum(security)+employeeSecurity;
 let partnerCapitalAccounts=0;
 try{
   const capital=await env.DB.prepare(`SELECT coalesce(sum(capital),0) capital FROM (
     SELECT p.id,p.opening_capital+coalesce(sum(CASE WHEN e.status='posted' THEN CASE WHEN e.entry_type IN ('contribution','profit_share') THEN e.amount ELSE -e.amount END ELSE 0 END),0) capital
     FROM finance_partners p LEFT JOIN finance_partner_entries e ON e.partner_id=p.id AND e.organization_id=p.organization_id AND e.campus_id=p.campus_id
     WHERE p.organization_id=?1 AND p.campus_id=?2 GROUP BY p.id
   )`).bind(a.organizationId,campusId).first<{capital:number}>();
   partnerCapitalAccounts=Number(capital?.capital)||0;
 }catch(error){if(!String(error).toLowerCase().includes('no such table'))throw error;}
 const equityCutoffDate=String((await env.DB.prepare('SELECT cutoff_date FROM finance_opening_income WHERE organization_id=?1 AND campus_id=?2').bind(a.organizationId,campusId).first<{cutoff_date:string}>())?.cutoff_date||'');
 const retainedEarnings=Number(allTimeTotals?.retained_earnings)||0;
 const startingBalanceEquity=allTimeTotals?.starting_balance_equity==null?null:Number(allTimeTotals.starting_balance_equity);
 const equityAtCutoff=retainedEarnings+partnerCapitalAccounts+(startingBalanceEquity??0);
 const recordedAssets=summarizeRecordedAssets(sum(receivables),cashBalanceByType.bank,cashBalanceByType.cash,advances);
 return Response.json({from,to,today,campusId,campusName:a.campuses.find(c=>c.id===campusId)?.name||'Selected campus',campuses:a.activeCampusId?a.campuses.filter(c=>c.id===campusId):a.campuses,allowAllCampuses:a.organizationWide&&!a.activeCampusId,canSetOpeningIncome:a.organizationWide&&a.permissions.has('settings.edit')&&a.permissions.has('finance.accounts'),totals,allTimeTotals:{income:Number(allTimeTotals?.income)||0,postedIncome:Number(allTimeTotals?.posted_income)||0,historicalIncome:Number(allTimeTotals?.historical_income)||0,historicalIncomeCutoff:equityCutoffDate,expenses:Number(allTimeTotals?.expenses)||0,postedExpenses:Number(allTimeTotals?.expenses)-Number(allTimeTotals?.expense_adjustment||0)||0,expenseAdjustment:Number(allTimeTotals?.expense_adjustment)||0,retainedEarnings,startingBalanceEquity,capitalAccounts:partnerCapitalAccounts,equity:equityAtCutoff,equityCutoffDate},flows,position:{...recordedAssets,receivables:sum(receivables),studentsOwing:receivables.filter(r=>Number(r.balance)>0).length,payrollPayable:sum(payables),staffAdvances:sum(advances),staffLoanAdvanceReceivable,feeCredits:sum(credits),studentCreditBalances,security:sum(security),employeeSecurity,liabilities},cashBalances:cashBalanceByType,cashCoverage:unallocatedCash[0]||{},closings,positionCharts:{receivables:receivables.map(r=>Number(r.balance)).filter(n=>n>0).sort((a,b)=>b-a).slice(0,8),payroll:payables.map(r=>Number(r.balance)).filter(n=>n>0).sort((a,b)=>b-a).slice(0,8)},imported:{feeMonths:legacyMonths,staffMonths:[...staffMonths.values()].sort((a,b)=>a.month.localeCompare(b.month)),fees:legacyFees[0],staff:{entries:legacy.length,debit:legacyAmount('debit'),credit:legacyAmount('credit')}},coverage:'Cash and bank are calculated from opening balances plus account-linked receipts, other income and transfer-in amounts, less account-linked expenses, salary payments and transfer-out amounts. Historical income and expense reconciliation adjustments at cutoff affect their respective all-time cards only; they do not alter cash/bank, student receivables or selected-period cash activity. Equity shown on the Home card is the opening equity snapshot at the configured cutoff: partner capital, starting-balance equity, and retained earnings. Current receivables include opening balances; historical closing balances are not added again. Liabilities show recorded HAZA obligations only; supplier payables are not included.'},{headers:{'cache-control':'private, no-store'}});
}
