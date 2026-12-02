import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as React from "react";
import * as runtime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";

function load(file, dependencies = {}) {
  const exports = {};
  const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const js = ts.transpile(source, {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    jsx: ts.JsxEmit.ReactJSX,
  });
  new Function("require", "exports", js)(name => {
    if (name === "react") return React;
    if (name === "react/jsx-runtime") return runtime;
    if (name.endsWith(".css")) return {};
    assert.ok(dependencies[name], name);
    return dependencies[name];
  }, exports);
  return exports;
}
const search = load("app/SearchFirstList.tsx");
const { default: StaffAttendancePanel } = load("app/StaffAttendancePanel.tsx", {
  "./SearchFirstList": { default: ({ children }) => {
    const counter = { matches: 0 };
    const result = search.selectRecordRows(children, "tms", 0, counter);
    assert.equal(counter.matches, 1);
    return result;
  } },
  "./ui/TailwindPrimitives": { cn: (...parts) => parts.filter(Boolean).join(" ") },
});
function render(campus, canManage, selfService = false) {
  return renderToStaticMarkup(React.createElement(StaffAttendancePanel, {
    data: {
      date: "2026-12-02", month: "2026-12", campusId: campus,
      campuses: [{ id: campus, name: campus }],
      summary: { total: 1, present: 0, absent: 0, late: 0, on_leave: 0 },
      monthly: [], corrections: [], canManage, canCorrect: canManage, selfService,
      roster: [{ staff_id: "staff", first_name: "Test", last_name: "Teacher",
        employee_number: "TMS-123", designation: "Teacher", campus_id: campus, campus_name: campus,
        status: "present", check_in: "09:00", check_out: "13:00", notes: "Test note",
      }],
    },
  }));
}

test("daily register has one shared five-column structure and searchable rows for any campus", () => {
  for (const campus of ["Main", "Hadi", "Future Campus"]) {
    const html = render(campus, true);
    assert.match(html, /<div class="staff-daily-register">/);
    assert.match(html, /<span>Staff member<\/span><span>Status<\/span><span>Check in<\/span><span>Check out<\/span><span>Notes<\/span>/);
    assert.equal((html.match(/class="staff-attendance-field"/g) || []).length, 4);
    for (const field of ["Status", "Check in", "Check out", "Notes"]) {
      assert.ok(html.includes(`aria-label="${field} for Test Teacher"`));
    }
    assert.match(html, /value="09:00"/);
    assert.match(html, /value="13:00"/);
    assert.match(html, /value="Test note"/);
  }
});

test("attendance fields retain read-only restrictions and personal view remains separate", () => {
  const html = render("Hadi", false);
  assert.equal((html.match(/for Test Teacher" disabled=""/g) || []).length, 4);
  assert.doesNotMatch(html, /Save attendance/);
  assert.doesNotMatch(render("Hadi", false, true), /staff-daily-register/);
});

test("attendance view tabs are text-only, colored consistently, and preserve permissions", () => {
  const admin = render("Main", true);
  for (const [key, label] of Object.entries({
    daily: "Daily register", leave: "Leave management", monthly: "Monthly summary",
    corrections: "Corrections",
  })) {
    const element = admin.match(new RegExp(`<button[^>]+data-attendance-tab="${key}"[^>]*>${label}</button>`));
    assert.ok(element, label + " has a text-only button");
  }
  assert.match(admin, /data-attendance-tab="daily" aria-current="true"/);
  assert.doesNotMatch(render("Hadi", false), /data-attendance-tab="corrections"/);
  const self = render("Hadi", false, true);
  assert.match(self, /data-attendance-tab="daily" aria-current="true">My attendance</);
  assert.match(self, /data-attendance-tab="leave">My leave</);
  assert.match(self, /data-attendance-tab="monthly">My monthly record</);
  assert.doesNotMatch(self, /data-attendance-tab="corrections"/);
});
