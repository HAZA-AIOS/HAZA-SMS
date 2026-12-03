import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("fees API exposes tenant-scoped update and safe removal operations", async () => {
  const route = await read("app/api/fees/route.ts");
  assert.match(route, /export async function PATCH/);
  assert.match(route, /export async function DELETE/);
  assert.match(route, /requireSameOrigin\(request\)/);
  assert.match(route, /requireCampusAccess\(auth, campusId, permission\)/);
  assert.match(route, /organization_id=\?\d+/);
  assert.match(route, /finance\.\$\{entity\}\.update/);
  assert.match(route, /INSERT INTO audit_logs/);
});

test("financial history uses archive, void and reversal instead of unsafe deletion", async () => {
  const route = await read("app/api/fees/route.ts");
  assert.match(route, /outcome = "archived"/);
  assert.match(route, /status='void'/);
  assert.match(route, /status='reversed'/);
  assert.match(
    route,
    /A paid invoice cannot be voided\. Reverse its payments first\./,
  );
  assert.match(
    route,
    /UPDATE fee_invoices SET paid_amount=\?1,balance_amount=\?2,status=\?3/,
  );
});

test("fee workspace provides CRUD actions, popup editing and active-only selectors", async () => {
  const panel = await read("app/FeesPanel.tsx");
  const css = await read("app/globals.css");
  assert.match(panel, /function CrudActions/);
  assert.match(panel, /function FeeEditor/);
  assert.match(panel, /fee-modal-overlay/);
  assert.match(panel, /category: "fee category"/);
  assert.match(panel, /<h2>Edit \{labels\[entity\]\}<\/h2>/);
  assert.match(panel, /Reverse this payment/);
  assert.match(panel, /Void this invoice/);
  assert.match(panel, /Expense categories/);
  assert.match(panel, /Pay from account/);
  assert.match(panel, /filter\(\(v\) => v\.status === "active"\)/);
  assert.match(css, /\.fee-edit-modal/);
  assert.match(css, /\.fee-crud-actions/);
});

test("fee category creation restores archived codes and reports active conflicts accurately", async () => {
  const route = await read("app/api/fees/route.ts");
  assert.match(
    route,
    /SELECT id,name,status FROM fee_categories WHERE organization_id=\?1 AND code=\?2/,
  );
  assert.match(route, /fee\.category\.restore/);
  assert.match(route, /status='active',updated_at=unixepoch\(\)\*1000/);
  assert.match(route, /Edit that category instead of creating a duplicate/);
  assert.doesNotMatch(route, /That fee category code already exists\./);
});

test("fee category codes cannot be confused with PKR amounts", async () => {
  const route = await read("app/api/fees/route.ts");
  const panel = await read("app/FeesPanel.tsx");
  assert.match(route, /\^\[A-Z\]\[A-Z0-9-\]\{1,29\}\$/);
  assert.match(route, /Enter the PKR amount later in Fee Structures/);
  assert.match(panel, /A category identifies the type of charge/);
  assert.match(panel, /Set its PKR amount later\s+under/);
  assert.match(panel, /Category code/);
  assert.match(panel, /Not an amount/);
  assert.match(panel, /pattern="\[A-Za-z\]\[A-Za-z0-9-\]\*"/);
});

test("invoice generation accepts browser-localized dates and reports each invalid field clearly", async () => {
  const route = await read("app/api/fees/route.ts");
  const panel = await read("app/FeesPanel.tsx");
  assert.match(route, /function normalizeMonth/);
  assert.match(route, /function normalizeDate/);
  assert.match(route, /Choose a valid billing month\./);
  assert.match(route, /Choose a valid invoice issue date\./);
  assert.match(route, /Choose a valid invoice due date\./);
  assert.match(route, /The due date cannot be earlier than the issue date\./);
  assert.doesNotMatch(
    route,
    /Enter a valid billing month, issue date and due date\./,
  );
  assert.match(panel, /defaultValue=\{defaultBillingMonth\}/);
  assert.match(panel, /defaultValue=\{defaultIssueDate\}/);
  assert.match(panel, /defaultValue=\{defaultDueDate\}/);
  assert.match(panel, /min=\{defaultIssueDate\}/);
});

test("billing months use readable month and year labels while preserving canonical values", async () => {
  const panel = await read("app/FeesPanel.tsx");
  assert.match(panel, /const billingMonthLabel/);
  assert.match(panel, /month: "long",\s*year: "numeric"/);
  assert.match(
    panel,
    /<select\s+name="billingMonth"\s+defaultValue=\{defaultBillingMonth\}/,
  );
  assert.match(panel, /\{month\.label\}/);
  assert.match(panel, /billingMonthLabel\(v\.billing_month\)/);
  assert.doesNotMatch(panel, /<input type="month" name="billingMonth"/);
});

test("fee enhancement sprint one provides a tenant-scoped balance register and smart family search", async () => {
  const route = await read("app/api/fees/route.ts");
  const panel = await read("app/FeesPanel.tsx");
  assert.match(route, /balanceRegister/);
  assert.match(route, /guardian_national_id/);
  assert.match(route, /family_name/);
  assert.match(route, /opening_balance_due\+coalesce/);
  assert.match(
    route,
    /i\.organization_id=s\.organization_id AND i\.campus_id=\?2/,
  );
  assert.match(route, /grade_name/);
  assert.match(route, /section_name/);
  assert.match(panel, /Student Balance Register/);
  assert.match(panel, /Student statements/);
  assert.match(panel, /title="View statement"[\s\S]*?aria-hidden="true">👁️<\/span>/);
  assert.doesNotMatch(panel, /📄 View full statement|filteredBalances\.slice\(0,\s*120\)/);
  assert.match(panel, /filteredBalances\.slice\(balanceStart, balanceStart \+ BALANCE_PAGE_SIZE\)/);
  assert.match(panel, /Admission no\., student, guardian, CNIC, phone, family/);
  assert.match(panel, /Grade · class · section/);
  assert.match(panel, /collectForStudent/);
});

test("student fee ledger and printable statement preserve campus permissions and audit printing", async () => {
  const route = await read("app/api/fees/route.ts");
  const statement = await read("app/api/fees/students/[id]/statement/route.ts");
  const panel = await read("app/FeesPanel.tsx");
  assert.match(route, /ledgerStudentId/);
  assert.match(route, /Student fee account not found in this campus/);
  assert.match(route, /fee_invoice_items/);
  assert.match(statement, /authorize\("fees\.print"\)/);
  assert.match(
    statement,
    /requireCampusAccess\(auth, campusId, "fees\.print"\)/,
  );
  assert.match(statement, /fee\.statement\.print/);
  assert.match(statement, /studentReportPrint/);
  assert.match(await read("lib/student-report-print.ts"), /api\/configuration\/branding/);
  assert.match(panel, /function StudentLedgerModal/);
  assert.match(panel, /Print complete statement/);
  assert.match(panel, /Print receipt/);
});

test("voucher generation auto-adds only monthly fees and explicitly selects scheduled charges", async () => {
  const route = await read("app/api/fees/route.ts");
  const panel = await read("app/FeesPanel.tsx");
  assert.match(route, /optionalCategoryIds/);
  assert.match(
    route,
    /voucherScope === "student"\s*&&\s*String\(assignment\.student_id\) === studentId/,
  );
  assert.match(route, /frequency === "monthly"/);
  assert.match(route, /!optionalCategoryIds\.includes/);
  assert.match(route, /frequency === "annual"/);
  assert.match(route, /frequency === "quarterly"/);
  assert.match(route, /inv\.status!='void'/);
  assert.doesNotMatch(route, /i\.mandatory=1 AND c\.status='active'/);
  assert.match(panel, /monthly\s+charges repeat automatically/);
  assert.match(panel, /Additional charges for this voucher run/);
  assert.match(panel, /Create fee vouchers/);
  assert.match(panel, /<VoucherStudentSearch/);
  assert.match(panel, /Charge once per academic year/);
  assert.match(panel, /Charge once for the student/);
  assert.match(panel, /Monthly fee/);
  assert.match(panel, /available as optional charges/);
});

test("voucher creation requires an explicit recipient scope and confirmation", async () => {
  const route = await read("app/api/fees/route.ts");
  const panel = await read("app/FeesPanel.tsx");
  assert.match(route, /voucherScope/);
  assert.match(route, /Select one student for this voucher/);
  assert.match(route, /Select at least one class or batch/);
  assert.match(route, /Confirm the campus-wide voucher action/);
  assert.match(route, /voucherScope === "class"\s*&&\s*classIds\.includes/);
  assert.match(route, /voucherScope === "campus"/);
  assert.match(route, /campuses: auth\.campuses/);
  assert.match(panel, /By campus/);
  assert.match(panel, /By student/);
  assert.match(panel, /By grade \/ class/);
  assert.match(panel, /Confirm campus-wide voucher creation/);
  assert.match(panel, /Recipient review/);
  assert.match(panel, /await dialogs\.confirm/);
  assert.match(panel, /className="fee-icon-action"/);
  assert.doesNotMatch(panel, /👁 Ledger/);
  assert.doesNotMatch(panel, /🖨 Statement/);
});

test("fee enhancement sprint two is persistent, controlled and voucher aware", async () => {
  const schema = await read("db/schema.ts"),
    migration = await read("drizzle/0049_fee_enhancement_sprint_two.sql"),
    api = await read("app/api/fees/enhancements/route.ts"),
    fees = await read("app/api/fees/route.ts"),
    ui = await read("app/FeeEnhancementsPanel.tsx"),
    backup = await read("app/api/security/backups/route.ts");
  for (const table of [
    "fee_concessions",
    "fee_invoice_concessions",
    "fee_installment_plans",
    "fee_installments",
    "student_fee_credit_transactions",
  ]) {
    assert.match(schema, new RegExp(table));
    assert.match(migration, new RegExp(table));
    assert.match(backup, new RegExp(table));
  }
  assert.match(api, /requireCampusAccess/);
  assert.match(api, /finance\.approve/);
  assert.match(api, /fees\.invoice/);
  assert.match(api, /fees\.collect/);
  assert.match(api, /fee\.credit\.reverse/);
  assert.match(fees, /status='approved'/);
  assert.match(fees, /fee_invoice_concessions/);
  assert.match(fees, /concessionDiscount/);
  assert.match(ui, /Scholarships & concessions/);
  assert.match(ui, /Installment plans/);
  assert.match(ui, /Advance credits/);
});

test("fee enhancement sprint three supports family multi-voucher allocation and consolidated receipts", async () => {
  const schema = await read("db/schema.ts"),
    migration = await read("drizzle/0050_family_multi_invoice_payments.sql"),
    api = await read("app/api/fees/collections/route.ts"),
    receipt = await read("app/api/fees/collections/[id]/receipt/route.ts"),
    panel = await read("app/VoucherCollectionWorkspace.tsx"),
    backup = await read("app/api/security/backups/route.ts");
  for (const table of ["fee_payment_batches", "fee_payment_batch_items"]) {
    assert.match(schema, new RegExp(table));
    assert.match(migration, new RegExp(table));
    assert.match(backup, new RegExp(table));
  }
  assert.match(api, /allocated total must exactly equal/i);
  assert.match(
    api,
    /Every selected voucher must belong to the selected family/,
  );
  assert.match(api, /fee\.payment\.batch\.collect/);
  assert.match(receipt, /CONSOLIDATED FEE RECEIPT/);
  assert.match(panel, /allocatePayment/);
  assert.match(panel, /Save &amp; Print/);
});

test("fee enhancement sprint four controls financial corrections and recovery", async () => {
  const schema = await read("db/schema.ts"),
    migration = await read("drizzle/0051_financial_corrections_recovery.sql"),
    api = await read("app/api/fees/corrections/route.ts"),
    panel = await read("app/FeeCorrectionsPanel.tsx"),
    backup = await read("app/api/security/backups/route.ts");
  for (const table of [
    "fee_correction_requests",
    "student_security_deposit_transactions",
  ]) {
    assert.match(schema, new RegExp(table));
    assert.match(migration, new RegExp(table));
    assert.match(backup, new RegExp(table));
  }
  assert.match(api, /finance\.approve/);
  assert.match(api, /requireCampusAccess/);
  assert.match(api, /fee\.correction\.request/);
  assert.match(api, /String\(payment\.invoice_id\) !== invoiceId/);
  assert.match(api, /Transaction exceeds the available security deposit/);
  assert.match(panel, /Corrections & notes/);
  assert.match(panel, /Security deposits/);
  assert.match(panel, /aria-selected/);
});

test("public landing team is managed from active dashboard staff", async () => {
  const schema = await read("db/schema.ts"),
    migration = await read("drizzle/0053_public_team_management.sql"),
    api = await read("app/api/public-content/team/route.ts"),
    photo = await read("app/api/public-team/[id]/photo/route.ts"),
    landing = await read("app/PublicLandingPage.tsx"),
    panel = await read("app/PublicTeamPanel.tsx"),
    photoUpload = await read("app/api/public-content/team/photo/route.ts"),
    contentPanel = await read("app/PublicContentPanel.tsx"),
    dashboard = await read("app/DashboardShell.tsx"),
    backup = await read("app/api/security/backups/route.ts");
  assert.match(schema, /public_team_members/);
  assert.match(migration, /public_team_members/);
  assert.match(backup, /public_team_members/);
  assert.match(api, /authorize\("settings\.edit"\)/);
  assert.match(api, /public\.team\.(create|update)/);
  assert.match(api, /organization_id/);
  assert.match(photo, /p\.status='published'/);
  assert.match(photo, /s\.status='active'/);
  assert.match(landing, /teamMembers\.length/);
  assert.match(landing, /api\/public-team/);
  assert.match(panel, /Main Campus[\s\S]*Hadi Campus/);
  assert.match(panel, /Published/);
  assert.match(panel, /Hidden/);
  assert.match(panel, /name="profilePhoto"/);
  assert.match(panel, /api\/public-content\/team\/photo/);
  assert.match(photoUpload, /authorize\("settings\.edit"\)/);
  assert.match(photoUpload, /image\/png/);
  assert.match(contentPanel, /Staff Profiles/);
  assert.match(dashboard, /🌐["], ["]Landing Page/);
  assert.doesNotMatch(dashboard, /["']Public Team["']/);
});

test("biometric attendance sprint one is consent based, encrypted and attendance aware", async () => {
  const schema = await read("db/schema.ts"),
    migration = await read("drizzle/0054_biometric_staff_pilot.sql"),
    api = await read("app/api/biometrics/route.ts"),
    crypto = await read("lib/biometric-crypto.ts"),
    panel = await read("app/BiometricsPanel.tsx"),
    dashboard = await read("app/DashboardShell.tsx"),
    backup = await read("app/api/security/backups/route.ts");
  for (const table of [
    "biometric_devices",
    "biometric_face_templates",
    "biometric_scan_events",
  ]) {
    assert.match(schema, new RegExp(table));
    assert.match(migration, new RegExp(table));
    assert.match(backup, new RegExp(table));
  }
  assert.match(crypto, /AES-GCM/);
  assert.match(api, /authorize\("staff_attendance\.manage"\)/);
  assert.match(api, /campusId/);
  assert.match(api, /Duplicate scan prevented/);
  assert.match(api, /Biometric face recognition/);
  assert.match(panel, /informed consent/);
  assert.match(panel, /liveness challenge failed/i);
  assert.match(panel, /manual fallback/i);
  assert.match(dashboard, /<BiometricsPanel/);
});

test("biometric attendance sprint two deploys staff recognition across campuses", async () => {
  const schema = await read("db/schema.ts"),
    migration = await read("drizzle/0055_biometric_multi_campus.sql"),
    api = await read("app/api/biometrics/route.ts"),
    panel = await read("app/BiometricsPanel.tsx"),
    backup = await read("app/api/security/backups/route.ts");
  for (const table of ["biometric_campus_settings", "biometric_staff_shifts"]) {
    assert.match(schema, new RegExp(table));
    assert.match(migration, new RegExp(table));
    assert.match(backup, new RegExp(table));
  }
  assert.match(migration, /early_departure_minutes/);
  assert.match(api, /duplicate_window_seconds/);
  assert.match(api, /early_departure_minutes/);
  assert.match(api, /campus_id=\?2 AND status='active'/);
  assert.match(api, /biometric\.attendance\.match/);
  assert.match(panel, /Working campus/);
  assert.match(panel, /Individual staff shift/);
  assert.match(panel, /Cross-campus recognition audit/);
});

test("biometric attendance sprint three adds guardian-consented student attendance", async () => {
  const schema = await read("db/schema.ts"),
    migration = await read("drizzle/0056_biometric_student_attendance.sql"),
    api = await read("app/api/biometrics/students/route.ts"),
    panel = await read("app/StudentBiometricsPanel.tsx"),
    parent = await read("app/BiometricsPanel.tsx"),
    backup = await read("app/api/security/backups/route.ts");
  for (const table of [
    "biometric_student_templates",
    "biometric_student_scan_events",
  ]) {
    assert.match(schema, new RegExp(table));
    assert.match(migration, new RegExp(table));
    assert.match(backup, new RegExp(table));
  }
  assert.match(api, /guardianConsent/);
  assert.match(api, /requireCampusAccess/);
  assert.match(api, /pending teacher review/i);
  assert.match(api, /already marked for today/i);
  assert.match(api, /student_attendance_records/);
  assert.match(api, /attendance_alerts/);
  assert.match(panel, /Guardian-consented enrollment/);
  assert.match(panel, /Manual attendance[\s\S]*remains\s+available/);
  assert.match(parent, /Student attendance/);
});

test("biometric attendance sprint four adds anti-spoofing and operational controls", async () => {
  const schema = await read("db/schema.ts"),
    migration = await read("drizzle/0057_biometric_security_controls.sql"),
    staffApi = await read("app/api/biometrics/route.ts"),
    studentApi = await read("app/api/biometrics/students/route.ts"),
    securityApi = await read("app/api/biometrics/security/route.ts"),
    liveness = await read("lib/biometric-liveness.ts"),
    security = await read("lib/biometric-security.ts"),
    panel = await read("app/BiometricSecurityPanel.tsx"),
    backup = await read("app/api/security/backups/route.ts");
  for (const table of [
    "biometric_security_settings",
    "biometric_device_security",
    "biometric_security_incidents",
    "biometric_liveness_challenges",
  ]) {
    assert.match(schema, new RegExp(table));
    assert.match(migration, new RegExp(table));
    assert.match(backup, new RegExp(table));
  }
  assert.match(liveness, /HMAC/);
  assert.match(liveness, /turn_left/);
  assert.match(security, /consumeLivenessChallenge/);
  assert.match(security, /locked_until/);
  assert.match(staffApi, /issue_challenge/);
  assert.match(studentApi, /issue_challenge/);
  assert.match(staffApi, /consumeLivenessChallenge/);
  assert.match(studentApi, /consumeLivenessChallenge/);
  assert.match(securityApi, /purge_expired/);
  assert.match(securityApi, /requireCampusAccess/);
  assert.match(panel, /Security incidents/);
  assert.match(panel, /certified presentation-attack detection/);
});

test("operational readiness cleanup preserves access and academic configuration", async () => {
  const [route, panel, shell] = await Promise.all([
    read("app/api/security/data-cleanup/route.ts"),
    read("app/DataCleanupPanel.tsx"),
    read("app/SecurityPanel.tsx"),
  ]);
  assert.match(route, /super_administrator/);
  assert.match(route, /backupReady/);
  assert.match(route, /CLEAN \$\{auth\.schoolName\}/);
  assert.match(route, /organization\.data_cleanup/);
  assert.doesNotMatch(route, /DELETE FROM campuses/);
  assert.doesNotMatch(route, /DELETE FROM classes/);
  assert.doesNotMatch(route, /DELETE FROM sections/);
  assert.match(panel, /Student and staff data cleanup/);
  assert.match(panel, /Recovery snapshot ready/);
  assert.match(shell, /Data cleanup/);
});

test("fee enhancement sprint five reconciles, closes and locks financial periods", async () => {
  const schema = await read("db/schema.ts"),
    migration = await read("drizzle/0052_fee_reconciliation_closing.sql"),
    api = await read("app/api/fees/reconciliation/route.ts"),
    lock = await read("lib/financial-periods.ts"),
    collections = await read("app/api/fees/collections/route.ts"),
    panel = await read("app/FeeReconciliationPanel.tsx"),
    backup = await read("app/api/security/backups/route.ts");
  for (const table of [
    "financial_reconciliation_closings",
    "bank_deposit_transfers",
    "financial_period_locks",
  ]) {
    assert.match(schema, new RegExp(table));
    assert.match(migration, new RegExp(table));
    assert.match(backup, new RegExp(table));
  }
  assert.match(api, /Receivables|julianday/);
  assert.match(api, /finance\.closing\.request/);
  assert.match(api, /finance\.period_lock/);
  assert.match(api, /expected_next_30/);
  assert.match(api, /Deposit exceeds the available cash balance/);
  assert.match(lock, /status='locked'/);
  assert.match(collections, /financialPeriodLockResponse/);
  assert.match(panel, /Cashier closing/);
  assert.match(panel, /Payment-method reconciliation/);
  assert.match(panel, /Possible duplicate/);
  assert.match(panel, /aria-selected/);
});
