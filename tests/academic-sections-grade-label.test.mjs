import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const page = fs.readFileSync("app/page.tsx", "utf8");
const panel = fs.readFileSync("app/AcademicsPanel.tsx", "utf8");
const api = fs.readFileSync("app/api/academics/route.ts", "utf8");

test("academic sections include and display their linked grade", () => {
  assert.match(page, /g\.name grade_name/);
  assert.match(api, /g\.name grade_name/);
  assert.match(
    page,
    /LEFT JOIN grade_levels g ON g\.id=cl\.grade_level_id AND g\.organization_id=cl\.organization_id/,
  );
  assert.match(panel, /<span>Grade level<\/span>/);
  assert.match(panel, /<span>Class \/ batch<\/span>/);
  assert.match(panel, /String\(s\.grade_name \|\| "Unmapped"\)/);
  assert.match(panel, /String\(s\.class_name\)/);
});
