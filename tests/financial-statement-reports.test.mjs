import test from 'node:test';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {setup,read,load} from './support/assessment-fixture.mjs';

const {financialReports,financialBudgetHeadsSql}=load(read('lib/financial-statement-reports.ts'));

test('financial books use the selected campus, voucher status, date range and recorded monthly budgets', async t=>{
  const {sql,env}=setup();t.after(()=>sql.close());
  // These tables / fields are installed lazily by existing finance routes in older schools.
  sql.exec(`CREATE TABLE IF NOT EXISTS finance_opening_income(organization_id,campus_id,cutoff_date,starting_balance_equity,retained_earnings);
    CREATE TABLE IF NOT EXISTS finance_cash_cutoff(organization_id,campus_id,account_id,amount,cutoff_date);`);
  for(const [table,column] of [['staff_advance_recoveries','financial_account_id TEXT'],['student_historical_ledger_entries','deleted_at INTEGER']]){
    if(!sql.prepare('PRAGMA table_info('+table+')').all().some(x=>x.name===column.split(' ')[0]))sql.exec('ALTER TABLE '+table+' ADD COLUMN '+column);
  }
  sql.exec(`UPDATE campuses SET is_main=1 WHERE id='campus';
    INSERT INTO financial_accounts(id,organization_id,name,code,account_type,opening_balance,created_by)
      VALUES('cash','org','Cash','C','cash',100,'teacher');
    INSERT INTO financial_accounts(id,organization_id,campus_id,name,code,account_type,opening_balance,created_by)
      VALUES('bank','org','campus','Bank','B','bank',0,'teacher');
    INSERT INTO fee_payments(id,organization_id,campus_id,invoice_id,student_id,receipt_number,amount,payment_date,status,received_by,financial_account_id)
      VALUES('old','org','campus','invoice','student','OLD',10,'2026-09-30','posted','teacher','cash'),
      ('fee','org','campus','invoice','student','FEE',90,'2026-10-10','posted','teacher','cash'),
      ('void','org','campus','invoice','student','VOID',10000,'2026-10-11','void','teacher','cash'),
      ('other-campus','org','campus2','invoice2','peer','OTHER',30,'2026-10-12','posted','teacher','cash');
    INSERT INTO expense_categories(id,organization_id,code,name,created_by) VALUES('rent','org','RENT','Rent','teacher');
    INSERT INTO expenses(id,organization_id,campus_id,category_id,expense_date,amount,payee,description,payment_method,status,created_by,financial_account_id)
      VALUES('expense','org','campus','rent','2026-10-17',40,'Lessor','Rent','cash','posted','teacher','cash');
    INSERT INTO bank_deposit_transfers(id,organization_id,campus_id,source_account_id,target_account_id,amount,deposit_date,reference_number,status,created_by)
      VALUES('transfer','org','campus','cash','bank',9,'2026-10-14','DEP-1','posted','teacher');
    INSERT INTO finance_cash_cutoff(organization_id,campus_id,account_id,cutoff_date,amount)
      VALUES('org','campus','cash','2026-10-15',-3);
    INSERT INTO finance_report_budgets(organization_id,campus_id,budget_month,head_key,amount,updated_by)
      VALUES('org','campus','2026-10','expense-category:rent',45,'teacher'),
      ('org','campus','2026-10','payroll.paid',0,'teacher');
    INSERT INTO finance_partners(id,organization_id,campus_id,name,opening_capital,created_by)
      VALUES('partner','org','campus','Example Partner',53,'teacher');
    INSERT INTO finance_partner_entries(id,organization_id,campus_id,partner_id,entry_type,entry_date,amount,description,status,created_by)
      VALUES('drawing','org','campus','partner','drawing','2026-09-28',5,'Prior drawing','posted','teacher'),
      ('contribution','org','campus','partner','contribution','2026-10-17',20,'Contribution','posted','teacher'),
      ('voidentry','org','campus','partner','loss_share','2026-10-18',100,'Void entry','void','teacher');`);
  const select=async(key,campus='campus',from='2026-10-01')=>{
    const definition=financialReports.find(x=>x.key===key);
    return (await env.DB.prepare(definition.sql).bind('org',campus,from,'2026-10-31').all()).results;
  };
  for(const r of financialReports){
    assert.equal((await select(r.key,'foreign')).length,0,r.key);
    assert.ok((await select(r.key,'')).length>0,r.key);
  }
  assert.ok((await env.DB.prepare(financialBudgetHeadsSql).bind('org','campus').all()).results.some(x=>x.key==='expense-category:rent'));
  const profit=rows=>rows.find(r=>r.kind==='Result').actual;
  assert.equal(profit(await select('financial.profitloss')),50);
  assert.equal(profit(await select('financial.profitloss','campus2')),30);
  const budget=await select('financial.budget');
  assert.equal(budget.find(r=>r.account==='Rent').favorable_variance,5);
  assert.equal(budget.find(r=>r.account==='Salary payments').budget,0);
  assert.equal(budget.find(r=>r.account==='Fee collections').budget,null);
  assert.equal((await select('financial.budget','campus','2026-10-02')).find(r=>r.account==='Rent').budget,null);
  assert.equal((await select('financial.monthlybook'))[0].transfers,9);
  assert.equal((await select('financial.cashbank')).filter(r=>r.source==='Account transfer').length,2);
  const cash=(await select('financial.ledgersummary')).find(r=>r.kind==='Cash');
  assert.deepEqual([cash.opening,cash.closing],[110,148]);
  assert.equal((await select('financial.ledgersummary','campus2')).find(r=>r.kind==='Cash').opening,0);
  assert.equal((await select('capital.list'))[0].opening,48);
  assert.equal((await select('capital.ledger'))[0].balance,68);
  assert.equal((await select('financial.ledger')).reduce((n,r)=>n+r.debit-r.credit,0),0);
  assert.equal((await select('financial.vouchers')).length,3);
  sql.exec(`INSERT INTO income_categories(id,organization_id,code,name,created_by)
      VALUES('sale','org','asset_sale','Asset sale','teacher'),('borrowing','org','migrated42','Loan Taken','teacher');
    INSERT INTO income_entries(id,organization_id,campus_id,financial_account_id,income_date,income_type,amount,received_from,description,payment_method,status,created_by)
      VALUES('sale-entry','org','campus','cash','2026-10-10','asset_sale',90,'Buyer','Sale','cash','posted','teacher'),
            ('borrowing-entry','org','campus','cash','2026-10-10','migrated42',50,'Lender','Borrowing','cash','posted','teacher');
    INSERT INTO expense_categories(id,organization_id,code,name,created_by) VALUES('asset','org','fixed-asset-purchase','Equipment','teacher');
    INSERT INTO expenses(id,organization_id,campus_id,category_id,expense_date,amount,payee,description,payment_method,status,created_by,financial_account_id)
      VALUES('buy','org','campus','asset','2026-10-15',100,'Vendor','Equipment','cash','posted','teacher','cash');
    INSERT INTO operation_records(id,organization_id,campus_id,category,title,amount,details_json,created_by) VALUES
      ('asset1','org','campus','assets','Projector',100,'{"assetEvent":"register","effectiveOn":"2020-01-01"}','teacher'),
      ('dep','org','campus','assets','Projector depreciation',20,'{"assetEvent":"depreciation","assetId":"asset1","effectiveOn":"2021-01-01"}','teacher'),
      ('schoolasset','org',NULL,'assets','School asset',15,'{"assetEvent":"register","effectiveOn":"2020-01-01"}','teacher'),
      ('disposed','org','campus','assets','Disposed item',1000,'{"assetEvent":"register","effectiveOn":"2020-01-01"}','teacher'),
      ('dispose','org','campus','assets','Disposed',500,'{"assetEvent":"disposal","assetId":"disposed","effectiveOn":"2022-05-01"}','teacher');`);
  const after=(await select('financial.monthlybook'))[0];
  assert.deepEqual([after.nonoperating_in,after.nonoperating_out,after.result],[140,100,50]);
  assert.equal(profit(await select('financial.profitloss')),50);
  assert.equal((await select('financial.vouchers')).length,6);
  assert.ok(!(await select('financial.budget')).some(x=>['Asset sale','Loan Taken','Equipment'].includes(x.account)));
  const position=await select('financial.balance');
  assert.equal(position.find(x=>x.account==='Registered fixed assets at cost').amount,100);
  assert.equal(position.find(x=>x.account.startsWith('Accumulated depreciation')).amount,-20);
  assert.equal((await select('financial.balance','')).find(x=>x.campus==='School-wide'&&x.account==='Registered fixed assets at cost').amount,15);
});


test('financial reports and budget selectors fit the production compound SELECT limit',()=>{
  const queries=[...financialReports,{key:'budget heads',sql:financialBudgetHeadsSql}].map(({key,sql})=>({key,sql}));
  execFileSync('python',['tests/fixtures/financial-report-limits.py'],{input:JSON.stringify(queries),cwd:new URL('..',import.meta.url)});
});
