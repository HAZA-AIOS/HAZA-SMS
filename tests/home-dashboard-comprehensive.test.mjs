import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (file) => readFile(new URL(`../${file}`, import.meta.url), "utf8");

test("home dashboard adds role-aware operational and action summaries", async () => {
  const [home, shell] = await Promise.all([
    read("app/HomeDashboardPanel.tsx"),
    read("app/DashboardShell.tsx"),
  ]);

  for (const section of [
    "School summary",
    "Operational snapshot",
    "Action centre",
    "Quick actions",
    "Students by campus",
    "Recent activity",
    "Security & recovery",
  ]) {
    assert.match(home, new RegExp(section));
  }

  for (const view of [
    "Admissions",
    "Staff",
    "Staff Attendance",
    "Payroll",
    "Academics",
  ]) {
    assert.match(home, new RegExp(`available\\.has\\(\"${view}\"\\)`));
  }
  assert.match(home, /\["Fees", "₨", "Fee collection"\]/);
  assert.match(home, /\["Reports", "▥", "View reports"\]/);

  assert.match(shell, /admissionsData=\{admissionsData\}/);
  assert.match(shell, /staffData=\{staffDirectoryData\}/);
  assert.match(shell, /payrollData=\{payrollData\}/);
  assert.match(shell, /academicsData=\{academicsData\}/);
});
