import { env } from "cloudflare:workers";
import { requireSameOrigin } from "../../../../lib/security";
import {
  templateAuth,
  scopeCampus,
  templateJson,
  templateFailure,
  TemplateError,
} from "../../../../lib/document-template-access";
export async function GET(request: Request) {
  try {
    const auth = await templateAuth(),
      p = new URL(request.url).searchParams,
      campus = scopeCampus(auth, p.get("campusId"));
    if (p.getAll("ids").length) {
      const ids = [...new Set(p.getAll("ids"))];
      if (ids.length > 50)
        throw new TemplateError("Print up to 50 documents together.");
      const docs = await env.DB.prepare(
        "SELECT id,html,campus_id,cancelled_at FROM issued_documents WHERE organization_id=?1 AND id IN (SELECT value FROM json_each(?2))",
      )
        .bind(auth.organizationId, JSON.stringify(ids))
        .all<{
          id: string;
          html: string;
          campus_id: string;
          cancelled_at: number | null;
        }>();
      if (docs.results.length !== ids.length)
        throw new TemplateError("An issued document is unavailable.", 404);
      for (const doc of docs.results) {
        scopeCampus(auth, doc.campus_id, true);
        if (doc.cancelled_at)
          throw new TemplateError(
            "The selected batch contains a cancelled document.",
            409,
          );
      }
      const ordered = ids.map((id) => docs.results.find((d) => d.id === id)!);
      const styles =
        ordered[0].html.match(/<style>([\s\S]*?)<\/style>/)?.[1] || "";
      const pages = ordered
        .map(
          (d) => d.html.match(/<main class="page">[\s\S]*?<\/main>/)?.[0] || "",
        )
        .join("");
      return new Response(
        '<!doctype html><html><head><meta charset="utf-8"><title>Issued documents</title><style>' +
          styles +
          ".page{break-after:page}.page:last-of-type{break-after:auto}</style></head><body>" +
          pages +
          '<nav class="actions"><button onclick="window.print()">Print / Save PDF</button></nav></body></html>',
        {
          headers: {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "private, no-store",
          },
        },
      );
    }
    if (p.get("id")) {
      const doc = await env.DB.prepare(
        "SELECT html,campus_id,cancelled_at FROM issued_documents WHERE organization_id=?1 AND id=?2",
      )
        .bind(auth.organizationId, p.get("id"))
        .first<{
          html: string;
          campus_id: string;
          cancelled_at: number | null;
        }>();
      if (!doc) throw new TemplateError("Document unavailable.", 404);
      scopeCampus(auth, doc.campus_id, true);
      if (doc.cancelled_at)
        throw new TemplateError(
          "This issued document has been cancelled.",
          409,
        );
      return new Response(doc.html, {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "private, no-store",
        },
      });
    }
    const q = (p.get("q") || "").slice(0, 120),
      offset = Math.max(0, Math.min(100000, Number(p.get("offset")) || 0));
    const rows = await env.DB.prepare(
      "SELECT id,serial,title,category,recipient_name,issue_date,campus_id,cancelled_at,cancellation_reason,template_revision FROM issued_documents WHERE organization_id=?1 AND (?2='' OR campus_id=?2) AND instr(lower(serial||' '||title||' '||recipient_name),lower(?3))>0 ORDER BY created_at DESC,id LIMIT 26 OFFSET ?4",
    )
      .bind(auth.organizationId, campus, q, offset)
      .all();
    return templateJson({
      documents: rows.results.slice(0, 25),
      hasMore: rows.results.length > 25,
    });
  } catch (e) {
    return templateFailure(e);
  }
}
export async function PATCH(request: Request) {
  try {
    const blocked = requireSameOrigin(request);
    if (blocked) return blocked;
    const auth = await templateAuth("templates.issue"),
      body = (await request.json()) as { id: string; reason: string };
    if (
      typeof body.reason !== "string" ||
      !body.reason.trim() ||
      body.reason.length > 500
    )
      throw new TemplateError("Enter a cancellation reason.");
    const doc = await env.DB.prepare(
      "SELECT campus_id FROM issued_documents WHERE organization_id=?1 AND id=?2",
    )
      .bind(auth.organizationId, body.id)
      .first<{ campus_id: string }>();
    if (!doc) throw new TemplateError("Document unavailable.", 404);
    scopeCampus(auth, doc.campus_id, true);
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE issued_documents SET cancelled_at=unixepoch()*1000,cancelled_by=?1,cancellation_reason=?2 WHERE organization_id=?3 AND id=?4 AND cancelled_at IS NULL",
      ).bind(auth.userId, body.reason.trim(), auth.organizationId, body.id),
      env.DB.prepare(
        "INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES(?1,?2,?3,?4,'document.cancel','issued_document',?5,'success')",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        doc.campus_id,
        auth.userId,
        body.id,
      ),
    ]);
    return templateJson({ ok: true });
  } catch (e) {
    return templateFailure(e);
  }
}
