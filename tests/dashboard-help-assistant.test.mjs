import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const read = (file) => readFile(path.join(root, file), "utf8");

test("dashboard exposes the contextual help assistant", async () => {
  const [shell, assistant] = await Promise.all([
    read("app/DashboardShell.tsx"),
    read("app/DashboardHelpAssistant.tsx"),
  ]);

  assert.match(shell, /DashboardHelpAssistant = lazy\(\(\) => import\("\.\/DashboardHelpAssistant"\)\)/);
  assert.match(shell, /<DashboardHelpAssistant/);
  assert.match(shell, /activeView=\{activeView\}/);
  assert.match(shell, /availableViews=\{\[\.\.\.availableViews\]\}/);
  assert.match(assistant, /fetch\("\/api\/dashboard-assistant"/);
  assert.match(assistant, /currentModule: activeView/);
  assert.match(assistant, /\/tms-original-logo-transparent\.png/);
  assert.match(assistant, /No records are changed/);
  assert.match(assistant, /Suggested for \{activeView\}/);
  assert.match(assistant, /More modules…/);
  assert.doesNotMatch(assistant, /onNavigate\(view\); setOpen\(false\)/);
});

test("assistant endpoint is authenticated, same-origin, and help-only", async () => {
  const route = await read("app/api/dashboard-assistant/route.ts");

  assert.match(route, /await authorize\(\)/);
  assert.match(route, /requireSameOrigin/);
  assert.match(route, /OPENAI_API_KEY/);
  assert.match(route, /never (?:claim to |)save/i);
  assert.match(route, /assistant\.help_query/);
  assert.match(route, /private, no-store/);
  assert.match(route, /function detectModule/);
  assert.match(route, /payslip\|pay slip/);
  assert.match(route, /This question belongs to/);
});
