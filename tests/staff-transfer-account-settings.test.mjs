import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const read = (path) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("staff transfer and avatar migration applies after the complete schema", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  for (const file of readdirSync(new URL("../drizzle/", import.meta.url))
    .filter((name) => name.endsWith(".sql"))
    .sort())
    db.exec(read(`drizzle/${file}`).replaceAll("--> statement-breakpoint", ""));
  assert.equal(
    db.prepare(
      "SELECT count(*) value FROM pragma_table_info('users') WHERE name='avatar_asset_id'",
    ).get().value,
    1,
  );
  assert.equal(
    db.prepare(
      "SELECT count(*) value FROM sqlite_master WHERE type='table' AND name='staff_transfer_events'",
    ).get().value,
    1,
  );
});

test("staff campus transfer requires payroll clearance and updates linked access", () => {
  const route = read("app/api/staff/bulk-transfer/route.ts");
  assert.match(route, /authorize\("staff\.edit"\)/);
  assert.match(route, /i\.status='draft'/);
  assert.match(route, /staff\.transfer\.blocked_payroll/);
  assert.match(route, /INSERT INTO staff_transfer_events/);
  assert.match(route, /UPDATE staff_salary_assignments SET campus_id/);
  assert.match(route, /UPDATE membership_roles SET campus_id/);
  assert.match(route, /UPDATE staff SET campus_id/);
  assert.match(route, /env\.DB\.batch\(statements\)/);
});

test("staff directory exposes selection, transfer preview and history", () => {
  const panel = read("app/StaffDirectoryPanel.tsx");
  assert.match(panel, /Transfer selected/);
  assert.match(panel, /Preview transfer/);
  assert.match(panel, /Payroll clearance required/);
  assert.match(panel, /Campus transfer history/);
});

test("account avatar menu provides profile, photo, security and sign out actions", () => {
  const shell = read("app/DashboardShell.tsx"),
    profile = read("app/api/account/profile/route.ts"),
    avatar = read("app/api/account/avatar/route.ts");
  for (const label of [
    "Profile settings",
    "Change picture",
    "Password & security",
    "Sign out",
  ])
    assert.ok(shell.includes(label));
  assert.match(profile, /account\.avatar\.upload/);
  assert.match(profile, /5 \* 1024 \* 1024/);
  assert.match(avatar, /asset_type='user_avatar'/);
});
