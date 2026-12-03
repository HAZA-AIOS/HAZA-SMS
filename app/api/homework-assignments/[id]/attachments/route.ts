import { env } from "cloudflare:workers";
import { authorize, canAccessCampus } from "../../../../../lib/authorization";
import {
  enforceRateLimit,
  requireSameOrigin,
  safeMetadata,
} from "../../../../../lib/security";

export const dynamic = "force-dynamic";
const contentTypes = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/zip",
]);
const fallbackTypes: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  pdf: "application/pdf",
  txt: "text/plain",
  csv: "text/csv",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  zip: "application/zip",
};

async function assignmentFor(
  auth: NonNullable<Awaited<ReturnType<typeof authorize>>>,
  id: string,
) {
  const row = await env.DB.prepare(
    "SELECT id,campus_id FROM assignments WHERE id=?1 AND organization_id=?2 AND activity_type!='study_worksheet'",
  )
    .bind(id, auth.organizationId)
    .first<{ id: string; campus_id: string }>();
  return row && canAccessCampus(auth, row.campus_id) ? row : null;
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const origin = requireSameOrigin(request);
  if (origin) return origin;
  const auth = await authorize("assignments.manage");
  if (!auth)
    return Response.json(
      { error: "You do not have permission to upload files." },
      { status: 403 },
    );
  if (!(await enforceRateLimit(auth, "assignment.attachment.upload", 30, 300)))
    return Response.json(
      { error: "Upload limit reached. Try again shortly." },
      { status: 429 },
    );
  const { id } = await params,
    assignment = await assignmentFor(auth, id);
  if (!assignment)
    return Response.json(
      { error: "Homework or assignment not found." },
      { status: 404 },
    );
  const data = await request.formData(),
    file = data.get("file");
  if (!(file instanceof File) || file.size < 1 || file.size > 10 * 1024 * 1024)
    return Response.json(
      { error: "Choose a file up to 10 MB." },
      { status: 400 },
    );
  const extension = file.name.toLowerCase().split(".").pop() || "",
    declared = String(file.type || "").toLowerCase(),
    contentType =
      declared && declared !== "application/octet-stream"
        ? declared
        : fallbackTypes[extension];
  if (!contentType || !contentTypes.has(contentType))
    return Response.json(
      {
        error:
          "Use an image, PDF, Word, Excel, PowerPoint, text, CSV or ZIP file.",
      },
      { status: 400 },
    );
  const attachmentId = crypto.randomUUID(),
    assetId = crypto.randomUUID(),
    safe =
      file.name.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(-120) || "attachment",
    r2Key = `organizations/${auth.organizationId}/assignments/${id}/${assetId}-${safe}`;
  await env.BUCKET.put(r2Key, await file.arrayBuffer(), {
    httpMetadata: { contentType },
  });
  try {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO storage_assets (id,organization_id,campus_id,asset_type,r2_key,original_name,content_type,size_bytes,uploaded_by) VALUES (?1,?2,?3,'assignment_attachment',?4,?5,?6,?7,?8)",
      ).bind(
        assetId,
        auth.organizationId,
        assignment.campus_id,
        r2Key,
        file.name.slice(0, 255),
        contentType,
        file.size,
        auth.userId,
      ),
      env.DB.prepare(
        "INSERT INTO assignment_attachments (id,organization_id,assignment_id,asset_id) VALUES (?1,?2,?3,?4)",
      ).bind(attachmentId, auth.organizationId, id, assetId),
      env.DB.prepare(
        "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'assignment.attachment.upload','assignment',?5,'success',?6)",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        assignment.campus_id,
        auth.userId,
        id,
        safeMetadata({
          attachmentId,
          assetId,
          fileName: file.name,
          size: file.size,
        }),
      ),
    ]);
    return Response.json({ ok: true, id: attachmentId });
  } catch (error) {
    await env.BUCKET.delete(r2Key);
    throw error;
  }
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await authorize("assignments.view");
  if (!auth)
    return Response.json(
      { error: "You do not have permission to view files." },
      { status: 403 },
    );
  const { id } = await params,
    attachmentId = new URL(request.url).searchParams.get("attachmentId") || "",
    assignment = await assignmentFor(auth, id);
  if (!assignment)
    return Response.json(
      { error: "Homework or assignment not found." },
      { status: 404 },
    );
  const item = await env.DB.prepare(
    "SELECT a.r2_key,a.original_name,a.content_type FROM assignment_attachments aa JOIN storage_assets a ON a.id=aa.asset_id WHERE aa.id=?1 AND aa.assignment_id=?2 AND aa.organization_id=?3",
  )
    .bind(attachmentId, id, auth.organizationId)
    .first<{ r2_key: string; original_name: string; content_type: string }>();
  if (!item)
    return Response.json({ error: "File not found." }, { status: 404 });
  const object = await env.BUCKET.get(item.r2_key);
  if (!object)
    return Response.json(
      { error: "Stored file is unavailable." },
      { status: 404 },
    );
  const preview =
      new URL(request.url).searchParams.get("preview") === "1" &&
      (item.content_type.startsWith("image/") ||
        item.content_type === "application/pdf"),
    safeName = item.original_name.replace(/["\\\r\n]/g, "_");
  return new Response(object.body as unknown as ReadableStream<Uint8Array>, {
    headers: {
      "content-type": item.content_type,
      "content-disposition": `${preview ? "inline" : "attachment"}; filename="${safeName}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const origin = requireSameOrigin(request);
  if (origin) return origin;
  const auth = await authorize("assignments.manage");
  if (!auth)
    return Response.json(
      { error: "You do not have permission to remove files." },
      { status: 403 },
    );
  const { id } = await params,
    attachmentId = new URL(request.url).searchParams.get("attachmentId") || "",
    assignment = await assignmentFor(auth, id);
  if (!assignment)
    return Response.json(
      { error: "Homework or assignment not found." },
      { status: 404 },
    );
  const item = await env.DB.prepare(
    "SELECT aa.asset_id,a.r2_key FROM assignment_attachments aa JOIN storage_assets a ON a.id=aa.asset_id WHERE aa.id=?1 AND aa.assignment_id=?2 AND aa.organization_id=?3",
  )
    .bind(attachmentId, id, auth.organizationId)
    .first<{ asset_id: string; r2_key: string }>();
  if (!item)
    return Response.json({ error: "File not found." }, { status: 404 });
  await env.DB.batch([
    env.DB.prepare(
      "DELETE FROM assignment_attachments WHERE id=?1 AND assignment_id=?2 AND organization_id=?3",
    ).bind(attachmentId, id, auth.organizationId),
    env.DB.prepare(
      "DELETE FROM storage_assets WHERE id=?1 AND organization_id=?2",
    ).bind(item.asset_id, auth.organizationId),
    env.DB.prepare(
      "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'assignment.attachment.delete','assignment',?5,'success')",
    ).bind(
      crypto.randomUUID(),
      auth.organizationId,
      assignment.campus_id,
      auth.userId,
      id,
    ),
  ]);
  await env.BUCKET.delete(item.r2_key);
  return Response.json({ ok: true });
}
