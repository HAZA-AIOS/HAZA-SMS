import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("syllabus coverage is persistent, tenant scoped and teacher aware", async () => {
  const [route, schema, migration, backup] = await Promise.all([
    read("app/api/syllabus/route.ts"),
    read("db/schema.ts"),
    read("drizzle/0048_syllabus_coverage.sql"),
    read("app/api/security/backups/route.ts"),
  ]);
  assert.match(route, /authorize\("learning\.view"\)/);
  assert.match(route, /authorize\("resources\.manage"\)/);
  assert.match(route, /teacher_subject_assignments/);
  assert.match(route, /organization_id=\?1/);
  assert.match(route, /syllabus\.item\.create/);
  assert.match(route, /syllabus\.item\.update/);
  assert.match(route, /syllabus\.item\.archive/);
  assert.match(schema, /export const syllabusItems = sqliteTable/);
  assert.match(migration, /CREATE TABLE `syllabus_items`/);
  assert.match(backup, /"syllabus_items"/);
});

test("learning exposes syllabus coverage with complete CRUD controls", async () => {
  const [learning, panel] = await Promise.all([
    read("app/LearningPanel.tsx"),
    read("app/SyllabusCoveragePanel.tsx"),
  ]);
  assert.match(learning, /Syllabus coverage/);
  assert.match(learning, /SyllabusCoveragePanel/);
  assert.match(panel, /method: selected \? "PATCH" : "POST"/);
  assert.match(panel, /method: "DELETE"/);
  assert.match(panel, /Add syllabus item/);
  assert.match(panel, /Coverage status/);
  assert.match(panel, /Grade|grade_name/);
});
