import { env } from "cloudflare:workers";
import {
  authorize,
  ensureTemplatesAccess,
  type AuthzContext,
} from "./authorization";
import { ensureDocumentTemplates } from "./document-template-schema";
import {
  starterTemplates,
  type TemplateDesign,
} from "./document-template-design";
export const templateJson = (value: unknown, status = 200) =>
  Response.json(value, {
    status,
    headers: { "cache-control": "private, no-store" },
  });
export class TemplateError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export async function templateAuth(permission = "templates.view") {
  let auth = await authorize();
  if (
    !auth ||
    auth.personalStudent ||
    auth.personalParent ||
    auth.linkedStudentId ||
    auth.linkedGuardianId
  )
    throw new TemplateError("Templates access is required.", 403);
  if (!auth.permissions.has(permission)) {
    await ensureTemplatesAccess(auth.organizationId);
    auth = await authorize();
  }
  if (!auth || !auth.permissions.has(permission))
    throw new TemplateError("Templates permission is required.", 403);
  await ensureDocumentTemplates(env.DB);
  return auth;
}
export function scopeCampus(
  auth: AuthzContext,
  value: string | null,
  required = false,
) {
  const campus = auth.activeCampusId || value || "";
  if (
    (value && auth.activeCampusId && value !== auth.activeCampusId) ||
    (campus && !auth.allowedCampusIds.has(campus)) ||
    (!campus && (!auth.organizationWide || required))
  )
    throw new TemplateError("Choose an authorized campus.", 403);
  return campus;
}
export function canReadTemplate(auth: AuthzContext, campus: string | null) {
  return (
    !campus ||
    ((!auth.activeCampusId || auth.activeCampusId === campus) &&
      auth.allowedCampusIds.has(campus))
  );
}
export type SavedTemplate = {
  id: string;
  campus_id: string | null;
  revision: number;
  config: TemplateDesign;
  archived_at: number | null;
};
export async function findTemplate(
  auth: AuthzContext,
  id: string,
  archived = false,
): Promise<SavedTemplate> {
  const builtin = starterTemplates.find((t) => t.id === id);
  if (builtin) return builtin;
  const row = await env.DB.prepare(
    "SELECT id,campus_id,revision,config_json,archived_at FROM document_templates WHERE organization_id=?1 AND id=?2",
  )
    .bind(auth.organizationId, id)
    .first<{
      id: string;
      campus_id: string | null;
      revision: number;
      config_json: string;
      archived_at: number | null;
    }>();
  if (
    !row ||
    !canReadTemplate(auth, row.campus_id) ||
    (!archived && row.archived_at)
  )
    throw new TemplateError("Template unavailable.", 404);
  return { ...row, config: JSON.parse(row.config_json) };
}
export function templateFailure(error: unknown) {
  if (error instanceof TemplateError)
    return templateJson({ error: error.message }, error.status);
  console.error(
    "document_template_failed",
    error instanceof Error ? error.message : "unknown",
  );
  return templateJson(
    { error: "The document operation could not be completed. Please retry." },
    503,
  );
}
export function auditTemplate(
  auth: AuthzContext,
  campus: string | null,
  action: string,
  id: string,
  metadata: unknown = {},
) {
  return env.DB.prepare(
    "INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES(?1,?2,?3,?4,?5,'document_template',?6,'success',?7)",
  ).bind(
    crypto.randomUUID(),
    auth.organizationId,
    campus,
    auth.userId,
    action,
    id,
    JSON.stringify(metadata),
  );
}
