import { env } from "cloudflare:workers";
import { authorize } from "../../../../../lib/authorization";
import {
  enforceRateLimit,
  requireSameOrigin,
  safeMetadata,
} from "../../../../../lib/security";

export const dynamic = "force-dynamic";
const allowed = new Set(["image/png", "image/jpeg"]);

export async function POST(request: Request) {
  const origin = requireSameOrigin(request);
  if (origin) return origin;
  const auth = await authorize("settings.edit");
  if (!auth)
    return Response.json(
      { error: "You do not have permission to manage landing-page profiles." },
      { status: 403 },
    );
  if (!(await enforceRateLimit(auth, "public.team.photo", 20, 300)))
    return Response.json({ error: "Upload limit reached." }, { status: 429 });

  const data = await request.formData();
  const staffId = String(data.get("staffId") || "").slice(0, 80);
  const file = data.get("file");
  if (
    !(file instanceof File) ||
    !allowed.has(file.type) ||
    file.size < 1 ||
    file.size > 10 * 1024 * 1024
  )
    return Response.json(
      { error: "Choose a PNG or JPEG image up to 10 MB." },
      { status: 400 },
    );

  const staff = await env.DB.prepare(
    "SELECT campus_id FROM staff WHERE id=?1 AND organization_id=?2 AND status!='archived'",
  )
    .bind(staffId, auth.organizationId)
    .first<{ campus_id: string }>();
  if (!staff)
    return Response.json({ error: "Staff member not found." }, { status: 404 });

  const assetId = crypto.randomUUID();
  const safeName =
    file.name.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(-100) || "profile-photo";
  const r2Key = `organizations/${auth.organizationId}/staff/${staffId}/staff_photo/${assetId}-${safeName}`;
  await env.BUCKET.put(r2Key, await file.arrayBuffer(), {
    httpMetadata: { contentType: file.type },
  });
  try {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO storage_assets (id,organization_id,campus_id,asset_type,r2_key,original_name,content_type,size_bytes,uploaded_by) VALUES (?1,?2,?3,'staff_photo',?4,?5,?6,?7,?8)",
      ).bind(
        assetId,
        auth.organizationId,
        staff.campus_id,
        r2Key,
        file.name.slice(0, 255),
        file.type,
        file.size,
        auth.userId,
      ),
      env.DB.prepare(
        "UPDATE staff SET photo_asset_id=?1,updated_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3",
      ).bind(assetId, staffId, auth.organizationId),
      env.DB.prepare(
        "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'public.team.photo.upload','staff',?5,'success',?6)",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        staff.campus_id,
        auth.userId,
        staffId,
        safeMetadata({ assetId }),
      ),
    ]);
    return Response.json({ ok: true, assetId });
  } catch {
    await env.BUCKET.delete(r2Key).catch(() => undefined);
    return Response.json(
      { error: "The image uploaded, but its staff record could not be saved." },
      { status: 500 },
    );
  }
}
