import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("student directory refresh does not cancel a healthy in-flight request", async () => {
  const panel = await read("app/StudentDirectoryPanel.tsx");
  assert.match(panel, /let active = true,\s*inFlight = false/);
  assert.match(
    panel,
    /if \(!active \|\| inFlight \|\| document\.visibilityState === "hidden"\)/,
  );
  assert.doesNotMatch(panel, /controller\?\.abort\(\)/);
  assert.match(panel, /window\.addEventListener\("focus", onVisible\)/);
  assert.doesNotMatch(panel, /query\.set\("campusId", initialCampusId\)/);
});

test("organization-wide student directory follows the dashboard selection and keeps transfer destinations available", async () => {
  const page = await read("app/page.tsx");
  const panel = await read("app/StudentDirectoryPanel.tsx");
  assert.match(
    page,
    /const directoryCampusId = campusId \?\? \(organizationWide \? null :/,
  );
  assert.match(page, /campuses: accessibleCampuses/);
  assert.match(
    panel,
    /\[directoryCampusFilter, setDirectoryCampusFilter\] = useState\(\s*data\.activeCampusId \?\? ""/,
  );
});

test("non-archived and archived directories are labelled according to the records they contain", async () => {
  const page = await read("app/page.tsx");
  const panel = await read("app/StudentDirectoryPanel.tsx");
  const route = await read("app/api/students/route.ts");
  const styles = await read("app/globals.css");
  assert.match(page, /s\.enrollment_status<>'archived'/);
  assert.match(panel, /Non-archived students/);
  assert.match(panel, /Archived students/);
  assert.match(panel, /directory=current/);
  assert.match(panel, /query\.set\("directory", view\)/);
  assert.match(route, /requestedDirectory=url\.searchParams\.get\("directory"\),directory=requestedDirectory==="archived"/);
  assert.match(route, /s\.enrollment_status='archived'/);
  assert.match(route, /s\.enrollment_status<>'archived'/);
  assert.match(styles, /\.student-actions button \{[\s\S]*display: inline-flex/);
  assert.match(styles, /align-items: center;[\s\S]*justify-content: center;/);
  assert.match(styles, /font-family: "Segoe UI Emoji"/);
});

test("student directory sorts by admission number and searches while typing", async () => {
  const page = await read("app/page.tsx");
  const panel = await read("app/StudentDirectoryPanel.tsx");
  const route = await read("app/api/students/route.ts");
  assert.match(page, /ORDER BY s\.admission_number COLLATE NOCASE,s\.first_name,s\.last_name LIMIT 25/);
  assert.match(route, /ORDER BY s\.admission_number COLLATE NOCASE,s\.first_name,s\.last_name LIMIT \?7 OFFSET \?8/);
  assert.match(panel, /filterFormRef\.current\?\.requestSubmit\(\)/);
  assert.match(panel, /window\.setTimeout\(\(\) => \{[\s\S]*?\}, 250\)/);
  assert.match(panel, /onChange=\{\(event\) => \{[^\n]*setSearchInput\(event\.target\.value\);\}\}/);
});

test("student CSV import requires an explicit target campus", async () => {
  const importer = await read("app/api/students/import/route.ts");
  const panel = await read("app/StudentDirectoryPanel.tsx");
  assert.match(importer, /requestedCampusId = String\(form\.get\("campusId"\)/);
  assert.match(
    importer,
    /campusId = schoolClass\?\.campus_id \?\? requestedCampusId/,
  );
  assert.match(importer, /campusName: targetCampus\.name/);
  assert.match(panel, /Import into campus/);
  assert.match(panel, /const file=importFile,campus=importCampus/);
  assert.match(panel, /form\.set\("campusId",campus\)/);
});

test("bulk campus transfer previews the exact group before confirmation", async () => {
  const panel = await read("app/StudentDirectoryPanel.tsx");
  const route = await read("app/api/students/bulk-transfer/route.ts");
  assert.match(panel, /⇄ Transfer campus/);
  assert.match(panel, /Preview transfer/);
  assert.match(panel, /Confirm campus transfer/);
  assert.match(panel, /transferPreview\.classSummary/);
  assert.match(route, /\["preview", "commit"\]\.includes\(mode\)/);
  assert.match(route, /sourceCampusId === destinationCampusId/);
  assert.match(route, /SELECT count\(\*\) value FROM enrollments/);
});

test("bulk campus transfer preserves placement history and writes per-student audits", async () => {
  const route = await read("app/api/students/bulk-transfer/route.ts");
  assert.match(route, /authorize\("enrollments\.manage"\)/);
  assert.match(route, /requireCampusAccess/);
  assert.match(route, /INSERT INTO enrollment_events/);
  assert.match(route, /student\.enrollment\.bulk_transfer/);
  assert.match(route, /UPDATE students SET home_campus_id/);
  assert.match(route, /UPDATE enrollments/);
  assert.match(route, /await env\.DB\.batch\(statements\)/);
});

test("campus transfers require complete student financial clearance", async () => {
  const clearance = await read("lib/student-financial-clearance.ts");
  const individual = await read("app/api/students/[id]/enrollments/route.ts");
  const bulkTransfer = await read("app/api/students/bulk-transfer/route.ts");
  const bulkEnroll = await read("app/api/students/bulk-enroll/route.ts");
  const panel = await read("app/StudentDirectoryPanel.tsx");
  assert.match(clearance, /s\.opening_balance_due/);
  assert.match(clearance, /fee_invoices i/);
  assert.match(clearance, /i\.balance_amount>0/);
  assert.match(clearance, /i\.campus_id=\?/);
  assert.match(individual, /campusId!==sourceCampusId/);
  assert.match(individual, /student\.transfer\.blocked_dues/);
  assert.match(individual, /Campus transfer blocked/);
  assert.match(bulkTransfer, /blockedByDues/);
  assert.match(bulkTransfer, /Clear every balance in the current campus/);
  assert.match(bulkEnroll, /sourceCampusId === campusId/);
  assert.match(bulkEnroll, /Clear all balances before changing campus/);
  assert.match(panel, /Financial clearance required/);
  assert.match(panel, /Clear all dues before transfer/);
});

test("student selection drives audited bulk class enrollment", async () => {
  const panel = await read("app/StudentDirectoryPanel.tsx");
  const route = await read("app/api/students/bulk-enroll/route.ts");
  assert.match(panel, /selectedStudentIds/);
  assert.match(panel, /Select all visible students/);
  assert.match(panel, /Enrol selected/);
  assert.match(panel, /\/api\/students\/bulk-enroll/);
  assert.match(panel, /Selections remain while you move between pages/);
  assert.match(route, /authorize\("enrollments\.manage"\)/);
  assert.match(route, /studentIds\.length > 400/);
  assert.match(route, /enrollment_status<>'archived'/);
  assert.match(route, /UPDATE enrollments SET status='completed'/);
  assert.match(route, /INSERT INTO enrollments/);
  assert.match(route, /INSERT INTO enrollment_events/);
  assert.match(route, /student\.enrollment\.bulk_place/);
  assert.match(route, /await env\.DB\.batch\(statements\)/);
});

test("student ID cards support secure individual and bulk printing", async () => {
  const panel = await read("app/StudentDirectoryPanel.tsx");
  const route = await read("app/api/students/id-cards/route.ts");
  assert.match(panel, /Print ID cards/);
  assert.match(panel, /Print student ID card/);
  assert.match(panel, /\/api\/students\/id-cards\?ids=/);
  assert.match(route, /authorize\("students\.view"\)/);
  assert.match(route, /requireCampusAccess\(auth, campusId/);
  assert.match(route, /s\.enrollment_status<>'archived'/);
  assert.match(route, /tms-original-logo-transparent\.png/);
  assert.match(route, /student\.id_cards\.print/);
  assert.match(route, /content-security-policy/);
  assert.match(route, /@page\{size:A4 portrait/);
  assert.match(route, /index \+= 8/);
  assert.match(route, /grid-template-rows:repeat\(4,54mm\)/);
  assert.match(route, /school_email/);
  assert.match(route, /school_website/);
  assert.match(route, /<dt>Class<\/dt>/);
  assert.match(route, /<dt>Section<\/dt>/);
});

test("student class labels identify both grade level and batch", async () => {
  const panel = await read("app/StudentDirectoryPanel.tsx");
  const page = await read("app/page.tsx");
  const listRoute = await read("app/api/students/route.ts");
  const profileRoute = await read("app/api/students/[id]/route.ts");
  assert.match(panel, /`\$\{schoolClass\.grade_level_name\} — \$\{schoolClass\.name\}`/);
  assert.match(panel, /classLabel\(c\)/);
  assert.match(panel, /placementLabel\(student\)/);
  assert.match(page, /g\.name grade_level_name/);
  assert.match(listRoute, /g\.name grade_level_name/);
  assert.match(profileRoute, /g\.name grade_level_name/);
});

test("student enrollment is a visible row action with dependent placement fields", async () => {
  const panel = await read("app/StudentDirectoryPanel.tsx");
  assert.match(panel, /title="Manage class enrollment"/);
  assert.match(panel, /openProfile\(student\.id, false, "enrollment"\)/);
  assert.match(panel, /Attendance requires an active class enrollment/);
  assert.match(panel, /c\.campus_id === enrollmentCampus/);
  assert.match(panel, /section\.class_id === enrollmentClass/);
  assert.match(panel, /Attendance and class modules now use this placement/);
});

test("class teacher form filters staff, classes and sections by its selected campus", async () => {
  const panel = await read("app/TeachersPanel.tsx");
  assert.match(
    panel,
    /formTeachers = data\.teachers\.filter\(\(v\) => v\.campus_id === formCampus\)/,
  );
  assert.match(panel, /!v\.campus_id \|\| v\.campus_id === formCampus/);
  assert.match(
    panel,
    /v\.campus_id === formCampus && v\.class_id === formClass/,
  );
  assert.match(panel, /setFormCampus\(event\.target\.value\)/);
  assert.match(panel, /setFormClass\(event\.target\.value\)/);
});

test("profile payload exposes enrollment identifiers for safe edit defaults", async () => {
  const route = await read("app/api/students/[id]/route.ts");
  assert.match(route, /e\.academic_year_id/);
  assert.match(route, /e\.campus_id/);
  assert.match(route, /e\.class_id/);
  assert.match(route, /e\.section_id/);
});

test("same-year placement updates the active enrollment instead of duplicating it", async () => {
  const route = await read("app/api/students/[id]/enrollments/route.ts");
  assert.match(
    route,
    /action==="place"&&current\?\.academic_year_id===academicYearId/,
  );
  assert.match(
    route,
    /UPDATE enrollments SET campus_id=\?1,class_id=\?2,section_id=\?3/,
  );
  assert.match(
    route,
    /Promotion must move the student to a different academic year/,
  );
});
