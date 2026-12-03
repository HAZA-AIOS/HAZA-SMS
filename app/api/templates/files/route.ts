import { env } from "cloudflare:workers";
import { signatureFields } from "../../../../lib/document-template-design";
import {
  templateAuth,
  scopeCampus,
  findTemplate,
  templateFailure,
  TemplateError,
} from "../../../../lib/document-template-access";
export async function GET(request: Request) {
  try {
    const auth = await templateAuth(),
      p = new URL(request.url).searchParams,
      issue = p.get("issueId"),
      slot = p.get("slot") || "source";
    let key = "",
      type = "",
      name = "template";
    if (issue) {
      if (
        !signatureFields.includes(slot) &&
        ![
          "logo",
          "photo",
          "award_first",
          "award_second",
          "award_third",
        ].includes(slot)
      )
        throw new TemplateError("File unavailable.", 404);
      const doc = await env.DB.prepare(
        "SELECT campus_id FROM issued_documents WHERE organization_id=?1 AND id=?2",
      )
        .bind(auth.organizationId, issue)
        .first<{ campus_id: string }>();
      if (!doc) throw new TemplateError("Document unavailable.", 404);
      scopeCampus(auth, doc.campus_id, true);
      key =
        "organizations/" +
        auth.organizationId +
        "/issued-documents/" +
        issue +
        "/" +
        slot;
    } else {
      if (!["source", "background"].includes(slot))
        throw new TemplateError("File unavailable.", 404);
      const t = await findTemplate(auth, p.get("templateId") || "", true),
        revision = Number(p.get("revision") || t.revision);
      const old = await env.DB.prepare(
        "SELECT config_json FROM document_template_versions WHERE organization_id=?1 AND template_id=?2 AND revision=?3",
      )
        .bind(auth.organizationId, t.id, revision)
        .first<{ config_json: string }>();
      const config = old
        ? JSON.parse(old.config_json)
        : revision === t.revision
          ? t.config
          : null;
      if (!config || !config[slot])
        throw new TemplateError("File unavailable.", 404);
      key = config[slot];
      type =
        slot === "source"
          ? config.sourceType || "application/octet-stream"
          : "";
      name = config.sourceName || "background.png";
    }
    const obj = await env.BUCKET.get(key);
    if (!obj) throw new TemplateError("File unavailable.", 404);
    const mime = obj.httpMetadata?.contentType || type || "image/png";
    return new Response(obj.body as unknown as ReadableStream, {
      headers: {
        "content-type": mime,
        "content-disposition":
          slot === "source"
            ? "attachment; filename*=UTF-8''" + encodeURIComponent(name)
            : "inline",
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
        "content-security-policy": "sandbox",
      },
    });
  } catch (e) {
    return templateFailure(e);
  }
}
