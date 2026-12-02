import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const files = [
  "app/api/fees/route.ts",
  "app/api/teachers/route.ts",
  "app/api/learning/route.ts",
  "app/api/homework-assignments/route.ts",
  "app/api/examination-schedule/route.ts",
  "app/api/examination-performance/route.ts",
  "app/api/timetable/route.ts",
  "app/api/student-attendance/route.ts",
  "app/api/student-attendance/reports/route.ts",
  "app/api/promotions/route.ts",
  "app/api/public-admissions/route.ts",
  "app/page.tsx",
];

test("class and section selectors include their grade context", async () => {
  for (const file of files) {
    const source = await readFile(new URL(`../${file}`, import.meta.url), "utf8");
    assert.match(source, /LEFT JOIN grade_levels g/,
      `${file} should load the linked grade level`);
    assert.match(source, /g\.name\|\|' — '\|\|cl\.name|g\.name\|\|' — '\|\|c\.name/,
      `${file} should display grade and class together`);
  }
});

test("section option queries include grade, class and section names", async () => {
  const filesWithSectionSelectors = files.filter((file) => ![
    "app/api/fees/route.ts",
    "app/api/public-admissions/route.ts",
    "app/api/analytics/route.ts",
  ].includes(file));
  for (const file of filesWithSectionSelectors) {
    const source = await readFile(new URL(`../${file}`, import.meta.url), "utf8");
    if (!source.includes("FROM sections")) continue;
    assert.match(source, /cl\.name\|\|' — '\|\|se\.name/,
      `${file} should display class and section together`);
  }
});
