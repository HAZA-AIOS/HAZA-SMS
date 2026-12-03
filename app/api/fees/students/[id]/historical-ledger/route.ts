import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../../../../lib/authorization";
import { enforceRateLimit, requireSameOrigin, safeMetadata } from "../../../../../../lib/security";
import { ensureImportedLedgerRemovalSchema } from "../../../../../../lib/imported-ledger";

export const dynamic = "force-dynamic";

type LedgerRow = {
  id: string;
  source_reference: string;
  transaction_date: string;
  transaction_type: string;
  description: string;
  debit: number;
  credit: number;
  running_balance: number;
  created_at: number;
  deleted_at: number | null;
  deleted_reason: string | null;
  created_by_name: string | null;
  deleted_by_name: string | null;
};

const clean = (value: unknown, limit = 500) =>
  typeof value === "string" ? value.trim().slice(0, limit) : "";

async function managerContext(request?: Request) {
  const auth = await authorize("fees.manage");
  if (!auth) return { response: Response.json({ error: "Fee management permission is required." }, { status: 403 }) };
  const campusId = auth.activeCampusId ?? null;
  if (!campusId && (request || !auth.organizationWide)) return { response: Response.json({ error: "Select a campus." }, { status: 400 }) };
  const denied = campusId && await requireCampusAccess(auth, campusId, "fees.manage");
  if (denied) return { response: denied };
  if (request) {
    const origin = requireSameOrigin(request);
    if (origin) return { response: origin };
    if (!(await enforceRateLimit(auth, "fees.imported-ledger", 40, 300))) {
      return { response: Response.json({ error: "Too many ledger-management requests. Please wait and try again." }, { status: 429 }) };
    }
  }
  return { auth, campusId };
}

async function scopedStudent(id: string, organizationId: string, campusId: string | null) {
  return env.DB.prepare(
    `SELECT s.id,s.admission_number,trim(s.first_name||' '||coalesce(s.last_name,'')) student_name,
      s.enrollment_status
     FROM students s
     WHERE s.id=?1 AND s.organization_id=?2
       AND (?3 IS NULL OR s.home_campus_id=?3 OR EXISTS(
         SELECT 1 FROM student_historical_ledger_entries h
         WHERE h.organization_id=s.organization_id AND h.student_id=s.id AND h.campus_id=?3
       )) LIMIT 1`,
  ).bind(id, organizationId, campusId).first<Record<string, unknown>>();
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const context = await managerContext();
  if (context.response) return context.response;
  await ensureImportedLedgerRemovalSchema();
  const { id } = await params;
  const student = await scopedStudent(id, context.auth.organizationId, context.campusId);
  if (!student) return Response.json({ error: "Student was not found in this campus." }, { status: 404 });

  const includeRemoved = new URL(request.url).searchParams.get("includeRemoved") === "1";
  const entries = await env.DB.prepare(
    `SELECT h.id,h.source_reference,h.transaction_date,h.transaction_type,h.description,h.debit,h.credit,
      h.running_balance,h.created_at,h.deleted_at,h.deleted_reason,created.display_name created_by_name,
      removed.display_name deleted_by_name
     FROM student_historical_ledger_entries h
     LEFT JOIN users created ON created.id=h.created_by
     LEFT JOIN users removed ON removed.id=h.deleted_by
     WHERE h.organization_id=?1 AND (?2 IS NULL OR h.campus_id=?2) AND h.student_id=?3
       ${includeRemoved ? "" : "AND h.deleted_at IS NULL"}
     ORDER BY h.transaction_date,h.created_at,h.id LIMIT 2000`,
  ).bind(context.auth.organizationId, context.campusId, id).all<LedgerRow>();

  return Response.json(
    { student, campusId: context.campusId, includeRemoved, entries: entries.results, canManage: Boolean(context.campusId) },
    { headers: { "cache-control": "private, no-store" } },
  );
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const context = await managerContext(request);
  if (context.response) return context.response;
  await ensureImportedLedgerRemovalSchema();
  const { id } = await params;
  const student = await scopedStudent(id, context.auth.organizationId, context.campusId);
  if (!student) return Response.json({ error: "Student was not found in this campus." }, { status: 404 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const mode = clean(body?.mode, 20), reason = clean(body?.reason);
  const requestedIds = Array.isArray(body?.entryIds)
    ? [...new Set(body.entryIds.map((value) => clean(value, 80)).filter(Boolean))]
    : [];
  if (!reason || reason.length < 3) return Response.json({ error: "Enter a reason of at least three characters." }, { status: 400 });
  if (mode !== "selected" && mode !== "all") return Response.json({ error: "Choose selected rows or the full imported ledger." }, { status: 400 });
  if (mode === "selected" && (!requestedIds.length || requestedIds.length > 2000)) {
    return Response.json({ error: "Select between 1 and 2000 imported rows." }, { status: 400 });
  }

  const rows = await env.DB.prepare(
    `SELECT id,source_reference,debit,credit FROM student_historical_ledger_entries
     WHERE organization_id=?1 AND campus_id=?2 AND student_id=?3 AND deleted_at IS NULL
       ${mode === "selected" ? "AND id IN (SELECT value FROM json_each(?4))" : ""}
     ORDER BY transaction_date,created_at,id`,
  ).bind(...(mode === "selected"
    ? [context.auth.organizationId, context.campusId, id, JSON.stringify(requestedIds)]
    : [context.auth.organizationId, context.campusId, id])).all<{ id: string; source_reference: string; debit: number; credit: number }>();
  const targets = rows.results;
  if (!targets.length) return Response.json({ error: "No active imported ledger rows matched this request." }, { status: 404 });
  if (mode === "selected" && targets.length !== requestedIds.length) {
    return Response.json({ error: "One or more selected rows are no longer active for this student. Refresh the ledger and try again." }, { status: 409 });
  }

  const ids = targets.map((row) => row.id), now = Date.now(), debit = targets.reduce((sum, row) => sum + Number(row.debit || 0), 0), credit = targets.reduce((sum, row) => sum + Number(row.credit || 0), 0);
  const update = env.DB.prepare(
    `UPDATE student_historical_ledger_entries
     SET deleted_at=?1,deleted_by=?2,deleted_reason=?3
     WHERE organization_id=?4 AND campus_id=?5 AND student_id=?6 AND deleted_at IS NULL
       AND id IN (SELECT value FROM json_each(?7))`,
  ).bind(now, context.auth.userId, reason, context.auth.organizationId, context.campusId, id, JSON.stringify(ids));
  const audit = env.DB.prepare(
    `INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json)
     VALUES (?1,?2,?3,?4,'fee.imported_ledger.remove','student',?5,'success',?6)`,
  ).bind(
    crypto.randomUUID(), context.auth.organizationId, context.campusId, context.auth.userId, id,
    safeMetadata({ mode, rowCount: targets.length, sourceReferences: targets.map((row) => row.source_reference), debit, credit, netRemoved: debit - credit, reason }),
  );
  await env.DB.batch([update, audit]);
  return Response.json({ ok: true, mode, removedRows: targets.length, debit, credit, netRemoved: debit - credit });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const context = await managerContext(request);
  if (context.response) return context.response;
  await ensureImportedLedgerRemovalSchema();
  const { id } = await params;
  const student = await scopedStudent(id, context.auth.organizationId, context.campusId);
  if (!student) return Response.json({ error: "Student was not found in this campus." }, { status: 404 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const mode = clean(body?.mode, 20), reason = clean(body?.reason);
  const requestedIds = Array.isArray(body?.entryIds)
    ? [...new Set(body.entryIds.map((value) => clean(value, 80)).filter(Boolean))]
    : [];
  if (!reason || reason.length < 3) return Response.json({ error: "Enter a reason of at least three characters." }, { status: 400 });
  if (mode !== "selected" && mode !== "all") return Response.json({ error: "Choose selected rows or the full imported ledger." }, { status: 400 });
  if (mode === "selected" && (!requestedIds.length || requestedIds.length > 2000)) {
    return Response.json({ error: "Select between 1 and 2000 removed rows." }, { status: 400 });
  }

  const rows = await env.DB.prepare(
    `SELECT id,source_reference,debit,credit FROM student_historical_ledger_entries
     WHERE organization_id=?1 AND campus_id=?2 AND student_id=?3 AND deleted_at IS NOT NULL
       ${mode === "selected" ? "AND id IN (SELECT value FROM json_each(?4))" : ""}
     ORDER BY transaction_date,created_at,id`,
  ).bind(...(mode === "selected"
    ? [context.auth.organizationId, context.campusId, id, JSON.stringify(requestedIds)]
    : [context.auth.organizationId, context.campusId, id])).all<{ id: string; source_reference: string; debit: number; credit: number }>();
  const targets = rows.results;
  if (!targets.length) return Response.json({ error: "No removed imported ledger rows matched this request." }, { status: 404 });
  if (mode === "selected" && targets.length !== requestedIds.length) {
    return Response.json({ error: "One or more selected rows are no longer removed for this student. Refresh and try again." }, { status: 409 });
  }

  const ids = targets.map((row) => row.id), debit = targets.reduce((sum, row) => sum + Number(row.debit || 0), 0), credit = targets.reduce((sum, row) => sum + Number(row.credit || 0), 0);
  const update = env.DB.prepare(
    `UPDATE student_historical_ledger_entries
     SET deleted_at=NULL,deleted_by=NULL,deleted_reason=NULL
     WHERE organization_id=?1 AND campus_id=?2 AND student_id=?3 AND deleted_at IS NOT NULL
       AND id IN (SELECT value FROM json_each(?4))`,
  ).bind(context.auth.organizationId, context.campusId, id, JSON.stringify(ids));
  const audit = env.DB.prepare(
    `INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json)
     VALUES (?1,?2,?3,?4,'fee.imported_ledger.restore','student',?5,'success',?6)`,
  ).bind(
    crypto.randomUUID(), context.auth.organizationId, context.campusId, context.auth.userId, id,
    safeMetadata({ mode, rowCount: targets.length, sourceReferences: targets.map((row) => row.source_reference), debit, credit, reason }),
  );
  await env.DB.batch([update, audit]);
  return Response.json({ ok: true, mode, restoredRows: targets.length, debit, credit });
}
