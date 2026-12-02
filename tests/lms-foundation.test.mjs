import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const panel = read("app/LearningPanel.tsx");
const route = read("app/api/learning/route.ts");
const migration = read("drizzle/0069_advanced_lms_foundation.sql");
const backup = read("app/api/security/backups/route.ts");

test("Advanced LMS exposes the complete stable navigation foundation", () => {
  for (const label of ["Overview", "Curriculum & objectives", "Units & lesson plans", "Resource library", "Syllabus coverage", "Learning activities", "Submissions & feedback", "Rubrics & gradebook", "Student portfolios", "Progress & interventions", "LMS reports", "Settings"]) assert.match(panel, new RegExp(label.replace(/[&]/g, "&")));
  assert.match(panel, /SyllabusCoveragePanel/);
  assert.match(panel, /haza_lms_workspace_state/);
  assert.match(panel, /Save my view/);
});

test("LMS API is tenant scoped and role aware", () => {
  assert.match(route, /authorize\("learning\.view"\)/);
  assert.match(route, /roleFor/);
  assert.match(route, /canAccessCampus/);
  assert.match(route, /organization_id=\?1/);
  assert.match(route, /save_preference/);
  assert.match(route, /lms\.settings\.manage/);
  assert.match(route, /requireSameOrigin/);
});

test("LMS persistence, permissions and backup coverage are complete", () => {
  for (const table of ["lms_settings", "lms_activity_events", "lms_teacher_dashboard_preferences"]) {
    assert.ok(migration.includes(`CREATE TABLE \`${table}\``));
    assert.match(backup, new RegExp(`"${table}"`));
  }
  for (const permission of ["lms.plan", "lms.publish", "lms.review", "lms.settings.manage", "lms.analytics.view"]) assert.match(migration, new RegExp(permission.replace(".", "\\.")));
});
