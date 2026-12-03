import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../../lib/authorization";
import { defaultTemporaryPassword, derivePassword, normalizeUsername, randomTemporaryPassword } from "../../../../lib/managed-auth";
import { enforceRateLimit, requireSameOrigin } from "../../../../lib/security";
import { composeEmail, processSchoolEmail } from "../../../../lib/email-automation";
import { processCampusEmail, resolveCampusEmailSender } from "../../../../lib/email-campus-dispatch";
import { scopedEmailJobId } from "../../../../lib/email-campus-storage";

import {nextFamilyUsername} from "../../../../lib/family-username";
export const dynamic = "force-dynamic";
const clean = (value: unknown, length = 160) => typeof value === "string" ? value.trim().slice(0, length) : "";
type Role = { id: string; key: string; scope: string };
type AccountTarget = { membership_id: string; user_id: string; account_id: string | null; username: string | null; must_change_password: number | null; account_type: string | null };
const administratorRoles = new Set(["super_administrator", "school_administrator", "principal"]);

async function selectedRole(roleId: string, organizationId: string) {
  return env.DB.prepare("SELECT id,key,scope FROM roles WHERE id=?1 AND organization_id=?2").bind(roleId, organizationId).first<Role>();
}
async function canAssignRole(auth: NonNullable<Awaited<ReturnType<typeof authorize>>>, roleId: string) {
  const permissions = await env.DB.prepare("SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id WHERE rp.role_id=?1").bind(roleId).all<{code:string}>();
  return permissions.results.every((permission) => auth.permissions.has(permission.code));
}
async function validateCampus(auth: NonNullable<Awaited<ReturnType<typeof authorize>>>, role: Role, campusId: string) {
  if (["campus","class"].includes(role.scope)&&!campusId) return Response.json({ error: "A campus is required for this scoped role." }, { status: 400 });
  if (!campusId) return null;
  const campus = await env.DB.prepare("SELECT id FROM campuses WHERE id=?1 AND organization_id=?2 AND status='active'").bind(campusId, auth.organizationId).first();
  if (!campus) return Response.json({ error: "The selected campus is invalid." }, { status: 400 });
  return requireCampusAccess(auth, campusId, "user.manage.campus");
}
async function audit(auth: NonNullable<Awaited<ReturnType<typeof authorize>>>, action: string, id: string, metadata: Record<string, unknown> = {}) {
  await env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'managed_account',?5,'success',?6)")
    .bind(crypto.randomUUID(), auth.organizationId, auth.userId, action, id, JSON.stringify(metadata)).run();
}
function roleMatchesAccountType(accountType: string, roleKey: string) {
  if (accountType === "student") return roleKey === "student";
  if (accountType === "parent") return roleKey === "parent";
  if (accountType === "teacher") return roleKey === "teacher";
  if (accountType === "administrator") return administratorRoles.has(roleKey);
  return !["student", "parent", "teacher", ...administratorRoles].includes(roleKey);
}

export async function POST(request: Request) {
  const origin = requireSameOrigin(request);
  if (origin) return origin;
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const action = clean(body?.action) || "invite_email";
  const required = action === "invite_email" || action === "create_managed" ? "users.create" : "users.edit";
  const auth = await authorize(required);
  if (!auth) return Response.json({ error: "You do not have permission to manage school accounts." }, { status: 403 });
  if (!await enforceRateLimit(auth, `user.${action}`, 20, 300)) return Response.json({ error: "Account operation limit reached. Try again later." }, { status: 429 });

  if (action === "create_managed") {
    const accountType = clean(body?.accountType), roleId = clean(body?.roleId), campusId = clean(body?.campusId);
    const studentId = clean(body?.studentId), guardianId = clean(body?.guardianId), staffId = clean(body?.staffId);
    if (!["student", "parent", "teacher", "staff", "administrator"].includes(accountType)) return Response.json({ error: "Select a valid account type." }, { status: 400 });
    const role = await selectedRole(roleId, auth.organizationId);
    if (!role) return Response.json({ error: "The selected role is invalid." }, { status: 400 });
    if (!roleMatchesAccountType(accountType, role.key)) return Response.json({ error: "The selected role does not match the account type." }, { status: 400 });
    if (!await canAssignRole(auth, role.id)) return Response.json({ error: "You cannot assign a role with permissions you do not hold." }, { status: 403 });

    let record: { id: string; name: string; reference: string; campus_id: string | null } | null = null;
    if (accountType === "student") {
      record = await env.DB.prepare("SELECT id,trim(first_name||' '||coalesce(last_name,'')) name,admission_number reference,home_campus_id campus_id FROM students WHERE id=?1 AND organization_id=?2 AND enrollment_status='active'").bind(studentId, auth.organizationId).first();
    } else if (accountType === "parent") {
      record = await env.DB.prepare("SELECT g.id,trim(g.first_name||' '||coalesce(g.last_name,'')) name,coalesce(f.family_code,g.primary_phone) reference,NULL campus_id FROM guardians g LEFT JOIN families f ON f.id=g.family_id WHERE g.id=?1 AND g.organization_id=?2 AND g.status='active'").bind(guardianId, auth.organizationId).first();
    } else if (accountType === "teacher" || accountType === "staff") {
      record = await env.DB.prepare("SELECT id,trim(first_name||' '||coalesce(last_name,'')) name,employee_number reference,campus_id FROM staff WHERE id=?1 AND organization_id=?2 AND status='active'").bind(staffId, auth.organizationId).first();
    } else {
      const name = clean(body?.displayName);
      if (name) record = { id: "", name, reference: name, campus_id: null };
    }
    if (!record) return Response.json({ error: "Select an active school record to link to this account." }, { status: 400 });
    const assignedCampus = campusId || record.campus_id || "";
    const denied = await validateCampus(auth, role, assignedCampus);
    if (denied) return denied;
    let username = normalizeUsername(clean(body?.username) || record.reference);
    if (accountType === "parent") {
      const campus = await env.DB.prepare("SELECT code FROM campuses WHERE organization_id=?1 AND id=?2 AND status='active'").bind(auth.organizationId, assignedCampus).first<{code:string}>();
      if (!campus) return Response.json({error:"Choose the family’s campus."}, {status:400});
      const names = await env.DB.prepare("SELECT lower(username) name FROM managed_accounts WHERE organization_id=?1").bind(auth.organizationId).all<{name:string}>();
      username = nextFamilyUsername(campus.code, new Set(names.results.map(row => row.name)));
    }
    if (username.length < 3) return Response.json({ error: "Use a username with at least 3 letters or numbers." }, { status: 400 });
    if (await env.DB.prepare("SELECT id FROM managed_accounts WHERE organization_id=?1 AND username=?2").bind(auth.organizationId, username).first()) return Response.json({ error: "That username is already in use at this school." }, { status: 409 });

    const userId = crypto.randomUUID(), membershipId = crypto.randomUUID(), accountId = crypto.randomUUID();
    const temporaryPassword = accountType === "parent" ? randomTemporaryPassword() : defaultTemporaryPassword(username), password = await derivePassword(temporaryPassword);
    const email = `${userId}@managed.haza-sms.invalid`, storedAccountType = accountType === "teacher" ? "staff" : accountType;
    await env.DB.batch([
      env.DB.prepare("INSERT INTO users (id,email,display_name,status) VALUES (?1,?2,?3,'active')").bind(userId, email, record.name),
      env.DB.prepare("INSERT INTO organization_memberships (id,organization_id,user_id,status,joined_at) VALUES (?1,?2,?3,'active',unixepoch()*1000)").bind(membershipId, auth.organizationId, userId),
      env.DB.prepare("INSERT INTO membership_roles (membership_id,role_id,campus_id,assigned_by) VALUES (?1,?2,?3,?4)").bind(membershipId, roleId, assignedCampus || null, auth.userId),
      env.DB.prepare("INSERT INTO managed_accounts (id,organization_id,user_id,username,account_type,student_id,guardian_id,staff_id,password_hash,password_salt,password_iterations,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)").bind(accountId, auth.organizationId, userId, username, storedAccountType, studentId || null, guardianId || null, staffId || null, password.hash, password.salt, password.iterations, auth.userId),
      ...(assignedCampus ? [env.DB.prepare("INSERT INTO campus_memberships (membership_id,campus_id) VALUES (?1,?2)").bind(membershipId, assignedCampus)] : []),
    ]);
    await audit(auth, "account.create", accountId, { accountType, roleId, username });
    const school = await env.DB.prepare("SELECT COALESCE(abbreviation,slug) school_code FROM organizations WHERE id=?1").bind(auth.organizationId).first<{school_code:string}>();
    return Response.json({ ok: true, credentials: { schoolCode: school?.school_code || "", username, temporaryPassword } });
  }

  if (action === "invite_email") {
    const email = clean(body?.email).toLowerCase(), displayName = clean(body?.displayName), roleId = clean(body?.roleId), campusId = clean(body?.campusId);
    if (!/^\S+@\S+\.\S+$/.test(email) || !displayName || !roleId) return Response.json({ error: "Enter a valid name, email and role." }, { status: 400 });
    const role = await selectedRole(roleId, auth.organizationId);
    if (!role) return Response.json({ error: "The selected role is invalid." }, { status: 400 });
    if (!await canAssignRole(auth, role.id)) return Response.json({ error: "You cannot assign a role with permissions you do not hold." }, { status: 403 });
    const denied = await validateCampus(auth, role, campusId);
    if (denied) return denied;
    let campusSenderId:string|null=campusId||null;
    let sender=await resolveCampusEmailSender(env,auth.organizationId,campusSenderId);
    // Only an organization-wide administrator may continue using the existing
    // school sender for the Main Campus. An unconfigured branch fails closed.
    if(!sender&&campusSenderId&&auth.organizationWide&&auth.campuses.some(c=>c.id===campusSenderId&&c.isMain===1)){
      campusSenderId=null;
      sender=await resolveCampusEmailSender(env,auth.organizationId,null);
    }
    if (!sender) {
      return Response.json({ error: campusId ? "Verify the sender in this campus’s Communication → Email settings before sending invitations. No invitation was created." : "The verified school sender is not ready. No invitation was created." }, { status: 409 });
    }
    const target = await env.DB.prepare("SELECT id FROM users WHERE lower(email)=?1").bind(email).first<{id:string}>(), userId = target?.id ?? crypto.randomUUID();
    if (await env.DB.prepare("SELECT id FROM organization_memberships WHERE organization_id=?1 AND user_id=?2").bind(auth.organizationId, userId).first()) return Response.json({ error: "This user already belongs to the school." }, { status: 409 });
    const membershipId = crypto.randomUUID(), statements = [];
    if (!target) statements.push(env.DB.prepare("INSERT INTO users (id,email,display_name,status) VALUES (?1,?2,?3,'invited')").bind(userId, email, displayName));
    statements.push(
      env.DB.prepare("INSERT INTO organization_memberships (id,organization_id,user_id,status) VALUES (?1,?2,?3,'invited')").bind(membershipId, auth.organizationId, userId),
      env.DB.prepare("INSERT INTO membership_roles (membership_id,role_id,campus_id,assigned_by) VALUES (?1,?2,?3,?4)").bind(membershipId, roleId, campusId || null, auth.userId),
    );
    if (campusId) statements.push(env.DB.prepare("INSERT INTO campus_memberships (membership_id,campus_id) VALUES (?1,?2)").bind(membershipId, campusId));
    await env.DB.batch(statements);
    await audit(auth, "user.invite", membershipId, { email, roleId });
    const school = await env.DB.prepare("SELECT name FROM organizations WHERE id=?1").bind(auth.organizationId).first<{name:string}>();
    const campus = campusId ? await env.DB.prepare("SELECT name FROM campuses WHERE id=?1 AND organization_id=?2").bind(campusId, auth.organizationId).first<{name:string}>() : null;
    const message = composeEmail("account_invite", {
      school_name: school?.name || "The Mentor School",
      role_name: role.key.replaceAll("_", " "),
      campus_name: campus?.name || "",
      login_url: new URL("/login", request.url).toString(),
    }, { recipient_name: displayName });
    const outboxId = campusSenderId ? scopedEmailJobId() : crypto.randomUUID();
    await env.DB.prepare("INSERT INTO email_outbox (id,organization_id,campus_id,event_code,source_id,recipient_type,recipient_id,recipient_email,subject,html_body,text_body,due_at,created_by) VALUES (?1,?2,?3,'account_invite',?4,'invited_user',?4,?5,?6,?7,?8,?9,?10)")
      .bind(outboxId, auth.organizationId, campusId || null, membershipId, email, message.subject, message.html, message.text, Date.now(), auth.userId).run();
    const delivery = campusSenderId
      ? await processCampusEmail(env,auth.organizationId,campusSenderId,Date.now(),fetch,outboxId)
      : await processSchoolEmail(env,auth.organizationId);
    const job = await env.DB.prepare("SELECT status,error_message FROM email_outbox WHERE id=?1 AND organization_id=?2").bind(outboxId, auth.organizationId).first<{status:string;error_message:string|null}>();
    if (job?.status === "sent") return Response.json({ ok: true, message: `Invitation created and accepted by the email provider for ${email}.` });
    if (job?.status === "failed" || job?.status === "suppressed") return Response.json({ error: `Invitation access was created, but email delivery did not complete: ${job.error_message || "provider rejected the message"}` }, { status: 502 });
    return Response.json({ ok: true, message: `Invitation created for ${email}; email delivery is ${job?.status || "queued"}.${delivery.blocked ? ` ${delivery.blocked}` : ""}` });
  }

  const membershipId = clean(body?.membershipId), accountId = clean(body?.accountId);
  const target = await env.DB.prepare(`SELECT om.id membership_id,om.user_id,ma.id account_id,ma.username,ma.must_change_password,ma.account_type
    FROM organization_memberships om LEFT JOIN managed_accounts ma ON ma.user_id=om.user_id AND ma.organization_id=om.organization_id
    WHERE om.organization_id=?1 AND (om.id=?2 OR ma.id=?3) LIMIT 1`).bind(auth.organizationId, membershipId, accountId).first<AccountTarget>();
  if (!target) return Response.json({ error: "School account not found." }, { status: 404 });

  if (action === "reset_password") {
    if (!target.account_id || !target.username) return Response.json({ error: "Password reset is available only for school-managed accounts." }, { status: 400 });
    const bulk = await env.DB.prepare("SELECT 1 FROM audit_logs WHERE organization_id=?1 AND entity_id=?2 AND action IN ('account.bulk_create','account.bulk_first_password') LIMIT 1").bind(auth.organizationId,target.account_id).first();
    if((bulk || target.account_type==="parent")&&!auth.organizationWide)return Response.json({error:"Organization-wide account administration is required to reset these credentials."},{status:403});
    const temporaryPassword = bulk || target.account_type === "parent" ? randomTemporaryPassword() : defaultTemporaryPassword(target.username), password = await derivePassword(temporaryPassword);
    await env.DB.batch([
      env.DB.prepare("UPDATE managed_accounts SET password_hash=?1,password_salt=?2,password_iterations=?3,must_change_password=1,failed_attempts=0,locked_until=NULL,credentials_changed_at=unixepoch()*1000,updated_at=unixepoch()*1000 WHERE id=?4 AND organization_id=?5").bind(password.hash, password.salt, password.iterations, target.account_id, auth.organizationId),
      env.DB.prepare("DELETE FROM managed_account_sessions WHERE account_id=?1 AND organization_id=?2").bind(target.account_id, auth.organizationId),
    ]);
    await audit(auth, "account.password.reset", target.account_id);
    return Response.json({ ok: true, credentials: { username: target.username, temporaryPassword } });
  }

  if (action === "suspend" || action === "reactivate") {
    if (target.user_id === auth.userId && action === "suspend") return Response.json({ error: "You cannot disable your own active account." }, { status: 400 });
    const status = action === "suspend" ? "suspended" : "active";
    await env.DB.batch([
      env.DB.prepare("UPDATE organization_memberships SET status=?1,updated_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3").bind(status, target.membership_id, auth.organizationId),
      ...(action === "suspend" && target.account_id ? [env.DB.prepare("DELETE FROM managed_account_sessions WHERE account_id=?1").bind(target.account_id)] : []),
    ]);
    await audit(auth, `account.${action}`, target.account_id || target.membership_id);
    return Response.json({ ok: true });
  }

  if (action === "delete") {
    if (target.user_id === auth.userId) return Response.json({ error: "You cannot delete your own access." }, { status: 400 });
    await env.DB.batch([
      ...(target.account_id ? [env.DB.prepare("DELETE FROM managed_accounts WHERE id=?1 AND organization_id=?2").bind(target.account_id, auth.organizationId)] : []),
      env.DB.prepare("DELETE FROM organization_memberships WHERE id=?1 AND organization_id=?2").bind(target.membership_id, auth.organizationId),
    ]);
    await audit(auth, "account.delete", target.account_id || target.membership_id, { preservedOfficialRecord: true });
    return Response.json({ ok: true });
  }

  if (action === "update") {
    const roleId = clean(body?.roleId), campusId = clean(body?.campusId), role = await selectedRole(roleId, auth.organizationId);
    if (!role) return Response.json({ error: "Select a valid role." }, { status: 400 });
    if (!await canAssignRole(auth, role.id)) return Response.json({ error: "You cannot assign a role with permissions you do not hold." }, { status: 403 });
    const denied = await validateCampus(auth, role, campusId);
    if (denied) return denied;
    const statements = [
      env.DB.prepare("DELETE FROM membership_roles WHERE membership_id=?1").bind(target.membership_id),
      env.DB.prepare("INSERT INTO membership_roles (membership_id,role_id,campus_id,assigned_by) VALUES (?1,?2,?3,?4)").bind(target.membership_id, roleId, campusId || null, auth.userId),
      env.DB.prepare("DELETE FROM campus_memberships WHERE membership_id=?1").bind(target.membership_id),
      ...(campusId ? [env.DB.prepare("INSERT INTO campus_memberships (membership_id,campus_id) VALUES (?1,?2)").bind(target.membership_id, campusId)] : []),
    ];
    let username = target.username;
    if (target.account_id) {
      username = normalizeUsername(clean(body?.username));
      if (username.length < 3) return Response.json({ error: "Enter a username with at least 3 letters or numbers." }, { status: 400 });
      if (target.account_type !== "parent" && target.must_change_password && username !== target.username) {
        const password = await derivePassword(defaultTemporaryPassword(username));
        statements.unshift(env.DB.prepare("UPDATE managed_accounts SET username=?1,password_hash=?2,password_salt=?3,password_iterations=?4,failed_attempts=0,locked_until=NULL,updated_at=unixepoch()*1000 WHERE id=?5 AND organization_id=?6").bind(username, password.hash, password.salt, password.iterations, target.account_id, auth.organizationId));
        statements.push(env.DB.prepare("DELETE FROM managed_account_sessions WHERE account_id=?1").bind(target.account_id));
      } else {
        statements.unshift(env.DB.prepare("UPDATE managed_accounts SET username=?1,updated_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3").bind(username, target.account_id, auth.organizationId));
      }
    }
    try {
      await env.DB.batch(statements);
    } catch {
      return Response.json({ error: "That username is already in use." }, { status: 409 });
    }
    await audit(auth, "account.update", target.account_id || target.membership_id, { username, roleId, campusId });
    return Response.json({ ok: true });
  }
  return Response.json({ error: "Unsupported account operation." }, { status: 400 });
}
