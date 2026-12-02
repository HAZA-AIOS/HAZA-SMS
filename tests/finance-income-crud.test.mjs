import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (file) => readFile(new URL(`../${file}`, import.meta.url), "utf8");

test("finance register supports audited income CRUD and asset sales", async () => {
  const [panel, api, migration, exportRoute, backup, cleanup] =
    await Promise.all([
      read("app/FeesPanel.tsx"),
      read("app/api/fees/route.ts"),
      read("drizzle/0059_income_entries.sql"),
      read("app/api/fees/reports/export/route.ts"),
      read("app/api/security/backups/route.ts"),
      read("app/api/security/data-cleanup/route.ts"),
    ]);
  assert.match(panel, /Income register/);
  assert.match(panel, /Record income/);
  assert.match(panel, /Asset sale/);
  assert.match(panel, /entity: "income"/);
  assert.match(panel, /remove\("income"/);
  assert.match(api, /action === "record_income"/);
  assert.match(api, /entity === "income"/);
  assert.match(api, /income\.create/);
  assert.match(api, /status='void'/);
  assert.match(migration, /CREATE TABLE `income_entries`/);
  assert.match(exportRoute, /\.\.\.income\.results/);
  assert.match(backup, /"income_entries"/);
  assert.match(cleanup, /"income_entries"/);
});

test("expense register exposes edit and void controls for every active row", async () => {
  const [panel, api] = await Promise.all([
    read("app/FeesPanel.tsx"),
    read("app/api/fees/route.ts"),
  ]);
  assert.match(
    panel,
    /v\.status !== "void"\s*\? \(\) => setEditing\(\{ entity: "expense", row: v \}\)/,
  );
  assert.match(
    api,
    /UPDATE expenses SET category_id=.*status!='void'/,
  );
  assert.match(api, /Voided expenses cannot be edited/);
  assert.match(api, /currentPeriodLocked/);
});

test("income and expense registers use tabs, popup creation and managed categories", async () => {
  const [panel, api, migration] = await Promise.all([
    read("app/FeesPanel.tsx"),
    read("app/api/fees/route.ts"),
    read("drizzle/0060_income_categories.sql"),
  ]);
  for (const label of ["Expense entries", "Income entries", "Expense categories", "Income categories"])
    assert.match(panel, new RegExp(label));
  assert.match(panel, /setCreateMode/);
  assert.match(panel, /fee-modal-overlay/);
  assert.match(panel, /entity: expenseView === "expense_categories" \? "expense_category" : "income_category"/);
  assert.match(api, /create_income_category/);
  assert.match(api, /SELECT \* FROM income_categories WHERE organization_id=\?1/);
  assert.match(api, /entity === "income_category"/);
  assert.match(migration, /CREATE TABLE `income_categories`/);
  assert.match(migration, /income_categories_org_code_uq/);
});
