import { env } from "cloudflare:workers";
import type { ReadableStream as WorkerStream } from "@cloudflare/workers-types";
import { requireSameOrigin } from "../../../lib/security";
import {
  templateAuth,
  scopeCampus,
  findTemplate,
  templateJson,
  templateFailure,
  TemplateError,
  auditTemplate,
} from "../../../lib/document-template-access";
import {
  starterTemplates,
  templateCategories,
  documentFields,
  signatureFields,
  validateDesign,
} from "../../../lib/document-template-design";
export async function GET(request: Request) {
  try {
    const auth = await templateAuth(),
      p = new URL(request.url).searchParams,
      campus = scopeCampus(auth, p.get("campusId"));
    if (p.get("id"))
      return templateJson({
        template: await findTemplate(auth, p.get("id")!, true),
      });
    if (p.get("mode") === "options")
      return templateJson({
        categories: templateCategories,
        fields: documentFields,
        signatures: signatureFields,
        campuses: auth.campuses.filter(
          (c) => !auth.activeCampusId || c.id === auth.activeCampusId,
        ),
        campusId: campus,
        allCampuses: auth.organizationWide && !auth.activeCampusId,
        canManage: auth.permissions.has("templates.manage"),
        canIssue: auth.permissions.has("templates.issue"),
        canPrintVouchers: auth.permissions.has("fees.print"), canPrintPayslips: auth.permissions.has("payroll.view"),
        classes: (
          await env.DB.prepare(
            "SELECT c.id,c.name,c.campus_id,c.academic_year_id FROM classes c WHERE c.organization_id=?1 AND (?2='' OR c.campus_id=?2 OR c.campus_id IS NULL) AND c.status='active' ORDER BY c.name",
          )
            .bind(auth.organizationId, campus)
            .all()
        ).results,
        sections: (
          await env.DB.prepare(
            "SELECT id,name,class_id,campus_id FROM sections WHERE organization_id=?1 AND (?2='' OR campus_id=?2) AND status='active' ORDER BY name",
          )
            .bind(auth.organizationId, campus)
            .all()
        ).results,
        years: (
          await env.DB.prepare(
            "SELECT id,name FROM academic_years WHERE organization_id=?1 ORDER BY starts_on DESC",
          )
            .bind(auth.organizationId)
            .all()
        ).results,
      });
    const q = (p.get("q") || "").slice(0, 120),
      offset = Math.max(0, Math.min(100000, Number(p.get("offset")) || 0)),
      archived = p.get("archived") === "1";
    const builtin = archived
      ? []
      : starterTemplates
          .filter((t) =>
            (t.config.title + " " + t.config.category + " " + (t.config.originName || ""))
              .toLowerCase()
              .includes(q.toLowerCase()),
          )
          .filter(t=>p.get("financial")!=="1"||!!t.config.documentKind)
          .filter(
            (t) =>
              p.get("blank") !== "1" || t.config.category === "Blank forms",
          );
    // Keep the established school leaving default, then show the supplied artwork
    // before plain starters so the uploaded designs are discoverable immediately.
    const rank = (t: typeof starterTemplates[number]) => t.id === "starter:student-0" ? 0 : t.id.startsWith("starter:finance-") ? .5 : t.id.startsWith("starter:uploaded-") ? 1 : t.config.bundledBackground ? 2 : 3;
    builtin.sort((a,b) => rank(a)-rank(b));
    const rows = await env.DB.prepare(
      "SELECT id,campus_id,revision,config_json,archived_at FROM document_templates WHERE organization_id=?1 AND (?2='' OR campus_id IS NULL OR campus_id=?2) AND (archived_at IS NOT NULL)=?3 AND instr(lower(title||' '||category||' '||coalesce(json_extract(config_json,'$.originName'),'')),lower(?4))>0 AND (?6=0 OR category='Blank forms') AND (?7=0 OR json_extract(config_json,'$.documentKind') IN ('fee_voucher','payslip')) ORDER BY title,id LIMIT 26 OFFSET ?5",
    )
      .bind(
        auth.organizationId,
        campus,
        Number(archived),
        q,
        Math.max(0, offset - builtin.length),
        Number(p.get("blank") === "1"),
        Number(p.get("financial") === "1"),
      )
      .all<{
        id: string;
        campus_id: string | null;
        revision: number;
        config_json: string;
        archived_at: number | null;
      }>();
    const templates = [
      ...builtin.slice(offset),
      ...rows.results.map((r) => ({ ...r, config: JSON.parse(r.config_json) })),
    ].filter(
      (t) => p.get("blank") !== "1" || t.config.category === "Blank forms",
    );
    return templateJson({
      templates: templates.slice(0, 25),
      hasMore: templates.length > 25,
    });
  } catch (e) {
    return templateFailure(e);
  }
}
export async function POST(request: Request) {
  try {
    const blocked = requireSameOrigin(request);
    if (blocked) return blocked;
    const auth = await templateAuth("templates.manage");
    if (Number(request.headers.get("content-length")) > 37 * 1024 * 1024)
      throw new TemplateError(
        "Choose a source file up to 25 MB and a background up to 10 MB.",
        413,
      );
    const form = await request.formData();
    let design;
    try {
      design = validateDesign(JSON.parse(String(form.get("design") || "{}")));
    } catch (e) {
      throw new TemplateError(
        e instanceof Error ? e.message : "Invalid template design.",
      );
    }
    const existingId = String(form.get("id") || ""),
      prior =
        existingId && !existingId.startsWith("starter:")
          ? await findTemplate(auth, existingId, true)
          : null;
    const campus = prior
      ? prior.campus_id
      : scopeCampus(auth, String(form.get("campusId") || "")) || null;
    if (!campus && !auth.organizationWide)
      throw new TemplateError(
        "School-wide templates require school-wide management access.",
        403,
      );
    if (prior?.archived_at)
      throw new TemplateError("Restore the template before editing.", 409);
    if (prior && prior.revision !== Number(form.get("revision")))
      throw new TemplateError(
        "This template changed. Reopen it before saving.",
        409,
      );
    const id = prior?.id || crypto.randomUUID(),
      revision = (prior?.revision || 0) + 1;
    const copy = String(form.get("copyFrom") || "")
      ? await findTemplate(auth, String(form.get("copyFrom")))
      : null;
    if (copy?.campus_id && copy.campus_id !== campus)
      throw new TemplateError("Copy the template within its campus.", 403);
    const assets = prior?.config || copy?.config;
    design.background = assets?.background;
    design.source = assets?.source;
    design.sourceName = assets?.sourceName;
    design.sourceType = assets?.sourceType;
    if (form.get("removeBackground") === "1") { delete design.background; delete design.bundledBackground; }
    const uploaded: string[] = [];
    try {
      for (const field of ["source", "background"] as const) {
        const file = form.get(field);
        if (!(file instanceof File) || !file.size) continue;
        const limit = (field === "background" ? 10 : 25) * 1024 * 1024;
        if (file.size > limit)
          throw new TemplateError("The " + field + " file is too large.", 413);
        if (field === "background") {
          const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
          if (!(
            (file.type === "image/png" &&
              bytes.join(",") === "137,80,78,71,13,10,26,10") ||
            (file.type === "image/jpeg" &&
              bytes[0] === 255 &&
              bytes[1] === 216 &&
              bytes[2] === 255)
          ))
            throw new TemplateError(
              "Use a PNG or JPEG background, or convert a single-page PDF in the editor.",
            );
        }
        const key =
          "organizations/" +
          auth.organizationId +
          "/templates/" +
          id +
          "/" +
          revision +
          "/" +
          crypto.randomUUID() +
          "/" +
          field;
        await env.BUCKET.put(key, file.stream() as unknown as WorkerStream, {
          httpMetadata: {
            contentType: file.type || "application/octet-stream",
          },
        });
        uploaded.push(key);
        design[field] = key;
        if (field === "background") delete design.bundledBackground;
        if (field === "source") {
          design.sourceName = file.name.slice(0, 180);
          design.sourceType = file.type || "application/octet-stream";
        }
      }
      const encoded = JSON.stringify(design);
      const change = prior
        ? env.DB.prepare(
            "UPDATE document_templates SET title=?1,category=?2,audience=?3,config_json=?4,revision=?5,updated_by=?6,updated_at=unixepoch()*1000 WHERE id=?7 AND organization_id=?8 AND revision=?9 AND archived_at IS NULL",
          ).bind(
            design.title,
            design.category,
            design.audience,
            encoded,
            revision,
            auth.userId,
            id,
            auth.organizationId,
            prior.revision,
          )
        : env.DB.prepare(
            "INSERT INTO document_templates(id,organization_id,campus_id,title,category,audience,revision,config_json,updated_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)",
          ).bind(
            id,
            auth.organizationId,
            campus,
            design.title,
            design.category,
            design.audience,
            revision,
            encoded,
            auth.userId,
          );
      // The immutable version key makes competing writes roll back together.
      const result = await env.DB.batch([
        change,
        env.DB.prepare(
          "INSERT INTO document_template_versions(template_id,revision,organization_id,config_json,created_by) SELECT ?1,?2,?3,?4,?5 FROM document_templates WHERE id=?1 AND organization_id=?3 AND revision=?2 AND config_json=?4 AND archived_at IS NULL",
        ).bind(id, revision, auth.organizationId, encoded, auth.userId),
        auditTemplate(auth, campus, "template.save", id, { revision }),
      ]);
      if (!result[0].meta.changes)
        throw new TemplateError("Template changed. Reopen before saving.", 409);
      return templateJson({ id, revision });
    } catch (e) {
      if (uploaded.length) await env.BUCKET.delete(uploaded);
      throw e;
    }
  } catch (e) {
    return e instanceof SyntaxError
      ? templateJson({ error: "Invalid template details." }, 400)
      : templateFailure(e);
  }
}
export async function PATCH(request: Request) {
  try {
    const blocked = requireSameOrigin(request);
    if (blocked) return blocked;
    const auth = await templateAuth("templates.manage"),
      body = (await request.json()) as {
        id: string;
        action: string;
        revision: number;
      };
    const t = await findTemplate(auth, body.id, true);
    if (t.id.startsWith("starter:"))
      throw new TemplateError(
        "Save a school copy of a starter before changing it.",
      );
    if (!t.campus_id && !auth.organizationWide)
      throw new TemplateError(
        "School-wide management access is required.",
        403,
      );
    if (
      !["archive", "restore"].includes(body.action) ||
      t.revision !== body.revision
    )
      throw new TemplateError(
        "Reopen the template and choose archive or restore.",
        409,
      );
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE document_templates SET archived_at=?1,updated_by=?2 WHERE organization_id=?3 AND id=?4 AND revision=?5",
      ).bind(
        body.action === "archive" ? Date.now() : null,
        auth.userId,
        auth.organizationId,
        t.id,
        t.revision,
      ),
      auditTemplate(auth, t.campus_id, "template." + body.action, t.id),
    ]);
    return templateJson({ ok: true });
  } catch (e) {
    return templateFailure(e);
  }
}
