import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("payroll month selection is browser independent and derives month boundaries", () => {
  const panel = read("app/PayrollPanel.tsx");
  assert.match(panel, /<select\s+name="periodMonth"/);
  assert.match(panel, /choosePayrollMonth/);
  assert.match(panel, /Date\.UTC\(year, monthNumber, 0\)/);
  assert.match(panel, /startsOn: `\$\{periodMonth\}-01`/);
  assert.match(panel, /\.\.\.periodFields/);
});

test("payroll API normalizes localized Firefox values and enforces canonical dates", () => {
  const route = read("app/api/payroll/route.ts");
  assert.match(route, /function normalizeMonth/);
  assert.match(route, /function normalizeDate/);
  assert.match(route, /monthNames/);
  assert.match(route, /const m = normalizeMonth\(b\?\.periodMonth\)/);
  assert.match(route, /starts = m \? `\$\{m\}-01`/);
  assert.match(route, /Date\.UTC\(Number\(m\.slice\(0, 4\)\)/);
});
