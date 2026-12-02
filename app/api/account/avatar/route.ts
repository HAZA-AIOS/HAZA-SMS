import { env } from "cloudflare:workers";
import { authorize } from "../../../../lib/authorization";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await authorize();
  if (!auth || !auth.avatarAssetId) return new Response(null, { status: 404 });
  const asset = await env.DB.prepare(
    "SELECT r2_key,content_type FROM storage_assets WHERE id=?1 AND organization_id=?2 AND asset_type='user_avatar'",
  )
    .bind(auth.avatarAssetId, auth.organizationId)
    .first<{ r2_key: string; content_type: string }>();
  if (!asset) return new Response(null, { status: 404 });
  const object = await env.BUCKET.get(asset.r2_key);
  if (!object) return new Response(null, { status: 404 });
  return new Response(object.body as unknown as ReadableStream<Uint8Array>, {
    headers: {
      "content-type": asset.content_type,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
