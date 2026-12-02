import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../../lib/authorization";
import { requireSameOrigin } from "../../../../lib/security";

const oldSourceTransaction = "(upper(reference_number) LIKE 'GLO-EXP-%-CP-13-%' OR upper(reference_number) LIKE 'GLO-EXP-%-CR-13-%')";

async function context() {
  const auth = await authorize();
  if (!auth?.organizationWide || !auth.permissions.has("settings.edit")) return null;
  const campusChoice = auth.campuses.find((item) => item.isMain === 1);
  const campus = campusChoice ? await env.DB.prepare("SELECT id,name,code FROM campuses WHERE organization_id=?1 AND id=?2 AND status='active' LIMIT 1")
    .bind(auth.organizationId, campusChoice.id).first<{ id: string; name: string; code: string }>() : null;
  return campus ? { auth, campus } : null;
}

async function preview(organizationId: string, campusId: string, userId: string) {
  const summary = await env.DB.prepare(
    `SELECT count(*) AS row_count,coalesce(sum(amount),0) AS total_amount,min(expense_date) AS first_date,max(expense_date) AS last_date FROM expenses WHERE organization_id=?1 AND campus_id=?2 AND created_by=?3 AND status='posted' AND ${oldSourceTransaction}`,
  ).bind(organizationId, campusId, userId).first<{ row_count: number; total_amount: number; first_date: string | null; last_date: string | null }>();
  const sample = await env.DB.prepare(
    `SELECT reference_number,expense_date,amount FROM expenses WHERE organization_id=?1 AND campus_id=?2 AND created_by=?3 AND status='posted' AND ${oldSourceTransaction} ORDER BY expense_date,reference_number LIMIT 10`,
  ).bind(organizationId, campusId, userId).all<{ reference_number: string; expense_date: string; amount: number }>();
  return { count: Number(summary?.row_count ?? 0), totalAmount: Number(summary?.total_amount ?? 0), firstDate: summary?.first_date ?? null, lastDate: summary?.last_date ?? null, sample: sample.results };
}

export async function GET(request: Request) {
  const origin = requireSameOrigin(request);
  if (origin) return origin;
  const current = await context();
  if (!current) return Response.json({ error: "Migration access requires organization-wide settings permission and an active Main Campus." }, { status: 403 });
  return Response.json({ campus: current.campus.name, ...(await preview(current.auth.organizationId, current.campus.id, current.auth.userId)) });
}

export async function POST(request: Request) {
  const origin = requireSameOrigin(request);
  if (origin) return origin;
  const current = await context();
  if (!current) return Response.json({ error: "Migration access requires organization-wide settings permission and an active Main Campus." }, { status: 403 });
  const denied = await requireCampusAccess(current.auth, current.campus.id, "expenses.manage");
  if (denied) return denied;
  const body = await request.json().catch(() => ({})) as { expectedCount?: number; expectedAmount?: number };
  const expectedCount = Number(body.expectedCount), expectedAmount = Number(body.expectedAmount);
  const currentPreview = await preview(current.auth.organizationId, current.campus.id, current.auth.userId);
  if (!Number.isInteger(expectedCount) || !Number.isFinite(expectedAmount) || expectedCount <= 0 || currentPreview.count !== expectedCount || Math.abs(currentPreview.totalAmount - expectedAmount) > 0.005) {
    return Response.json({ error: "The cleanup preview changed or did not match the confirmation. No records were changed.", preview: currentPreview }, { status: 409 });
  }
  await env.DB.batch([
    env.DB.prepare(`UPDATE expenses SET status='void' WHERE organization_id=?1 AND campus_id=?2 AND created_by=?3 AND status='posted' AND ${oldSourceTransaction}`).bind(current.auth.organizationId, current.campus.id, current.auth.userId),
    env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'migration.glosims_prior_expenses.void','expense_register','GLO-EXP transaction references','success',?5)").bind(crypto.randomUUID(), current.auth.organizationId, current.campus.id, current.auth.userId, JSON.stringify({ rows: currentPreview.count, totalAmount: currentPreview.totalAmount, firstDate: currentPreview.firstDate, lastDate: currentPreview.lastDate, method: "soft_void", scope: "Main Campus, current user, GLO-EXP references ending in GloSIMS CP/CR-13 transaction codes" })),
  ]);
  return Response.json({ ok: true, voided: currentPreview.count, totalAmount: currentPreview.totalAmount, method: "soft_void" });
}
