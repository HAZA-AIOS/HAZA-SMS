import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("dashboard exposes the centralized reports center by permission", async () => {
  const [shell, page] = await Promise.all([
    read("app/DashboardShell.tsx"),
    read("app/page.tsx"),
  ]);
  assert.match(shell, /\["📑", "Reports"\]/);
  assert.match(shell, /lazy\(\(\) => import\("\.\/ReportsPanel"\)\)/);
  assert.match(shell, /activeView === "Reports" && canViewReports/);
  assert.match(page, /ensureReportsAccess\(access\.organizationId\)/);
  assert.match(page, /permissions\.has\("reports\.view"\)/);
});

test("report API enforces role, tenant and campus boundaries", async () => {
  const route = await read("app/api/reports/route.ts");
  assert.match(
    route,
    /authorize\([\s\S]*?key\s*&&\s*format\s*!==\s*"json"[\s\S]*?"reports\.export"[\s\S]*?"reports\.view"/,
  );
  assert.match(route, /organization_id=\?1/);
  assert.match(route, /auth\.organizationWide\s*\?\s*requestedCampus/);
  assert.match(route, /auth\.allowedCampusIds\.has\(campusId\)/);
  assert.match(route, /available\.find\(\(r\)\s*=>\s*r\.key\s*===\s*key\)/);
});

test("report catalog covers live school operations", async () => {
  const route = await read("app/api/reports/route.ts");
  const catalog = route.slice(
    route.indexOf("const reports"),
    route.indexOf("function sourceFor"),
  );
  const keys = [...catalog.matchAll(/key:\s*"([a-z.]+)"/g)].map(
    (match) => match[1],
  );
  const extra = await read("lib/operational-reports.ts");
  keys.push(...[...extra.matchAll(/\{key:"([a-z.]+)",category:/g)].map(m=>m[1]));
  const {load}=await import("./support/assessment-fixture.mjs");
  for(const [file,exp] of [["financial-statement-reports","financialReports"],["additional-report-registers","additionalRegisters"]]){
    keys.push(...load(await read("lib/"+file+".ts"))[exp].map(row=>row.key));
  }
  assert.equal(keys.length, 67);
  assert.equal(new Set(keys).size, keys.length);
  for (const expected of [
    "admissions.list",
    "academics.enrollments",
    "staff.current",
    "staff.profile",
    "assessment.results",
    "attendance.students",
    "fees.receivables",
    "finance.cashflow",
    "payroll.summary",
    "timetable.classes",
    "communications.announcements",
  ]) assert.ok(keys.includes(expected), `${expected} must be present`);
});

test("reports support secure preview, CSV and printable PDF output", async () => {
  const [panel, route] = await Promise.all([
    read("app/ReportsPanel.tsx"),
    read("app/api/reports/route.ts"),
  ]);
  assert.match(panel, /Run report/);
  assert.match(panel, /Download CSV/);
  assert.match(panel, /Print \/ Save PDF/);
  assert.match(panel, /max-h-\[48vh\] overflow-auto/);
  assert.match(route, /text\/csv; charset=utf-8/);
  assert.match(await read("lib/report-layout.ts"), /window\.print\(\)/);
  assert.match(await read("lib/report-identity.ts"), /api\/configuration\/branding/);
  assert.doesNotMatch(route, /دی منٹور سکول/);
  assert.match(route, /report\.export/);
});

test("report permissions are installed for administrative roles", async () => {
  const authorization = await read("lib/authorization.ts");
  assert.match(authorization, /export async function ensureReportsAccess/);
  assert.match(authorization, /"reports\.view"/);
  assert.match(authorization, /"reports\.export"/);
  assert.match(authorization, /read_only_auditor: \["reports\.view"\]/);
  assert.match(authorization, /receptionist: \["reports\.view"\]/);
});
