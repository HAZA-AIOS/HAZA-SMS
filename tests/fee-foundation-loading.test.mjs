import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("fee foundation loads active students using the deployed student status column", async () => {
  const route = await read("app/api/fees/route.ts");
  assert.match(route, /s\.enrollment_status='active'/);
  assert.doesNotMatch(route, /s\.status='active'/);
  assert.match(route, /e\.organization_id=s\.organization_id/);
});

test("fee structures do not require a collection account", async () => {
  const panel = await read("app/FeesPanel.tsx");
  const start = panel.indexOf('{tab === "setup"');
  const end = panel.indexOf('{tab === "assign"', start);
  const setup = panel.slice(start, end);
  assert.match(setup, /name="academicYearId"/);
  assert.match(setup, /name="classId"/);
  assert.doesNotMatch(setup, /name="financialAccountId"/);
  assert.match(await read("app/VoucherCollectionWorkspace.tsx"), /Deposit account/);
});
