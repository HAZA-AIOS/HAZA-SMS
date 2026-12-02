import { env } from "cloudflare:workers";
import { authorize } from "../../../../lib/authorization";
import {
  enforceRateLimit,
  requireSameOrigin,
  safeMetadata,
} from "../../../../lib/security";
export const dynamic = "force-dynamic";
const clean = (v: unknown, n = 1000) =>
  typeof v === "string" ? v.trim().slice(0, n) : "";
const groups = [
  "Management Team",
  "Administration Team",
  "Teaching Team",
  "Technical Team",
];
export async function POST(request: Request) {
  return save(request, false);
}
export async function PATCH(request: Request) {
  return save(request, true);
}
async function save(request: Request, editing: boolean) {
  const same = requireSameOrigin(request);
  if (same) return same;
  const auth = await authorize("settings.edit");
  if (!auth)
    return Response.json(
      { error: "You do not have permission." },
      { status: 403 },
    );
  if (!(await enforceRateLimit(auth, "public.team.change", 40, 300)))
    return Response.json({ error: "Too many changes." }, { status: 429 });
  const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null,
    id = clean(body?.id, 80),
    staffId = clean(body?.staffId, 80),
    groupName = clean(body?.groupName, 40),
    role = clean(body?.publicRole, 120),
    bio = clean(body?.biography),
    imagePath = clean(body?.imagePath, 240) || null,
    status = clean(body?.status, 20) || "published",
    order = Math.max(
      0,
      Math.min(999, Math.round(Number(body?.displayOrder) || 0)),
    );
  if (
    (editing && !id) ||
    !staffId ||
    !groups.includes(groupName) ||
    !role ||
    !bio ||
    !["published", "hidden"].includes(status)
  )
    return Response.json(
      { error: "Complete the public team profile." },
      { status: 400 },
    );
  const staff = await env.DB.prepare(
    "SELECT id FROM staff WHERE id=?1 AND organization_id=?2 AND status!='archived'",
  )
    .bind(staffId, auth.organizationId)
    .first();
  if (!staff)
    return Response.json({ error: "Staff member not found." }, { status: 404 });
  const memberId = editing ? id : crypto.randomUUID();
  try {
    if (editing)
      await env.DB.prepare(
        "UPDATE public_team_members SET staff_id=?1,group_name=?2,public_role=?3,biography=?4,image_path=?5,display_order=?6,status=?7,updated_at=unixepoch()*1000 WHERE id=?8 AND organization_id=?9",
      )
        .bind(
          staffId,
          groupName,
          role,
          bio,
          imagePath,
          order,
          status,
          id,
          auth.organizationId,
        )
        .run();
    else
      await env.DB.prepare(
        "INSERT INTO public_team_members (id,organization_id,staff_id,group_name,public_role,biography,image_path,display_order,status,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
      )
        .bind(
          memberId,
          auth.organizationId,
          staffId,
          groupName,
          role,
          bio,
          imagePath,
          order,
          status,
          auth.userId,
        )
        .run();
  } catch {
    return Response.json(
      { error: "This staff member is already listed on the public team." },
      { status: 409 },
    );
  }
  await env.DB.prepare(
    "INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'public_team_member',?5,'success',?6)",
  )
    .bind(
      crypto.randomUUID(),
      auth.organizationId,
      auth.userId,
      editing ? "public.team.update" : "public.team.create",
      memberId,
      safeMetadata({ staffId, groupName, status, order }),
    )
    .run();
  return Response.json({
    ok: true,
    message: editing
      ? "Public team profile updated."
      : "Staff member added to the public team.",
  });
}
export async function DELETE(request: Request) {
  const same = requireSameOrigin(request);
  if (same) return same;
  const auth = await authorize("settings.edit");
  if (!auth)
    return Response.json(
      { error: "You do not have permission." },
      { status: 403 },
    );
  const id = clean(new URL(request.url).searchParams.get("id"), 80),
    result = await env.DB.prepare(
      "DELETE FROM public_team_members WHERE id=?1 AND organization_id=?2",
    )
      .bind(id, auth.organizationId)
      .run();
  if (!result.meta.changes)
    return Response.json(
      { error: "Public team profile not found." },
      { status: 404 },
    );
  await env.DB.prepare(
    "INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,'public.team.remove','public_team_member',?4,'success','{}')",
  )
    .bind(crypto.randomUUID(), auth.organizationId, auth.userId, id)
    .run();
  return Response.json({
    ok: true,
    message: "Staff member removed from the public team.",
  });
}
