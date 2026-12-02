import { env } from "cloudflare:workers";
import { derivePassword, getManagedIdentity } from "../../../../lib/managed-auth";
import { requireSameOrigin } from "../../../../lib/security";

export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  const origin = requireSameOrigin(request); if (origin) return origin;
  const identity = await getManagedIdentity();
  if (!identity) return Response.json({ error: "A school-managed sign-in is required." }, { status: 401 });
  const body = request.headers.get("content-type")?.includes("application/json") ? await request.json().catch(() => null) as Record<string, unknown> | null : Object.fromEntries(await request.formData().catch(() => new FormData()));
  const password = typeof body?.password === "string" ? body.password : "", confirmation = typeof body?.confirmation === "string" ? body.confirmation : "";
  if (password.length < 10 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password)) return Response.json({ error: "Use at least 10 characters with uppercase, lowercase and a number." }, { status: 400 });
  if (password !== confirmation) return Response.json({ error: "The password confirmation does not match." }, { status: 400 });
  const derived = await derivePassword(password);
  await env.DB.batch([
    env.DB.prepare("UPDATE managed_accounts SET password_hash=?1,password_salt=?2,password_iterations=?3,must_change_password=0,failed_attempts=0,locked_until=NULL,credentials_changed_at=unixepoch()*1000,updated_at=unixepoch()*1000 WHERE id=?4 AND organization_id=?5").bind(derived.hash, derived.salt, derived.iterations, identity.accountId, identity.organizationId),
    env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,'account.password.change','managed_account',?4,'success')").bind(crypto.randomUUID(), identity.organizationId, identity.userId, identity.accountId),
  ]);
  return Response.json({ ok: true });
}
