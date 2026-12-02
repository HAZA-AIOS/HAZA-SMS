import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const read = (file) => readFile(path.join(root, file), "utf8");

test("operational modules use the shared full-width dashboard structure", async () => {
  const panels = [
    "TeachersPanel.tsx",
    "StudentAttendancePanel.tsx",
    "ConfigurationPanel.tsx",
    "AccessControlPanel.tsx",
    "SecurityPanel.tsx",
    "AcademicsPanel.tsx",
    "PromotionPanel.tsx",
    "TimetablePanel.tsx",
    "ExaminationSchedulePanel.tsx",
    "FeesPanel.tsx",
    "PublicContentPanel.tsx",
  ];
  for (const panel of panels) {
    assert.match(await read(`app/${panel}`), /dashboard-module-page/, `${panel} must use the shared module page structure`);
  }
  const css = await read("app/globals.css");
  assert.match(css, /\.dashboard-module-page\s*\{[\s\S]*?width:\s*100%/);
  assert.match(css, /\.dashboard-module-page\s*\{[\s\S]*?max-width:\s*none/);
});

test("visible release phase labels are absent from dashboard pages", async () => {
  const files = (await readdir(path.join(root, "app"))).filter((file) => file.endsWith(".tsx"));
  for (const file of files) {
    const source = await read(`app/${file}`);
    assert.doesNotMatch(source, />\s*PHASE\s*[0-9]/i, `${file} still renders a numbered phase label`);
    assert.doesNotMatch(source, />\s*Phase\s+[0-9]/, `${file} still renders a numbered phase label`);
  }
});

test("dashboard buttons use the solid high-contrast palette", async () => {
  const css = await read("app/globals.css");
  assert.match(css, /--dash-button-primary:\s*#4f46e5/);
  assert.match(css, /--dash-button-secondary:\s*#24345c/);
  assert.match(css, /--dash-button-success:\s*#047857/);
  assert.match(css, /--dash-button-danger:\s*#b42346/);
  assert.match(
    css,
    /\.tms-dashboard \.dashboard-workspace button,[\s\S]*?background-image:\s*none !important/,
  );
  assert.match(css, /color:\s*#fff !important/);
});

test("teacher assignment controls have explicit actions and accessible tab state", async () => {
  const [panel, css] = await Promise.all([
    read("app/TeachersPanel.tsx"),
    read("app/globals.css"),
  ]);
  for (const action of [
    'openForm("subject")',
    'openForm("assignment")',
    'openForm("class_teacher")',
    'setTab("manage")',
    'setTab("workload")',
    'setTab("coverage")',
    'setTab("subjects")',
    'setTab("class_teachers")',
  ]) assert.match(panel, new RegExp(action.replace(/[()]/g, "\\$&")));
  assert.equal((panel.match(/aria-selected=\{tab ===/g) || []).length, 5);
  assert.match(panel, /Selected class \/ batch/);
  assert.match(panel, /Assign subject teachers/);
  assert.match(panel, /Assign class incharge/);
  assert.match(
    css,
    /\.tms-dashboard \.teacher-class-switcher,[\s\S]*?background: var\(--dash-surface-raised/,
  );
  assert.match(css, /\.tms-dashboard \.teacher-manage-list \{/);
  assert.match(panel, /aria-label="Close teacher form"/);
  assert.match(panel, /async function submit/);
  assert.match(panel, /async function remove/);
  assert.match(panel, /function editAssignment/);
  assert.match(panel, /function manageWorkload/);
  assert.match(panel, /method: editing \? "PATCH" : "POST"/);
  assert.match(panel, />Edit<\/button>/);
});
