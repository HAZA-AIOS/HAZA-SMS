import { loadStaffPersonalProfile, staffAvatarMatchesType } from "../../../../lib/staff-personal-profile";
import { env } from "cloudflare:workers";
import { authorize } from "../../../../lib/authorization";
import {
  enforceRateLimit,
  requireSameOrigin,
  safeMetadata,
} from "../../../../lib/security";

export const dynamic = "force-dynamic";

const clean = (value: unknown, length: number) =>
  typeof value === "string" ? value.trim().slice(0, length) : "";
const imageTypes = new Set(["image/png", "image/jpeg", "image/webp"]);

export async function GET() {
  const auth = await authorize();
  if (!auth)
    return Response.json({ error: "Sign in is required." }, { status: 401 });
  return Response.json(
    {
      displayName: auth.displayName,
      email: auth.email,
      phone: auth.phone,
      avatarAssetId: auth.avatarAssetId,
      identityProvider: auth.identityProvider,
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}

export async function PATCH(request: Request) {
  const sameOrigin = requireSameOrigin(request);
  if (sameOrigin) return sameOrigin;
  const auth = await authorize();
  if (!auth)
    return Response.json({ error: "Sign in is required." }, { status: 401 });
  if (auth.personalStudent || auth.personalStaff) return Response.json({ error: "Use your role-specific profile settings." }, { status: 403 });
  const body = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  const displayName = clean(body?.displayName, 100),
    phone = clean(body?.phone, 30);
  if (displayName.length < 2)
    return Response.json(
      { error: "Enter a display name of at least 2 characters." },
      { status: 400 },
    );
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE users SET display_name=?1,phone=?2,updated_at=unixepoch()*1000 WHERE id=?3 AND status='active'",
    ).bind(displayName, phone || null, auth.userId),
    env.DB.prepare(
      "INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,'account.profile.update','user',?3,'success',?4)",
    ).bind(
      crypto.randomUUID(),
      auth.organizationId,
      auth.userId,
      safeMetadata({ phoneUpdated: phone !== (auth.phone ?? "") }),
    ),
  ]);
  return Response.json({ ok: true, displayName, phone: phone || null });
}

export async function POST(request: Request) {
  const sameOrigin = requireSameOrigin(request);
  if (sameOrigin) return sameOrigin;
  const auth = await authorize();
  if (!auth)
    return Response.json({ error: "Sign in is required." }, { status: 401 });
  if (auth.personalStudent) return Response.json({ error: "The school office manages student profile pictures." }, { status: 403 });
  if (!(await enforceRateLimit(auth, "account.avatar.upload", 10, 300)))
    return Response.json(
      { error: "Photo upload limit reached. Please wait and try again." },
      { status: 429 },
    );
  if (auth.personalStaff && !await loadStaffPersonalProfile(env.DB,auth))
    return Response.json({error:"An active linked staff account is required."},{status:403});
  const form = await request.formData(),
    file = form.get("file");
  if (
    !(file instanceof File) ||
    !imageTypes.has(file.type) ||
    file.size < 1 ||
    file.size > 5 * 1024 * 1024
  )
    return Response.json(
      { error: "Choose a PNG, JPEG or WebP image up to 5 MB." },
      { status: 400 },
    );

  const assetId = crypto.randomUUID(),
    safeName =
      file.name.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(-100) || "avatar",
    r2Key = `organizations/${auth.organizationId}/users/${auth.userId}/avatar/${assetId}-${safeName}`;
  try {
    const bytes=await file.arrayBuffer();
    if(auth.personalStaff && !staffAvatarMatchesType(new Uint8Array(bytes),file.type))
      return Response.json({error:"The file contents do not match the selected photo format."},{status:400});
    await env.BUCKET.put(r2Key, bytes, {
      httpMetadata: { contentType: file.type },
    });
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO storage_assets (id,organization_id,campus_id,asset_type,r2_key,original_name,content_type,size_bytes,uploaded_by) VALUES (?1,?2,NULL,'user_avatar',?3,?4,?5,?6,?7)",
      ).bind(
        assetId,
        auth.organizationId,
        r2Key,
        file.name.slice(0, 255),
        file.type,
        file.size,
        auth.userId,
      ),
      env.DB.prepare(
        "UPDATE users SET avatar_asset_id=?1,updated_at=unixepoch()*1000 WHERE id=?2",
      ).bind(assetId, auth.userId),
      env.DB.prepare(
        "INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,'account.avatar.update','user',?3,'success',?4)",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        auth.userId,
        safeMetadata({ assetId }),
      ),
    ]);
    return Response.json({ ok: true, avatarAssetId: assetId });
  } catch {
    await env.BUCKET.delete(r2Key).catch(() => undefined);
    return Response.json(
      { error: "Your picture could not be saved. Please try again." },
      { status: 500 },
    );
  }
}
