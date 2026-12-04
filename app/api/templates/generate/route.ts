import { env } from "cloudflare:workers";
import { requireSameOrigin } from "../../../../lib/security";
import {
  templateAuth,
  scopeCampus,
  findTemplate,
  templateJson,
  templateFailure,
  TemplateError,
} from "../../../../lib/document-template-access";
import {
  documentPeople,
  templateValues,
  officialTemplateImages,
} from "../../../../lib/document-template-values";
import { renderTemplate } from "../../../../lib/document-template-render";
export async function GET(request: Request) {
  try {
    const auth = await templateAuth("templates.issue"),
      p = new URL(request.url).searchParams,
      campus = scopeCampus(auth, p.get("campusId"), true);
    const sheet = await findTemplate(auth, p.get("templateId") || "");
    if(sheet.config.documentKind)throw new TemplateError("Print this design against an existing voucher or payslip.");
    if (sheet.campus_id && sheet.campus_id !== campus)
      throw new TemplateError("Choose the template's campus.", 403);
    if (p.get("mode") === "assessments") {
      if (!auth.permissions.has("examinations.view"))
        throw new TemplateError("Examination access required.", 403);
      const rows = await env.DB.prepare(
        "SELECT a.id,a.title,c.name class FROM assessments a JOIN classes c ON c.id=a.class_id AND c.organization_id=a.organization_id WHERE a.organization_id=?1 AND a.campus_id=?2 AND a.status='published' ORDER BY a.assessment_date DESC,a.title LIMIT 100",
      )
        .bind(auth.organizationId, campus)
        .all();
      return templateJson({ assessments: rows.results });
    }
    const offset = Math.max(0, Math.min(100000, Number(p.get("offset")) || 0));
    const people = await documentPeople(
      auth,
      campus,
      sheet.config.audience,
      (p.get("q") || "").slice(0, 120),
      p.get("classId") || "",
      p.get("sectionId") || "",
      p.get("yearId") || "",
      offset,
    );
    return templateJson({
      people: people.slice(0, 25),
      hasMore: people.length > 25,
    });
  } catch (e) {
    return templateFailure(e);
  }
}
export async function POST(request: Request) {
  try {
    const blocked = requireSameOrigin(request);
    if (blocked) return blocked;
    const auth = await templateAuth("templates.issue"),
      body = (await request.json()) as Record<string, unknown>;
    const campus = scopeCampus(auth, String(body.campusId || ""), true),
      sheet = await findTemplate(auth, String(body.templateId || ""));
    if(sheet.config.documentKind)throw new TemplateError("Print this design against an existing voucher or payslip.");
    if (sheet.campus_id && sheet.campus_id !== campus)
      throw new TemplateError("Choose the template's campus.", 403);
    if (Number(body.revision) !== sheet.revision)
      throw new TemplateError(
        "Template updated. Reopen it before generating.",
        409,
      );
    const preview = body.preview === true,
      blank = body.blank === true,
      date = String(body.issueDate || "");
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      isNaN(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date
    )
      throw new TemplateError("Choose a valid issue date.");
    if (blank && !preview)
      throw new TemplateError("Blank forms are printed as unissued templates.");
    const ids = Array.isArray(body.recipientIds)
      ? [...new Set(body.recipientIds.map(String))]
      : [];
    if (ids.length > 50)
      throw new TemplateError("Select up to 50 recipients per issue batch.");
    const people =
      sheet.config.audience === "general" || blank
        ? [{ id: "", name: "General document", number: "", status: "" }]
        : await documentPeople(
            auth,
            campus,
            sheet.config.audience,
            "",
            "",
            "",
            "",
            0,
            ids,
          );
    if (
      !blank &&
      sheet.config.audience !== "general" &&
      (!ids.length || people.length !== ids.length)
    )
      throw new TemplateError("Select recipients from the chosen campus.", 403);
    if (preview && people.length !== 1)
      throw new TemplateError("Preview one recipient at a time.");
    if (
      !body.custom ||
      typeof body.custom !== "object" ||
      Array.isArray(body.custom) ||
      Object.keys(body.custom).length > 40
    )
      throw new TemplateError("Enter valid document wording.");
    const custom = Object.fromEntries(
      Object.entries(body.custom).map(([k, v]) => [
        k,
        String(v || "").slice(0, 4000),
      ]),
    );
    if (people.length > 1 && (sheet.config.editableFields || []).some(k => !["conduct", "year"].includes(k) && custom[k]?.trim()))
      throw new TemplateError("Select one recipient for document-specific edits. Bulk issuance uses each student's recorded values.");
    const requestKey = String(body.requestKey || "");
    if (!/^[a-z0-9-]{12,80}$/i.test(requestKey))
      throw new TemplateError("Reopen generation and retry.");
    const canonical = JSON.stringify({
      campus,
      id: sheet.id,
      revision: sheet.revision,
      ids: [...ids].sort(),
      date,
      custom,
      assessmentId: body.assessmentId || "",
    });
    const digest = Array.from(
      new Uint8Array(
        await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(canonical),
        ),
      ),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
    const prior = await env.DB.prepare(
      "SELECT id,request_hash FROM issued_documents WHERE organization_id=?1 AND request_key=?2",
    )
      .bind(auth.organizationId, requestKey)
      .all<{ id: string; request_hash: string }>();
    if (!preview && prior.results.length) {
      if (prior.results.some((r) => r.request_hash !== digest))
        throw new TemplateError(
          "This issuance request has already been used.",
          409,
        );
      return templateJson({ ids: prior.results.map((r) => r.id) });
    }
    const statements = [],
      created: string[] = [],
      files: string[] = [];
    let committed = false;
    try {
      for (const person of people) {
        const id = crypto.randomUUID(),
          serial = preview
            ? ""
            : sheet.config.prefix +
              "-" +
              date.replaceAll("-", "") +
              "-" +
              id.replaceAll("-", "").slice(0, 12).toUpperCase();
        const data = await templateValues(
          auth,
          campus,
          sheet.config,
          person.id,
          date,
          serial,
          custom,
          String(body.assessmentId || ""),
        );
        if (!preview && sheet.config.editableFields?.includes("conduct") && (!data.values.conduct || !data.values.dues))
          throw new TemplateError("Review the conduct remark and fee / dues arrears before issuing the school leaving certificate.");
        if (blank) {
          for (const key of Object.keys(data.values))
            if (
              ![
                "school",
                "campus",
                "address",
                "phone",
                "email",
                "website",
              ].includes(key)
            )
              data.values[key] = "";
        }
        if (
          !blank &&
          sheet.config.category === "Results and progress" &&
          !body.assessmentId
        )
          throw new TemplateError(
            "Select a published examination for result documents.",
          );
        const originals = await officialTemplateImages(
          auth,
          campus,
          sheet.config,
          blank ? "" : data.photoId,
        );
        const images: Record<string, string> = {};
        for (const [slot, asset] of Object.entries(originals)) {
          const obj = await env.BUCKET.get(asset.key);
          if (!obj) continue;
          if (obj.size > 10 * 1024 * 1024)
            throw new TemplateError("An official image exceeds 10 MB.");
          if (preview) {
            const bytes = new Uint8Array(await obj.arrayBuffer());
            let bin = "";
            for (const b of bytes) bin += String.fromCharCode(b);
            images[slot] = "data:" + asset.type + ";base64," + btoa(bin);
          } else {
            const key =
              "organizations/" +
              auth.organizationId +
              "/issued-documents/" +
              id +
              "/" +
              slot;
            await env.BUCKET.put(key, obj.body, {
              httpMetadata: { contentType: asset.type },
            });
            files.push(key);
            images[slot] =
              "/api/templates/files?issueId=" + id + "&slot=" + slot;
          }
        }
        if (sheet.config.bundledBackground)
          images.background = new URL(sheet.config.bundledBackground, request.url).href;
        if (sheet.config.background)
          images.background = new URL(
            "/api/templates/files?templateId=" +
              encodeURIComponent(sheet.id) +
              "&revision=" +
              sheet.revision +
              "&slot=background",
            request.url,
          ).href;
        const html = renderTemplate(sheet.config, data.values, images, preview);
        if (preview)
          return new Response(html, {
            headers: {
              "content-type": "text/html; charset=utf-8",
              "cache-control": "private, no-store",
              "x-frame-options": "SAMEORIGIN",
            },
          });
        statements.push(
          env.DB.prepare(
            "INSERT OR IGNORE INTO issued_documents(id,organization_id,campus_id,serial,template_id,template_revision,title,category,recipient_type,recipient_id,recipient_name,issue_date,request_key,request_hash,recipient_key,html,snapshot_json,issued_by) SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18 WHERE NOT EXISTS(SELECT 1 FROM issued_documents WHERE organization_id=?2 AND request_key=?13 AND request_hash<>?14)",
          ).bind(
            id,
            auth.organizationId,
            campus,
            serial,
            sheet.id,
            sheet.revision,
            sheet.config.title,
            sheet.config.category,
            sheet.config.audience,
            person.id || null,
            data.values.name || person.name,
            date,
            requestKey,
            digest,
            person.id || "general",
            html,
            JSON.stringify({
              design: sheet.config,
              values: data.values,
              images,
            }),
            auth.userId,
          ),
          env.DB.prepare(
            "INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) SELECT ?1,?2,?3,?4,'document.issue','issued_document',?5,'success' WHERE EXISTS(SELECT 1 FROM issued_documents WHERE id=?5 AND organization_id=?2)",
          ).bind(
            crypto.randomUUID(),
            auth.organizationId,
            campus,
            auth.userId,
            id,
          ),
        );
        created.push(id);
      }
      await env.DB.batch(statements);
      committed = true;
      const records = await env.DB.prepare(
        "SELECT id,request_hash FROM issued_documents WHERE organization_id=?1 AND request_key=?2",
      )
        .bind(auth.organizationId, requestKey)
        .all<{ id: string; request_hash: string }>();
      if (records.results.some((r) => r.request_hash !== digest))
        throw new TemplateError("Issuance request changed.", 409);
      const ids = records.results.map((r) => r.id);
      for (const id of created.filter((id) => !ids.includes(id)))
        await env.BUCKET.delete(
          files.filter((k) => k.includes("/" + id + "/")),
        );
      return templateJson({ ids });
    } catch (e) {
      if (!committed && files.length) await env.BUCKET.delete(files);
      throw e;
    }
  } catch (e) {
    return templateFailure(e);
  }
}
