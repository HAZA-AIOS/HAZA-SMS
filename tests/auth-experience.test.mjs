import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("the branded sign-in gateway supports managed and verified-email identity", async () => {
  const login = await read("app/login/page.tsx");
  const shell = await read("app/AuthVisualShell.tsx");
  const home = await read("app/page.tsx");
  assert.match(shell, /tms-original-logo-transparent\.png/);
  assert.match(login, /Continue with verified email/);
  assert.match(login, /ManagedLoginForm/);
  assert.match(login, /verified email/);
  assert.match(home, /signInPath="\/login"/);
  assert.match(home, /redirect\("\/login"\)/);
});

test("dashboard navigation is filtered to server-authorized modules", async () => {
  const dashboard = await read("app/DashboardShell.tsx");
  const access = await read("app/AccessControlPanel.tsx");
  assert.match(dashboard, /const availableViews = new Set/);
  assert.match(dashboard, /const visibleNavigation = navigation\.filter/);
  assert.match(dashboard, /visibleNavigation\.filter/);
  assert.match(dashboard, /if \(!items.length\) return null/);
  assert.doesNotMatch(dashboard, /\["📚", "Classes"\]/);
  assert.doesNotMatch(dashboard, /activeView === "Classes"/);
  assert.match(access, /Create school account/);
  assert.match(access, /Temporary passwords must be changed at first sign-in/);
  assert.match(access, /Invite by verified email/);
});

test("all authentication and onboarding screens share the approved purple visual shell", async () => {
  const [shell, login, registration, plans, selection, subscription] = await Promise.all([
    read("app/AuthVisualShell.tsx"),
    read("app/login/page.tsx"),
    read("app/RegistrationForm.tsx"),
    read("app/register/page.tsx"),
    read("app/SchoolSelectionPanel.tsx"),
    read("app/SubscriptionPanel.tsx"),
  ]);
  assert.match(shell, /tms-landing-hero\.jpg/);
  assert.match(shell, /linear-gradient\(105deg/);
  assert.match(shell, /tms-original-logo-transparent\.png/);
  for (const page of [login, registration, plans, selection, subscription]) {
    assert.match(page, /AuthVisualShell/);
  }
  assert.doesNotMatch(registration, /className="auth-page"/);
  assert.doesNotMatch(selection, /className="welcome-page"/);
});
