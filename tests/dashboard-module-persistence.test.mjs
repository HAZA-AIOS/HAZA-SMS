import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("dashboard module selection survives refreshes and save-triggered reloads", async () => {
  const shell = await readFile("app/DashboardShell.tsx", "utf8");

  assert.match(shell, /url\.searchParams\.set\("module", dashboardViewSlug\(destination\)\)/);
  assert.match(shell, /searchParams\.get\(\s*"module"/);
  assert.match(shell, /window\.addEventListener\("popstate", restoreView\)/);
  assert.match(shell, /onClick=\{\(\) => \{\s*navigateTo\(label\);/);
  assert.match(shell, /onNavigate=\{navigateTo\}/);
});

test("home navigation intentionally clears the persisted module", async () => {
  const shell = await readFile("app/DashboardShell.tsx", "utf8");

  assert.match(
    shell,
    /destination === "Home"\) url\.searchParams\.delete\("module"\)/,
  );
  assert.match(shell, /onClick=\{\(\) => navigateTo\("Home"\)\}/);
});
