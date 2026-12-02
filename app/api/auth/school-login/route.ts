import { env } from "cloudflare:workers";
import { cookies } from "next/headers";
import { createManagedSession, normalizeUsername, verifyPassword } from "../../../../lib/managed-auth";
import { requireSameOrigin } from "../../../../lib/security";

export const dynamic = "force-dynamic";
const clean = (value: unknown, length = 80) => typeof value === "string" ? value.trim().slice(0, length) : "";

export async function POST(request: Request) {
  const origin = requireSameOrigin(request); if (origin) return origin;
  const body = request.headers.get("content-type")?.includes("application/json") ? await request.json().catch(() => null) as Record<string, unknown> | null : Object.fromEntries(await request.formData().catch(() => new FormData()));
  const schoolCode = clean(body?.schoolCode).toLowerCase(), username = normalizeUsername(clean(body?.username)), password = clean(body?.password, 256);
  if (!schoolCode || !username || !password) return Response.json({ error: "Enter your school code, username and password." }, { status: 400 });
  const rows = await env.DB.prepare(`
    SELECT ma.id,ma.organization_id,ma.password_hash,ma.password_salt,ma.password_iterations,ma.failed_attempts,ma.locked_until,ma.must_change_password,u.id user_id
    FROM managed_accounts ma JOIN organizations o ON o.id=ma.organization_id AND o.status='active'
    JOIN users u ON u.id=ma.user_id AND u.status='active'
    JOIN organization_memberships om ON om.user_id=u.id AND om.organization_id=o.id AND om.status='active'
    WHERE lower(ma.username)=?1 AND (
      lower(o.slug)=?2 OR lower(COALESCE(o.abbreviation,''))=?2 OR EXISTS (
        SELECT 1 FROM membership_roles mr
        JOIN organization_memberships scoped_om ON scoped_om.id=mr.membership_id
          AND scoped_om.user_id=u.id AND scoped_om.organization_id=o.id AND scoped_om.status='active'
        JOIN campuses scoped_c ON scoped_c.id=mr.campus_id
          AND scoped_c.organization_id=o.id AND scoped_c.status='active'
        WHERE lower(scoped_c.code)=?2
      ) OR EXISTS(
        SELECT 1 FROM campus_memberships cm
        JOIN campuses scoped_c ON scoped_c.id=cm.campus_id AND scoped_c.organization_id=o.id AND scoped_c.status='active'
        WHERE cm.membership_id=om.id AND lower(scoped_c.code)=?2
      )
    ) LIMIT 2
  `).bind(username, schoolCode).all<Record<string, string | number | null>>();
  const account = rows.results.length === 1 ? rows.results[0] : null;
  if (!account) return Response.json({ error: "The school code or credentials are incorrect." }, { status: 401 });
  if (Number(account.locked_until || 0) > Date.now()) return Response.json({ error: "This account is temporarily locked. Try again in 15 minutes or ask the school administrator to reset it." }, { status: 423 });
  const valid = await verifyPassword(password, String(account.password_salt), String(account.password_hash), Number(account.password_iterations));
  if (!valid) {
    const attempts = Number(account.failed_attempts || 0) + 1, lockedUntil = attempts >= 5 ? Date.now() + 15 * 60 * 1000 : null;
    await env.DB.batch([
      env.DB.prepare("UPDATE managed_accounts SET failed_attempts=?1,locked_until=?2,updated_at=unixepoch()*1000 WHERE id=?3").bind(attempts >= 5 ? 0 : attempts, lockedUntil, account.id),
      env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,'account.login','managed_account',?4,'denied',?5)").bind(crypto.randomUUID(), account.organization_id, account.user_id, account.id, JSON.stringify({ reason: "invalid_password", locked: Boolean(lockedUntil) })),
    ]);
    return Response.json({ error: "The school code or credentials are incorrect." }, { status: 401 });
  }
  await env.DB.batch([
    env.DB.prepare("UPDATE managed_accounts SET failed_attempts=0,locked_until=NULL,updated_at=unixepoch()*1000 WHERE id=?1").bind(account.id),
    env.DB.prepare("UPDATE users SET last_login_at=unixepoch()*1000,updated_at=unixepoch()*1000 WHERE id=?1").bind(account.user_id),
    env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,'account.login','managed_account',?4,'success')").bind(crypto.randomUUID(), account.organization_id, account.user_id, account.id),
  ]);
  await createManagedSession(String(account.id), String(account.organization_id));
  (await cookies()).set("sms_active_organization", String(account.organization_id), { httpOnly: true, secure: true, sameSite: "strict", path: "/", maxAge: 30 * 24 * 60 * 60 });
  return Response.json({ ok: true, redirectTo: account.must_change_password ? "/account/password" : "/?portal=dashboard" }, { headers: { "cache-control": "private, no-store" } });
}
