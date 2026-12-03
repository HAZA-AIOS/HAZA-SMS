type FinancialColumn={key:string;label:string;type?:"money"|"date"|"status"};
type FinancialReport={
  key:string;category:string;title:string;description:string;icon:string;permission:string;
  snapshot?:boolean; columns:FinancialColumn[];sql:string;
};
const col=(key:string,label:string,type?:FinancialColumn["type"]):FinancialColumn=>({key,label,type});
const money=(key:string,label:string)=>col(key,label,"money");
const campus=col("campus","Campus"),head=col("account","Account head"),kind=col("kind","Account type");
const month=col("month","Month"),date=col("date","Date","date"),voucher=col("reference","Voucher / reference");
const debit=money("debit","Debit"),credit=money("credit","Credit"),opening=money("opening","Opening balance"),closing=money("closing","Closing balance");
const scope="WITH scope AS (SELECT id,name,is_main FROM campuses WHERE organization_id=?1 AND (?2='' OR id=?2))";
const books="Financial Statements",capital="Capital Accounts";
// Use the configured category code or exact category name. A free-text voucher description
// cannot determine whether a payment is loan principal, interest, or an operating expense.
const normalized=(field:string)=>`lower(replace(replace(trim(${field}),'-','_'),' ','_'))`;
const categoryKind=(code:string,name:string,side:"Income"|"Expense")=>{
  const asset=side==="Income"?"'asset_sale','fixed_asset_sale','sale_of_fixed_assets'":"'asset_purchase','fixed_asset_purchase','purchase_of_fixed_assets'";
  const financing=side==="Income"
    ?"'loan_taken','loan_received','loan_proceeds','loan_principal_received','capital_contribution','partner_contribution','capital_injection','capital_introduced','owner_investment'"
    :"'loan_principal_repayment','loan_principal_payment','principal_repayment','capital_withdrawal','partner_drawing','partner_drawings','owner_drawing','owner_drawings','capital_repayment'";
  const either=(list:string)=>`(${normalized(code)} IN (${list}) OR ${normalized(name)} IN (${list}))`;
  return `CASE WHEN ${either(asset)} THEN 'Investing' WHEN ${either(financing)} THEN 'Financing' ELSE '${side}' END`;
};
const operatingHeadTables=` , fixed_heads(key,name,category) AS (VALUES
  ('fees.collected','Fee collections','Income'),('payroll.paid','Salary payments','Expense')),
  income_heads(key,name,category) AS MATERIALIZED (SELECT 'income-category:'||x.code,x.name,${categoryKind('x.code','x.name','Income')} FROM income_categories x WHERE x.organization_id=?1
  UNION ALL SELECT DISTINCT 'income-category:'||i.income_type,i.income_type,${categoryKind('i.income_type','i.income_type','Income')}
    FROM income_entries i JOIN scope c ON c.id=i.campus_id
    WHERE i.organization_id=?1 AND i.status='posted' AND NOT EXISTS(SELECT 1 FROM income_categories x WHERE x.organization_id=?1 AND x.code=i.income_type)
  ), operating_heads(key,name,category) AS MATERIALIZED (
    SELECT * FROM fixed_heads UNION ALL SELECT * FROM income_heads
    UNION ALL SELECT 'expense-category:'||x.id,x.name,${categoryKind('x.code','x.name','Expense')} FROM expense_categories x WHERE x.organization_id=?1)`;
export const financialBudgetHeadsSql=scope+operatingHeadTables+" SELECT key,name,category FROM operating_heads WHERE category IN ('Income','Expense')";
const report=(key:string,title:string,description:string,columns:FinancialColumn[],sql:string,category=books,snapshot=false):FinancialReport=>({
  key,title,description,columns,sql,category,snapshot,icon:category===capital?"🏦":"📊",permission:category===capital?"finance.accounts":"finance.reports",
});

// One row per source voucher. Allocations, other income, expenses and salary payments use the
// recorded voucher amounts. Cash-basis operating results exclude investing and financing heads.
const eventColumns="(campus_id,date,id,reference,source,description,amount,debit_head,credit_head)";
const events=scope+operatingHeadTables+`, school_transactions${eventColumns} AS MATERIALIZED (
  SELECT c.id,p.payment_date,'fee:'||p.id,coalesce(nullif(p.receipt_number,''),p.reference_number,p.id),
    'Fee receipt',p.notes,p.amount,'account:'||coalesce(p.financial_account_id,''),'fees.collected'
    FROM fee_payments p JOIN scope c ON c.id=p.campus_id WHERE p.organization_id=?1 AND p.status='posted'
  UNION ALL SELECT c.id,i.income_date,'income:'||i.id,coalesce(nullif(i.reference_number,''),i.id),'Income receipt',i.description,
    i.amount,'account:'||coalesce(i.financial_account_id,''),'income-category:'||i.income_type
    FROM income_entries i JOIN scope c ON c.id=i.campus_id WHERE i.organization_id=?1 AND i.status='posted'
  UNION ALL SELECT c.id,e.expense_date,'expense:'||e.id,coalesce(nullif(e.reference_number,''),e.id),'Expense payment',e.description,
    e.amount,'expense-category:'||e.category_id,'account:'||coalesce(e.financial_account_id,'')
    FROM expenses e JOIN scope c ON c.id=e.campus_id WHERE e.organization_id=?1 AND e.status='posted'
  ), other_transactions${eventColumns} AS MATERIALIZED (
  SELECT c.id,p.payment_date,'salary:'||p.id,coalesce(nullif(p.reference_no,''),p.id),'Salary payment',p.notes,
    p.amount,'payroll.paid','account:'||coalesce(p.financial_account_id,'')
    FROM payroll_payments p JOIN scope c ON c.id=p.campus_id WHERE p.organization_id=?1
  UNION ALL SELECT c.id,t.deposit_date,'transfer:'||t.id,coalesce(nullif(t.reference_number,''),t.id),'Account transfer',t.notes,
    t.amount,'account:'||t.target_account_id,'account:'||t.source_account_id
    FROM bank_deposit_transfers t JOIN scope c ON c.id=t.campus_id WHERE t.organization_id=?1 AND t.status='posted'
  UNION ALL SELECT c.id,r.recovered_on,'recovery:'||r.id,r.id,'Staff advance recovery',r.notes,
    r.amount,'account:'||r.financial_account_id,'advances.recovered'
    FROM staff_advance_recoveries r JOIN staff_advances a ON a.id=r.advance_id AND a.organization_id=r.organization_id
    JOIN scope c ON c.id=a.campus_id WHERE r.organization_id=?1 AND r.financial_account_id IS NOT NULL
), events${eventColumns} AS MATERIALIZED (
  SELECT * FROM school_transactions UNION ALL SELECT * FROM other_transactions
), settlement_heads(key,name,category) AS (VALUES
  ('account:','Unassigned settlement account','Unassigned'),('advances.recovered','Staff advance recoveries','Receivable')
), heads(key,name,category) AS MATERIALIZED (
  SELECT * FROM operating_heads
  UNION ALL SELECT 'account:'||a.id,a.name,CASE a.account_type WHEN 'cash' THEN 'Cash' WHEN 'bank' THEN 'Bank' ELSE 'Settlement' END
    FROM financial_accounts a WHERE a.organization_id=?1 AND (a.campus_id IS NULL OR EXISTS(SELECT 1 FROM scope c WHERE c.id=a.campus_id))
  UNION ALL SELECT * FROM settlement_heads
), postings AS (
  SELECT e.*,debit_head head,amount debit,0 credit FROM events e
  UNION ALL SELECT e.*,credit_head head,0 debit,amount credit FROM events e
), ledger AS (
  SELECT p.*,c.name campus,h.name account,h.category kind FROM postings p
    JOIN scope c ON c.id=p.campus_id LEFT JOIN heads h ON h.key=p.head
)`;
const flows=events+`, activity AS (
  SELECT campus_id,campus,head,account,kind,date,CASE kind WHEN 'Income' THEN credit-debit ELSE debit-credit END amount
  FROM ledger WHERE kind IN ('Income','Expense') AND date BETWEEN ?3 AND ?4
)`;
const period=" WHERE date BETWEEN ?3 AND ?4";
const movementColumns=[date,campus,voucher,col("source","Voucher type"),head,kind,col("description","Description"),debit,credit];
const transactions="SELECT date,campus,reference,source,account,kind,description,debit,credit FROM ledger";
const earnings=flows+`, income_expense AS (
  SELECT campus_id,campus,kind,account,head,sum(amount) actual FROM activity GROUP BY campus_id,kind,head,account
) SELECT campus,kind,account,actual FROM income_expense
UNION ALL SELECT campus,'Result','Net profit / (loss)',sum(CASE kind WHEN 'Income' THEN actual ELSE -actual END)
FROM income_expense GROUP BY campus_id,campus ORDER BY campus,kind,account`;
const partnerRows=scope+`, partners AS (
  SELECT p.*,c.name campus FROM finance_partners p JOIN scope c ON c.id=p.campus_id WHERE p.organization_id=?1
), entries AS (
  SELECT e.*,p.name partner,p.campus,p.opening_capital,CASE WHEN e.entry_type IN ('contribution','profit_share') THEN e.amount ELSE -e.amount END signed
    FROM finance_partner_entries e JOIN partners p ON p.id=e.partner_id AND p.campus_id=e.campus_id
    WHERE e.organization_id=?1 AND e.status='posted'
)`;
const capitalList=partnerRows+` SELECT p.campus,p.name partner,p.status,p.share_percent share,
  p.opening_capital+coalesce(sum(CASE WHEN e.entry_date<?3 THEN e.signed END),0) opening,
  coalesce(sum(CASE WHEN e.entry_date BETWEEN ?3 AND ?4 AND e.signed>0 THEN e.signed END),0) increases,
  coalesce(sum(CASE WHEN e.entry_date BETWEEN ?3 AND ?4 AND e.signed<0 THEN -e.signed END),0) decreases,
  p.opening_capital+coalesce(sum(e.signed),0) closing
FROM partners p LEFT JOIN entries e ON e.partner_id=p.id AND e.entry_date<=?4 GROUP BY p.id ORDER BY p.campus,p.name,p.id`;
const capitalLedger=partnerRows+`, book AS (
  SELECT e.*,opening_capital+sum(signed) OVER(PARTITION BY partner_id ORDER BY entry_date,created_at,id ROWS UNBOUNDED PRECEDING) balance FROM entries e WHERE entry_date<=?4
) SELECT campus,partner,entry_date date,entry_type,coalesce(nullif(reference,''),id) reference,description,
  max(0,-signed) debit,max(0,signed) credit,balance FROM book WHERE entry_date>=?3 ORDER BY campus,partner,date,created_at,id`;

// Starting amounts on financial_accounts have no effective date. The application treats them
// as opening balances, assigning a shared account's opening once, to the main campus.
const openingBalances=events+`, opening_items AS (
  SELECT c.id campus_id,'account:'||a.id head,NULL date,a.opening_balance amount
  FROM financial_accounts a JOIN scope c ON c.id=a.campus_id OR (a.campus_id IS NULL AND c.is_main=1)
  WHERE a.organization_id=?1 AND a.opening_balance<>0
  UNION ALL SELECT c.id,'account:'||f.account_id,f.cutoff_date,f.amount
    FROM finance_cash_cutoff f JOIN scope c ON c.id=f.campus_id JOIN financial_accounts a ON a.id=f.account_id AND a.organization_id=f.organization_id
    WHERE f.organization_id=?1 AND f.amount<>0
)`;
const ledgerSummary=openingBalances+`, activity AS (
  SELECT campus_id,head,CASE WHEN date<?3 THEN debit-credit ELSE 0 END opening,
    CASE WHEN date>=?3 THEN debit ELSE 0 END debit,CASE WHEN date>=?3 THEN credit ELSE 0 END credit,0 adjustment
    FROM ledger WHERE date<=?4
  UNION ALL SELECT campus_id,head,CASE WHEN date IS NULL OR date<?3 THEN amount ELSE 0 END,0,0,
    CASE WHEN date BETWEEN ?3 AND ?4 THEN amount ELSE 0 END FROM opening_items WHERE date IS NULL OR date<=?4
), balances AS (
  SELECT c.id campus_id,c.name campus,h.category kind,h.name account,x.head,
    sum(x.opening) opening,sum(x.debit) debit,sum(x.credit) credit,sum(x.adjustment) adjustment,
    sum(x.opening+x.debit-x.credit+x.adjustment) closing
  FROM activity x JOIN scope c ON c.id=x.campus_id LEFT JOIN heads h ON h.key=x.head GROUP BY c.id,x.head
)`;
const trial=ledgerSummary+` SELECT campus,kind,account,max(opening,0) opening_debit,max(-opening,0) opening_credit,
  debit,credit,adjustment,max(closing,0) closing_debit,max(-closing,0) closing_credit FROM balances ORDER BY campus,kind,account,head`;
const capitalPartner=col("partner","Partner / capital account");

// Receivables and payroll adjustments are maintained as present balances. Use a current
// snapshot instead of applying historical date filters to today's open balances.
const position=openingBalances+`, cash_facts AS (
  SELECT campus_id,head,debit-credit amount FROM ledger WHERE date<=date('now') AND kind IN ('Cash','Bank')
  UNION ALL SELECT campus_id,head,amount FROM opening_items WHERE date IS NULL OR date<=date('now')
), active_roster AS (
  SELECT DISTINCT e.campus_id,e.student_id FROM enrollments e JOIN scope c ON c.id=e.campus_id
  JOIN students s ON s.id=e.student_id AND s.organization_id=e.organization_id
  WHERE e.organization_id=?1 AND e.status='active' AND s.enrollment_status='active'
), legacy AS (
  SELECT h.campus_id,h.student_id,sum(h.debit-h.credit) net FROM student_historical_ledger_entries h
  JOIN scope c ON c.id=h.campus_id WHERE h.organization_id=?1 AND h.deleted_at IS NULL GROUP BY h.campus_id,h.student_id
), bills AS (
  SELECT i.campus_id,i.student_id,sum(i.balance_amount) due,max(i.invoice_number LIKE 'LEGACY-BALANCE-%') carried FROM fee_invoices i
  JOIN scope c ON c.id=i.campus_id WHERE i.organization_id=?1 AND i.status!='void' GROUP BY i.campus_id,i.student_id
), student_balances AS (
  SELECT r.campus_id,coalesce(b.due,0)+max(CASE WHEN r.campus_id=s.home_campus_id THEN s.opening_balance_due ELSE 0 END,
    CASE WHEN b.carried=1 THEN 0 ELSE coalesce(l.net,0) END) amount
  FROM active_roster r JOIN students s ON s.id=r.student_id AND s.organization_id=?1
  LEFT JOIN legacy l ON l.campus_id=r.campus_id AND l.student_id=r.student_id
  LEFT JOIN bills b ON b.campus_id=r.campus_id AND b.student_id=r.student_id
), asset_events AS (
  SELECT r.id,r.campus_id,r.amount,json_extract(r.details_json,'$.assetEvent') event,json_extract(r.details_json,'$.assetId') asset_id,
    json_extract(r.details_json,'$.effectiveOn') effective_on FROM operation_records r
  WHERE r.organization_id=?1 AND (?2='' OR r.campus_id=?2) AND r.category='assets' AND r.status!='cancelled'
    AND json_valid(r.details_json) AND json_extract(r.details_json,'$.effectiveOn') BETWEEN '0001-01-01' AND date('now')
), held_assets AS (
  SELECT a.campus_id,a.amount cost,(SELECT sum(d.amount) FROM asset_events d WHERE d.asset_id=a.id AND d.campus_id IS a.campus_id
    AND d.event='depreciation' AND d.effective_on>=a.effective_on) depreciation
  FROM asset_events a WHERE a.event='register' AND a.amount IS NOT NULL AND NOT EXISTS
    (SELECT 1 FROM asset_events sold WHERE sold.asset_id=a.id AND sold.campus_id IS a.campus_id AND sold.event='disposal' AND sold.effective_on>=a.effective_on)
), asset_components(campus_id,kind,account,amount) AS MATERIALIZED (
  SELECT x.campus_id,'Asset',h.name,sum(x.amount) FROM cash_facts x JOIN heads h ON h.key=x.head AND h.category IN ('Cash','Bank') GROUP BY x.campus_id,x.head
  UNION ALL SELECT campus_id,'Asset','Registered fixed assets at cost',sum(cost) FROM held_assets GROUP BY campus_id
  UNION ALL SELECT campus_id,'Asset','Accumulated depreciation · registered fixed assets',-sum(depreciation)
    FROM held_assets WHERE depreciation IS NOT NULL GROUP BY campus_id
  ), receivable_components(campus_id,kind,account,amount) AS MATERIALIZED (
  SELECT campus_id,'Asset','Student receivables',sum(max(amount,0)) FROM student_balances GROUP BY campus_id
  UNION ALL SELECT campus_id,'Liability','Student credit balances',sum(max(-amount,0)) FROM student_balances GROUP BY campus_id
  UNION ALL SELECT c.id,'Asset','Staff advances and loans',sum(a.outstanding_amount)
    FROM staff_advances a JOIN scope c ON c.id=a.campus_id WHERE a.organization_id=?1 AND a.status='active' GROUP BY c.id
  ), payable_components(campus_id,kind,account,amount) AS MATERIALIZED (
  SELECT c.id,'Liability','Salary payable',sum(max(0,i.net_salary-coalesce((SELECT sum(p.amount) FROM payroll_payments p
    WHERE p.organization_id=?1 AND p.campus_id=i.campus_id AND p.payroll_item_id=i.id),0)))
    FROM payroll_items i JOIN payroll_periods pp ON pp.id=i.payroll_period_id AND pp.organization_id=i.organization_id
    JOIN scope c ON c.id=i.campus_id WHERE i.organization_id=?1 AND pp.status IN ('approved','paid') GROUP BY c.id
  UNION ALL SELECT campus_id,'Liability','Unapplied fee credits',sum(amount) FROM student_fee_credit_transactions
    WHERE organization_id=?1 AND campus_id IN (SELECT id FROM scope) AND status='posted' GROUP BY campus_id
  UNION ALL SELECT campus_id,'Liability','Student security held',sum(amount) FROM student_security_deposit_transactions
    WHERE organization_id=?1 AND campus_id IN (SELECT id FROM scope) AND status='posted' GROUP BY campus_id
  UNION ALL SELECT campus_id,'Liability','Employee security payable',sum(outstanding_amount) FROM staff_deduction_balances
    WHERE organization_id=?1 AND campus_id IN (SELECT id FROM scope) AND status='active' AND lower(trim(title)) IN
    ('employee security','employee security deposit','your security deposit') GROUP BY campus_id
  ), equity_components(campus_id,kind,account,amount) AS MATERIALIZED (
  SELECT p.campus_id,'Equity','Partner capital · '||p.name,p.opening_capital+coalesce(sum(CASE WHEN e.entry_type
    IN ('contribution','profit_share') THEN e.amount ELSE -e.amount END),0) FROM finance_partners p JOIN scope c ON c.id=p.campus_id
    LEFT JOIN finance_partner_entries e ON e.organization_id=p.organization_id AND e.campus_id=p.campus_id AND e.partner_id=p.id AND e.status='posted' AND e.entry_date<=date('now')
    WHERE p.organization_id=?1 GROUP BY p.id
  UNION ALL SELECT campus_id,'Equity','Starting balance equity at cutoff',starting_balance_equity FROM finance_opening_income
    WHERE organization_id=?1 AND campus_id IN (SELECT id FROM scope) AND starting_balance_equity IS NOT NULL AND cutoff_date<=date('now')
  UNION ALL SELECT campus_id,'Equity','Retained earnings at cutoff',retained_earnings FROM finance_opening_income
    WHERE organization_id=?1 AND campus_id IN (SELECT id FROM scope) AND cutoff_date<=date('now')
), components(campus_id,kind,account,amount) AS MATERIALIZED (
 SELECT * FROM asset_components UNION ALL SELECT * FROM receivable_components
 UNION ALL SELECT * FROM payable_components UNION ALL SELECT * FROM equity_components
), lines AS (
 SELECT campus_id,kind,account,amount FROM components
 UNION ALL SELECT campus_id,kind,'Total recorded '||lower(kind),sum(amount) FROM components GROUP BY campus_id,kind
 UNION ALL SELECT campus_id,'Reconciliation','Recorded assets less recorded liabilities and equity',
   sum(CASE kind WHEN 'Asset' THEN amount ELSE -amount END) FROM components GROUP BY campus_id
) SELECT CASE WHEN lines.campus_id IS NULL THEN 'School-wide' ELSE c.name END campus,kind,account,amount FROM lines LEFT JOIN scope c ON c.id=lines.campus_id WHERE c.id IS NOT NULL OR (lines.campus_id IS NULL AND ?2='') ORDER BY campus,kind,account`;
const budget=flows+`, actuals AS (
  SELECT campus_id,substr(date,1,7) month,head,sum(amount) actual FROM activity GROUP BY campus_id,month,head
), budgets AS (
  SELECT b.campus_id,b.budget_month month,b.head_key head,b.amount FROM finance_report_budgets b JOIN scope c ON c.id=b.campus_id
  WHERE b.organization_id=?1 AND b.budget_month BETWEEN substr(?3,1,7) AND substr(?4,1,7)
), selected AS (
  SELECT campus_id,month,head FROM actuals UNION SELECT campus_id,month,head FROM budgets
), compared AS (
  SELECT c.name campus,s.month,s.head,h.name account,h.category kind,coalesce(a.actual,0) actual,
    CASE WHEN ?3<=s.month||'-01' AND ?4>=date(s.month||'-01','+1 month','-1 day') THEN b.amount END budget,
    CASE WHEN ?3>s.month||'-01' OR ?4<date(s.month||'-01','+1 month','-1 day') THEN 'Partial month'
         WHEN b.amount IS NULL THEN 'No budget recorded' ELSE 'Full month' END coverage
  FROM selected s JOIN scope c ON c.id=s.campus_id JOIN heads h ON h.key=s.head AND h.category IN ('Income','Expense')
    LEFT JOIN actuals a ON a.campus_id=s.campus_id AND a.month=s.month AND a.head=s.head
    LEFT JOIN budgets b ON b.campus_id=s.campus_id AND b.month=s.month AND b.head=s.head
) SELECT campus,month,kind,account,actual,budget,CASE kind WHEN 'Income' THEN actual-budget ELSE budget-actual END favorable_variance,coverage
  FROM compared ORDER BY campus,month,kind,account,head`;
const monthlyBook=events+` SELECT c.name campus,substr(e.date,1,7) month,
  sum(CASE WHEN source='Fee receipt' THEN amount ELSE 0 END) fee_receipts,
  sum(CASE WHEN source='Income receipt' AND ch.category='Income' THEN amount ELSE 0 END) other_income,
  sum(CASE WHEN source='Expense payment' AND dh.category='Expense' THEN amount ELSE 0 END) expenses,
  sum(CASE WHEN source='Salary payment' THEN amount ELSE 0 END) salary,
  sum(CASE WHEN source='Staff advance recovery' THEN amount ELSE 0 END) recoveries,
  sum(CASE WHEN source='Account transfer' THEN amount ELSE 0 END) transfers,
  sum(CASE WHEN ch.category IN ('Investing','Financing') THEN amount ELSE 0 END) nonoperating_in,
  sum(CASE WHEN dh.category IN ('Investing','Financing') THEN amount ELSE 0 END) nonoperating_out,
  sum(CASE WHEN ch.category='Income' THEN amount WHEN dh.category='Expense' THEN -amount ELSE 0 END) result
  FROM events e JOIN scope c ON c.id=e.campus_id LEFT JOIN heads ch ON ch.key=e.credit_head LEFT JOIN heads dh ON dh.key=e.debit_head
  WHERE e.date BETWEEN ?3 AND ?4 GROUP BY c.id,month ORDER BY month,campus,c.id`;
export const financialReports:FinancialReport[]=[
  report('financial.profitloss','Profit and Loss Statement','Cash-basis operating result. Explicit asset trades and financing principal are excluded. Capital gains, noncash depreciation and historical cutoff adjustments are outside this measure.',
    [campus,kind,head,money('actual','Amount')],earnings),
  report('financial.balance','Balance Sheet','Current recorded assets, liabilities and equity with a reconciliation difference. Fixed assets use recorded cost less dated depreciation through disposal. Assets without recorded cost and unrecorded obligations are excluded.',
    [campus,kind,head,money('amount','Recorded balance')],position,books,true),
  report('financial.trial','Trial Balance','Opening, debit and credit movements, cash cutoff adjustments and closing balances from recorded operational vouchers. Unassigned settlement accounts are identified.',
    [campus,kind,head,money('opening_debit','Opening debit'),money('opening_credit','Opening credit'),debit,credit,money('adjustment','Cash cutoff adjustment'),money('closing_debit','Closing debit'),money('closing_credit','Closing credit')],trial),
  report('financial.ledgersummary','General Ledger Summary','Account movements from recorded operational vouchers. A positive net balance is a debit. Cash cutoff adjustments are shown separately.',
    [campus,kind,head,opening,debit,credit,money('adjustment','Cash cutoff adjustment'),closing],
    ledgerSummary+' SELECT campus,kind,account,opening,debit,credit,adjustment,closing FROM balances ORDER BY campus,kind,account,head'),
  report('financial.ledger','General Ledger Transactions','Voucher-derived debit and credit lines for school operating activity and bank transfers.',
    movementColumns,events+' '+transactions+period+' ORDER BY date,campus,id,head'),
  report('financial.cashbank','Cash & Bank Transaction Report','Dated movements on assigned cash and bank accounts. Transfers show both account legs.',
    movementColumns,events+' '+transactions+period+" AND kind IN ('Cash','Bank') ORDER BY date,campus,id,head"),
  report('financial.vouchers','Print Collective Vouchers','Print selected payment, receipt, recovery and transfer vouchers together, as individual copies or a register.',
    [date,campus,voucher,col('source','Voucher type'),col('description','Description'),col('debit_account','Debit account'),col('credit_account','Credit account'),money('amount','Voucher amount')],
    events+` SELECT e.date,c.name campus,e.reference,e.source,e.description,d.name debit_account,k.name credit_account,e.amount
      FROM events e JOIN scope c ON c.id=e.campus_id LEFT JOIN heads d ON d.key=e.debit_head LEFT JOIN heads k ON k.key=e.credit_head
      WHERE e.date BETWEEN ?3 AND ?4 ORDER BY e.date,campus,e.id`),
  report('financial.budget','Profit and Loss Statement (Actual vs. Budget)','Monthly actuals against recorded campus budgets. Favorable variance is income above budget or expenses below budget. Compare full calendar months for a variance.',
    [campus,month,kind,head,money('actual','Actual'),money('budget','Recorded budget'),money('favorable_variance','Favorable variance'),col('coverage','Comparison')],budget),
  report('financial.monthlyheads','Monthly Account Head Summary','Monthly debits, credits and net debit movement by campus and account head.',
    [campus,month,kind,head,debit,credit,money('net','Net movement')],
    events+` SELECT campus,substr(date,1,7) month,kind,account,sum(debit) debit,sum(credit) credit,sum(debit-credit) net
      FROM ledger WHERE date BETWEEN ?3 AND ?4 GROUP BY campus_id,month,head ORDER BY month,campus,kind,account,head`),
  report('financial.monthlybook','Monthly Book 2.0','Monthly posted fee receipts, other income, expenses, salaries, recoveries and internal transfers. Investing and financing flows are shown separately from the cash-basis operating result.',
    [campus,month,money('fee_receipts','Fee receipts'),money('other_income','Other operating income'),money('expenses','Operating expenses'),money('salary','Salary payments'),money('recoveries','Account-linked recoveries'),money('transfers','Internal transfers'),money('nonoperating_in','Investing / financing receipts'),money('nonoperating_out','Investing / financing payments'),money('result','Operating result')],monthlyBook),
  report('capital.list','Capital Account List','Partner opening capital, increases, decreases and closing capital in the selected period.',
    [campus,capitalPartner,col('share','Share %'),col('status','Status','status'),opening,money('increases','Increases'),money('decreases','Decreases'),closing],capitalList,capital),
  report('capital.ledger','Capital Account Ledger','Individual posted contributions, drawings, profit and loss shares, with the running capital balance.',
    [date,campus,capitalPartner,col('entry_type','Entry type'),voucher,col('description','Description'),debit,credit,money('balance','Running capital')],capitalLedger,capital),
];
