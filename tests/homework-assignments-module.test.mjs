import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("homework and assignments are separate modules from examinations and learning resources", async () => {
  const [shell, learning, homework] = await Promise.all([
    read("app/DashboardShell.tsx"),
    read("app/LearningPanel.tsx"),
    read("app/HomeworkAssignmentsPanel.tsx"),
  ]);
  assert.match(shell, /\["📘", "Homework"\]/);
  assert.match(shell, /\["📝", "Assignments"\]/);
  assert.match(shell, /activeView === "Homework" && canViewAssignments/);
  assert.match(shell, /activeView === "Assignments" && canViewAssignments/);
  assert.match(shell, /kind="homework"/);
  assert.match(shell, /kind="assignment"/);
  assert.match(learning, /<h1>Learning Resources<\/h1>/);
  assert.doesNotMatch(learning, /Assignment register|Create assignment/);
  assert.match(homework, /kind === "homework" \? "Homework" : "Assignments"/);
});

test("homework and assignments support files, links, whole classes and single students", async () => {
  const [panel, route, attachments, schema, migration, backup] = await Promise.all([
    read("app/HomeworkAssignmentsPanel.tsx"),
    read("app/api/homework-assignments/route.ts"),
    read("app/api/homework-assignments/[id]/attachments/route.ts"),
    read("db/schema.ts"),
    read("drizzle/0047_homework_assignment_targets_attachments.sql"),
    read("app/api/security/backups/route.ts"),
  ]);
  assert.match(panel, /<option value="class">Whole class<\/option>/);
  assert.match(panel, /<option value="student">Single student<\/option>/);
  assert.match(panel, /name="externalUrl"/);
  assert.match(panel, /name="files"[\s\S]*multiple/);
  assert.match(route, /x\.kind=\?3/);
  assert.match(route, /studentTargetAllowed/);
  assert.match(route, /target_student_id/);
  for (const method of ["GET", "POST", "DELETE"]) assert.match(attachments, new RegExp(`export async function ${method}`));
  assert.match(attachments, /env\.BUCKET\.put/);
  assert.match(attachments, /10 \* 1024 \* 1024/);
  assert.match(schema, /assignmentAttachments\s*=\s*sqliteTable/);
  assert.match(migration, /CREATE TABLE `assignment_attachments`/);
  assert.match(backup, /"assignment_attachments"/);
});

test("teachers receive assignment permissions and assigned-scope access", async () => {
  const [authorization, route] = await Promise.all([
    read("lib/authorization.ts"),
    read("app/api/homework-assignments/route.ts"),
  ]);
  assert.match(authorization, /"permission:assignments\.view"/);
  assert.match(authorization, /teacher: definitions\.map/);
  assert.match(route, /teacher_subject_assignments/);
  assert.match(route, /auth\.linkedStaffId/);
  assert.match(route, /staff_id=\?2/);
  assert.match(route, /created_by !== auth\.userId/);
});

test("assignment register provides complete CRUD and auditing", async () => {
  const [panel, route] = await Promise.all([
    read("app/HomeworkAssignmentsPanel.tsx"),
    read("app/api/homework-assignments/route.ts"),
  ]);
  for (const method of ["GET", "POST", "PATCH", "DELETE"]) assert.match(route, new RegExp(`export async function ${method}`));
  for (const action of ["assignment.create", "assignment.update", "assignment.status", "assignment.delete"]) assert.match(route, new RegExp(action.replace(".", "\\.")));
  assert.match(panel, /title="View"/);
  assert.match(panel, /title="Edit"/);
  assert.match(panel, /title="Delete"/);
  const dialog = await read("app/StudyForms.tsx");
  assert.match(panel, /<StudyDialog title=/);
  assert.match(dialog, /<dialog[^>]+aria-labelledby=/);
  assert.match(dialog, /className="study-dialog-body"/);
  assert.match(dialog, /aria-label=\{'Close '/);
});

test("assignment target selectors load school-wide classes and reset dependent choices", async () => {
  const [panel, route] = await Promise.all([
    read("app/HomeworkAssignmentsPanel.tsx"),
    read("app/api/homework-assignments/route.ts"),
  ]);
  assert.match(panel, /!item\.campus_id \|\| item\.campus_id === campusId/);
  assert.match(
    panel,
    /!item\.academic_year_id\s*\|\|\s*item\.academic_year_id === academicYearId/,
  );
  assert.match(panel, /setClassId\(""\);\s*setSectionId\(""\)/);
  assert.match(panel, /disabled=\{!classId\}/);
  assert.match(route, /cl\.campus_id IS NULL OR cl\.campus_id=\?6/);
  assert.match(route, /cl\.academic_year_id IS NULL OR cl\.academic_year_id=\?2/);
  assert.match(route, /se\.campus_id=\?6/);
});

test("legacy learning API rejects assignment mutations", async () => {
  const route = await read("app/api/learning/route.ts");
  assert.match(route, /Assignments are managed in Homework & Assignments/);
  assert.doesNotMatch(route, /learning\.assignment\.create/);
});
