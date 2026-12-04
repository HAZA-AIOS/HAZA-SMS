import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (file) => readFile(new URL(`../${file}`, import.meta.url), "utf8");

test("payroll approval rejects an empty generated payroll", async () => {
  const source = await read("app/api/payroll/route.ts");
  assert.match(source, /SELECT count\(\*\) count FROM payroll_items/);
  assert.match(
    source,
    /Generate payroll for at least one staff member before approval/,
  );
});

test("components have structured management and editable status", async () => {
  const [panel, api] = await Promise.all([
    read("app/PayrollPanel.tsx"),
    read("app/api/payroll/route.ts"),
  ]);
  assert.match(panel, /Configured components/);
  assert.match(panel, /Edit salary component/);
  assert.match(panel, /toggle_component/);
  assert.match(
    api,
    /action === "update_component" \|\| action === "toggle_component"/,
  );
});

test("salary assignment uses the locked basic salary from staff financial data", async () => {
  const [panel, api, page] = await Promise.all([
    read("app/PayrollPanel.tsx"),
    read("app/api/payroll/route.ts"),
    read("app/page.tsx"),
  ]);
  assert.match(panel, /salaryStaffId/);
  assert.match(panel, /value=\{salaryStaff \? profileBaseSalary : ""\}/);
  assert.match(panel, /readOnly/);
  assert.match(panel, /Loaded from Staff → Financial Data and locked here/);
  assert.match(panel, /data\.staff\.find/);
  assert.match(panel, /Number\(staff\?\.base_salary\) \|\| 0/);
  assert.match(
    panel,
    /setSalaryBaseSalary\(Number\(b\.selectedStaffBaseSalary\) \|\| 0\)/,
  );
  assert.match(api, /SELECT id,campus_id,base_salary FROM staff/);
  assert.match(
    api,
    /SELECT base_salary FROM staff WHERE id=\?1 AND organization_id=\?2/,
  );
  assert.match(
    api,
    /selectedStaffBaseSalary: selectedStaffFinancial\?\.base_salary \?\? null/,
  );
  assert.match(api, /const base = payBasis === "hourly" \? Number\(b\?\.baseSalary\) : Number\(staff\?\.base_salary\)/);
  assert.doesNotMatch(api, /base = Number\(b\?\.baseSalary\)/);
  assert.match(page, /campus_id,base_salary FROM staff/);
});

test("salary profiles use a list with complete audited CRUD controls", async () => {
  const [panel, api, styles] = await Promise.all([
    read("app/PayrollPanel.tsx"),
    read("app/api/payroll/route.ts"),
    read("app/globals.css"),
  ]);
  assert.match(panel, /className="salary-profile-register"/);
  assert.match(panel, /className=\{\x60salary-profile-form/);
  assert.match(panel, /<table>/);
  assert.doesNotMatch(panel, /className="salary-cards"/);
  assert.match(panel, /View salary profile/);
  assert.match(panel, /Edit salary profile/);
  assert.match(panel, /Archive salary profile/);
  assert.match(panel, /action: "archive_salary"/);
  assert.match(api, /action === "update_salary"/);
  assert.match(api, /action === "archive_salary"/);
  assert.match(api, /payroll\.salary\.update/);
  assert.match(api, /payroll\.salary\.archive/);
  assert.match(styles, /\.salary-crud-actions[\s\S]*?justify-content: center/);
  assert.match(
    styles,
    /\.salary-layout\s*\{[\s\S]*?grid-template-columns: minmax\(0, 1fr\)/,
  );
});

test("empty approved periods expose recovery and generated payslips are printable", async () => {
  const [panel, route] = await Promise.all([
    read("app/PayrollPanel.tsx"),
    read("app/api/payroll/payslips/[id]/route.ts"),
  ]);
  assert.match(panel, /Reopen payroll and generate/);
  assert.match(panel, /No payslips generated/);
  assert.match(panel, /View or print payslip/);
  assert.match(route, /authorize\("payroll.view"\)/);
  assert.match(route, /i\.organization_id=\?2/);
  assert.match(route, /renderFinancialDocument\(auth,"payslip"/);
  assert.match(await read("lib/report-layout.ts"), /Print \/ Save PDF/);
});

test("payroll workspace provides tabbed balances, payments, advances and deductions", async () => {
  const [panel, ledgerApi, payrollApi, migration, backup, cleanup] =
    await Promise.all([
      read("app/PayrollPanel.tsx"),
      read("app/api/payroll/ledgers/route.ts"),
      read("app/api/payroll/route.ts"),
      read("drizzle/0058_payroll_ledgers_advances.sql"),
      read("app/api/security/backups/route.ts"),
      read("app/api/security/data-cleanup/route.ts"),
    ]);
  for (const label of [
    "Balance Register",
    "Create Payslips",
    "Payslip Payments",
    "Loans & Advances",
    "Deduction Payables",
  ])
    assert.match(panel, new RegExp(label.replace("&", "&")));
  assert.match(ledgerApi, /authorize\("payroll\.view"\)/);
  assert.match(ledgerApi, /authorize\("payroll\.configure"\)/);
  assert.match(ledgerApi, /requireSameOrigin/);
  for (const action of [
    "record_payment",
    "create_advance",
    "recover_advance",
    "create_deduction",
    "pay_deduction",
  ])
    assert.match(ledgerApi, new RegExp(action));
  assert.match(panel, /balanceStaffId/);
  assert.match(panel, /Search or select a staff member to review salary dues and payments/);
  assert.match(panel, /openPayment\(v\)/);
  assert.match(panel, /TMSPR\$\{staffCode\}\$\{month\}\$\{year\}\$\{time\}/);
  assert.match(panel, /Reference is generated automatically/);
  assert.match(ledgerApi, /max\(x\.payment_date\) last_payment_date/);
  assert.match(panel, /Create payslips collectively/);
  assert.match(panel, /Collective · All payroll staff/);
  assert.match(panel, /submitCollective/);
  assert.doesNotMatch(panel, /<h3>Create payroll period<\/h3>/);
  assert.match(panel, /collectiveStaff\.map/);
  assert.match(panel, /campusId: collectiveCampusId/);
  assert.match(payrollApi, /\(\?3='' OR a\.campus_id=\?3\)/);
  for (const table of [
    "payroll_payments",
    "staff_advances",
    "staff_advance_recoveries",
    "staff_deduction_balances",
    "staff_deduction_payments",
  ]) {
    assert.match(migration, new RegExp("CREATE TABLE `" + table + "`"));
    assert.match(backup, new RegExp(table));
    assert.match(cleanup, new RegExp(table));
  }
});
