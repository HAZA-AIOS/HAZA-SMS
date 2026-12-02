import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("examination actions use labeled wrapping groups without a scrolling tab strip", async () => {
  const [panel, styles] = await Promise.all([
    read("app/ExaminationSchedulePanel.tsx"),
    read("app/globals.css"),
  ]);
  for (const group of ["Results & analysis", "Exam setup", "Scheduling"])
    assert.match(panel, new RegExp(group.replace("&", "&")));
  assert.match(panel, /className="exam-navigation"/);
  assert.match(styles, /\.tms-dashboard \.exam-navigation\s*\{[^}]*display:\s*grid[^}]*overflow:\s*visible/s);
  assert.match(styles, /\.tms-dashboard \.exam-navigation\s*>\s*div\s*\{[^}]*flex-wrap:\s*wrap/s);
});

test("operations actions follow the same grouped navigation pattern", async () => {
  const [panel, styles] = await Promise.all([
    read("app/OperationsPanel.tsx"),
    read("app/globals.css"),
  ]);
  for (const group of ["Resources", "Campus services", "Student support"])
    assert.match(panel, new RegExp(group));
  assert.match(panel, /operations-tabs operations-navigation/);
  assert.match(styles, /\.tms-dashboard \.operations-navigation\s*\{[^}]*display:\s*grid[^}]*overflow:\s*visible/s);
  assert.match(styles, /\.tms-dashboard \.operations-navigation\s*>\s*div\s*\{[^}]*flex-wrap:\s*wrap/s);
});
