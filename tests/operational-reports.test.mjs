import test from "node:test";
import assert from "node:assert/strict";
import {setup, load, read} from "./support/assessment-fixture.mjs";
import {operationalReports} from "../lib/operational-reports.ts";
import {statementSearchSQL} from "../lib/student-statement-search.ts";

test("school reports scope family balances, imported arrears and posted invoice discounts", async()=>{
  const t=setup(), db=t.sql;
  try {
    db.exec(`INSERT INTO families(id,organization_id,family_code,family_name) VALUES('fam','org','F1','Example family');
    INSERT INTO guardians(id,organization_id,family_id,first_name,primary_phone) VALUES('g1','org','fam','First','000'),('g2','org','fam','Second','000');
    INSERT INTO student_guardians(student_id,guardian_id,relationship,is_primary) VALUES('student','g1','guardian',1),('student','g2','guardian',0),('peer','g1','guardian',1);
    INSERT INTO students(id,organization_id,home_campus_id,admission_number,first_name,enrollment_status,opening_balance_due) VALUES('withdrawn','org','campus','W1','Former','withdrawn',999),('unlinked','org','campus2','S3','Unlinked','active',500);
    INSERT INTO enrollments(id,organization_id,student_id,academic_year_id,campus_id) VALUES('en3','org','unlinked','year','campus2');
    UPDATE students SET opening_balance_due=40 WHERE id='peer';
    INSERT INTO student_historical_ledger_entries(id,organization_id,campus_id,student_id,source_reference,transaction_date,transaction_type,description,debit,credit) VALUES('old','org','campus','student','old','2025-09-01','charge','Legacy',300,0),('peer-old','org','campus','peer','peer-old','2025-09-01','charge','Legacy',100,0);
    INSERT INTO fee_invoices(id,organization_id,campus_id,academic_year_id,student_id,fee_assignment_id,invoice_number,billing_month,issued_on,due_on,total_amount,paid_amount,balance_amount,status,created_by)
    VALUES('carry','org','campus','year','student','a','LEGACY-BALANCE-1','2025-09','2026-09-01','2026-09-10',300,10,290,'partial','teacher'),
    ('bill','org','campus','year','student','a','INV1','2026-09','2026-09-01','2026-09-10',200,50,150,'partial','teacher'),
    ('void','org','campus','year','student','a','VOID1','2026-10','2026-09-01','2026-09-10',200,0,200,'void','teacher');
    INSERT INTO fee_concessions(id,organization_id,campus_id,academic_year_id,student_id,name,concession_type,value,starts_on,reason,status,requested_by)
    VALUES('award','org','campus','year','student','Merit','percentage',10,'2026-09-01','Merit','approved','teacher');
    INSERT INTO fee_invoice_concessions(id,organization_id,invoice_id,concession_id,description,applied_amount) VALUES('x','org','bill','award','Merit',25),('y','org','void','award','Merit',40);`);
    const run=(key,campus='campus',org='org')=>{
      const def=operationalReports.find(r=>r.key===key);
      const sql=db.prepare(def.sql);
      return sql.all(def.snapshot?{'1':org,'2':campus}:{'1':org,'2':campus,'3':'2026-09-01','4':'2026-09-30'});
    };
    for(const report of operationalReports) {
      assert.ok(Array.isArray(run(report.key)));
      assert.equal(run(report.key,'','other').length,0);
    }
    assert.equal(run('academics.families').length,2);
    assert.equal(run('academics.withdrawn')[0].withdrawn,null);
    assert.equal(run('fees.familydues').length,1);
    assert.equal(run('fees.familydues')[0].students,2);
    assert.equal(run('fees.familydues')[0].balance,540);
    assert.equal(run('fees.familydues','campus2')[0].balance,500);
    assert.equal(run('fees.monthlybilling')[0].net,200);
    assert.equal(run('fees.monthlybilling')[0].invoices,1);
    assert.equal(run('fees.concessions')[0].amount,25);
    assert.equal(run('fees.concessions').length,1);
    assert.equal(db.prepare(statementSearchSQL).all({'1':'org','2':'campus','3':'W1','4':0})[0].id,'withdrawn');
    assert.equal(db.prepare(statementSearchSQL).all({'1':'org','2':'campus2','3':'W1','4':0}).length,0);
    const print=load(read('lib/student-report-print.ts'),{'./institution-profile':load(read('lib/institution-profile.ts'))});
    const html=print.studentReportPrint({student_name:'A & B',school_name:'Example',school_email:'example@test.invalid',campus_details:'{"useSchoolContact":false,"email":"campus@test.invalid"}'},'campus','Student Fee Statement',[['Balance','PKR 0']],'<p>Example transaction</p>');
    assert.match(html,/A &amp; B/);assert.match(html,/campus@test.invalid/);assert.doesNotMatch(html,/example@test.invalid/);
    assert.ok(html.indexOf('aria-label="Statement totals"') < html.indexOf('<h2>Student Fee Statement</h2>'));
    assert.match(html,/counter\(pages\)/);
  } finally {db.close();}
});
