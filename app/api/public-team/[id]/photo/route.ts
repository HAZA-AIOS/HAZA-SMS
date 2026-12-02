import { env } from "cloudflare:workers";
export const dynamic = "force-dynamic";
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params,
    asset = await env.DB.prepare(
      "SELECT a.r2_key,a.content_type FROM public_team_members p JOIN staff s ON s.id=p.staff_id JOIN storage_assets a ON a.id=s.photo_asset_id JOIN organizations o ON o.id=p.organization_id WHERE p.id=?1 AND p.status='published' AND s.status='active' AND o.status='active'",
    )
      .bind(id)
      .first<{ r2_key: string; content_type: string }>();
  if (!asset) return new Response(null, { status: 404 });
  const object = await env.BUCKET.get(asset.r2_key);
  if (!object) return new Response(null, { status: 404 });
  return new Response(object.body as unknown as ReadableStream<Uint8Array>, {
    headers: {
      "content-type": asset.content_type,
      "cache-control": "public, max-age=300",
      "x-content-type-options": "nosniff",
    },
  });
}
