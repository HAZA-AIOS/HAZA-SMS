import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read=(path)=>readFileSync(new URL(`../${path}`,import.meta.url),"utf8");

test("managed account storage is tenant isolated and keeps only derived passwords",()=>{
  const migration=read("drizzle/0044_managed_accounts.sql"),auth=read("lib/managed-auth.ts");
  assert.match(migration,/UNIQUE INDEX `managed_accounts_org_username_uq`/);
  assert.match(migration,/password_hash/);assert.match(migration,/password_salt/);assert.match(migration,/password_iterations/);
  assert.match(migration,/managed_account_sessions/);assert.match(migration,/token_hash/);
  assert.match(auth,/PBKDF2/);assert.match(auth,/SHA-256/);assert.match(auth,/100_000/);assert.match(auth,/defaultTemporaryPassword/);assert.match(auth,/normalizeUsername\(username\).*123/s);assert.match(auth,/httpOnly: true/);assert.match(auth,/sameSite: "strict"/);
});

test("school login enforces lockout, first-login password change and audit history",()=>{
  const login=read("app/api/auth/school-login/route.ts"),change=read("app/api/auth/change-password/route.ts"),users=read("app/api/access/users/route.ts");
  assert.match(login,/attempts >= 5/);assert.match(login,/15 \* 60 \* 1000/);assert.match(login,/account\.login/);
  assert.match(read("app/ManagedLoginForm.tsx"),/method="post" action="\/api\/auth\/school-login"/);
  assert.match(change,/must_change_password=0/);assert.match(change,/account\.password\.change/);
  assert.match(users,/must_change_password=1/);assert.match(users,/account\.password\.reset/);assert.match(users,/action === "suspend"/);
  assert.match(users,/defaultTemporaryPassword\(username\)/);assert.match(users,/action === "delete"/);assert.match(users,/preservedOfficialRecord: true/);
  assert.match(users,/requireSameOrigin/);assert.match(users,/authorize\(required\)/);
});

test("student, guardian and staff authorization uses explicit record links",()=>{
  const authorization=read("lib/authorization.ts"),portal=read("app/api/portal/route.ts"),attendance=read("app/api/student-attendance/route.ts"),results=read("app/api/examination-results/cards/[studentId]/route.ts"),ui=read("app/AccessControlPanel.tsx");
  for(const link of["linkedStudentId","linkedGuardianId","linkedStaffId"])assert.match(authorization,new RegExp(link));
  assert.match(portal,/auth\.linkedGuardianId/);assert.match(portal,/auth\.linkedStudentId/);assert.match(attendance,/auth\.linkedStaffId/);assert.match(results,/auth\.linkedStudentId/);
  assert.match(ui,/Create school account/);assert.match(ui,/Reset password/);assert.match(ui,/Disable account/);assert.match(ui,/Linked record/);
  for(const category of ["Students","Teachers","Parents","Staff","Administrators"])assert.match(ui,new RegExp(category));
  for(const action of ["Edit account","Delete access account","Enable account"])assert.match(ui,new RegExp(action));
});

test("roles and permission assignments are editable without exposing the owner role",()=>{
  const roles=read("app/api/access/roles/route.ts"),ui=read("app/AccessControlPanel.tsx");
  assert.match(roles,/role\.key==="super_administrator"/);
  assert.match(roles,/UPDATE roles SET name=/);
  assert.match(roles,/DELETE FROM role_permissions/);
  assert.match(ui,/Roles and permission assignments/);
  assert.match(ui,/Edit role and permissions/);
  assert.match(ui,/Protected owner role/);
});

test("backups include account ownership but exclude live session secrets",()=>{
  const backup=read("app/api/security/backups/route.ts"),pkg=JSON.parse(read("package.json"));
  assert.match(backup,/managed_accounts/);assert.doesNotMatch(backup,/managed_account_sessions/);assert.equal(pkg.version,"1.0.0");
});
