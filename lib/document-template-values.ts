import { env } from "cloudflare:workers";
import type { AuthzContext } from "./authorization";
import { reportMoney } from "./report-identity";
import { loadReportIdentity } from "./report-identity";
import {
  documentText as esc,
  dateInWords,
  signatureFields,
  type TemplateDesign,
} from "./document-template-design";
import { TemplateError } from "./document-template-access";
export async function documentPeople(
  auth: AuthzContext,
  campus: string,
  audience: string,
  q: string,
  classId = "",
  sectionId = "",
  yearId = "",
  offset = 0,
  ids: string[] = [],
) {
  if (audience === "general") return [];
  if (audience === "staff" && !auth.permissions.has("staff.view"))
    throw new TemplateError("Employee access is required.", 403);
  if (audience === "student" && !auth.permissions.has("students.view"))
    throw new TemplateError("Student access is required.", 403);
  const binds = [
    auth.organizationId,
    campus,
    q,
    JSON.stringify(ids),
    classId,
    sectionId,
    yearId,
    offset,
  ];
  const student = `SELECT s.id,s.admission_number number,trim(s.first_name||' '||coalesce(s.last_name,'')) name,s.enrollment_status status
 FROM students s WHERE s.organization_id=?1 AND (?2='' OR s.home_campus_id=?2) AND (?3='' OR instr(lower(s.first_name||' '||coalesce(s.last_name,'')||' '||s.admission_number),lower(?3))>0)
 AND (?4='[]' OR s.id IN (SELECT value FROM json_each(?4)))
 AND ((?5='' AND ?6='' AND ?7='') OR EXISTS(SELECT 1 FROM enrollments e WHERE e.organization_id=?1 AND e.student_id=s.id AND e.campus_id=s.home_campus_id AND e.status='active' AND (?5='' OR e.class_id=?5) AND (?6='' OR e.section_id=?6) AND (?7='' OR e.academic_year_id=?7)))
 ORDER BY name,number,s.id LIMIT 101 OFFSET ?8`;
  const staff = `SELECT s.id,s.employee_number number,trim(s.first_name||' '||coalesce(s.last_name,'')) name,s.status FROM staff s WHERE s.organization_id=?1
 AND (?2='' OR s.campus_id=?2) AND (?3='' OR instr(lower(s.first_name||' '||coalesce(s.last_name,'')||' '||s.employee_number),lower(?3))>0)
 AND (?4='[]' OR s.id IN (SELECT value FROM json_each(?4))) AND (?5='' AND ?6='' AND ?7='') ORDER BY name,number,s.id LIMIT 101 OFFSET ?8`;
  return (
    await env.DB.prepare(audience === "student" ? student : staff)
      .bind(...binds)
      .all<{ id: string; number: string; name: string; status: string }>()
  ).results;
}
export async function templateValues(
  auth: AuthzContext,
  campus: string,
  design: TemplateDesign,
  id: string,
  issueDate: string,
  serial: string,
  custom: Record<string, string>,
  assessmentId: string,
) {
  const identity = await loadReportIdentity(
    env.DB,
    auth.organizationId,
    campus,
  );
  const values: Record<string, string> = {
    ...identity,
    issue_date: issueDate,
    serial,
    name: "",
    number: "",
    guardian: "",
    dob: "",
    dob_words: "",
    admitted: "",
    joined: "",
    left: "",
    class: "",
    section: "",
    year: "",
    designation: "",
    department: "",
  };
  let photoId = "";
  if (design.audience === "student" && id) {
    const row = await env.DB.prepare(
      `SELECT s.*,trim(s.first_name||' '||coalesce(s.last_name,'')) name,s.admission_number number,
   (SELECT trim(g.first_name||' '||coalesce(g.last_name,'')) FROM student_guardians sg JOIN guardians g ON g.id=sg.guardian_id AND g.organization_id=s.organization_id WHERE sg.student_id=s.id ORDER BY sg.is_primary DESC,g.id LIMIT 1) guardian
   FROM students s WHERE s.organization_id=?1 AND s.home_campus_id=?2 AND s.id=?3`,
    )
      .bind(auth.organizationId, campus, id)
      .first<Record<string, string>>();
    if (!row)
      throw new TemplateError("Student unavailable in this campus.", 404);
    const placement = await env.DB.prepare(
      `SELECT c.name class,se.name section,y.name year,e.ended_on,e.status,e.roll_number FROM enrollments e
   LEFT JOIN classes c ON c.id=e.class_id AND c.organization_id=e.organization_id LEFT JOIN sections se ON se.id=e.section_id AND se.organization_id=e.organization_id
   LEFT JOIN academic_years y ON y.id=e.academic_year_id AND y.organization_id=e.organization_id
   WHERE e.organization_id=?1 AND e.campus_id=?2 AND e.student_id=?3 ORDER BY e.status='active' DESC,coalesce(e.enrolled_on,'') DESC,e.updated_at DESC,e.id LIMIT 1`,
    )
      .bind(auth.organizationId, campus, id)
      .first<Record<string, string>>();
    Object.assign(values, {
      conduct: "",
      dues: "",
      name: row.name,
      number: row.number,
      guardian: row.guardian || "",
      dob: row.date_of_birth || "",
      dob_words: dateInWords(row.date_of_birth),
      admitted: row.admitted_on || "",
      class: placement?.class || "",
      section: placement?.section || "",
      custom_roll_number: placement?.roll_number || "",
      year: placement?.year || "",
      left:
        placement && ["withdrawn", "graduated"].includes(placement.status)
          ? placement.ended_on || ""
          : "",
    });
    if (design.editableFields?.includes("dues") && auth.permissions.has("fees.print")) {
      const balances = await env.DB.prepare(`SELECT
        coalesce((SELECT sum(balance_amount) FROM fee_invoices WHERE organization_id=?1 AND campus_id=?2 AND student_id=?3 AND status!='void'),0) invoices,
        coalesce((SELECT sum(debit-credit) FROM student_historical_ledger_entries WHERE organization_id=?1 AND campus_id=?2 AND student_id=?3 AND deleted_at IS NULL),0) historical,
        EXISTS(SELECT 1 FROM fee_invoices WHERE organization_id=?1 AND campus_id=?2 AND student_id=?3 AND status!='void' AND invoice_number LIKE 'LEGACY-BALANCE-%') carried`)
        .bind(auth.organizationId, campus, id).first<{invoices:number;historical:number;carried:number}>();
      const due = Number(balances?.invoices || 0) + Math.max(0, Number(row.opening_balance_due || 0), balances?.carried ? 0 : Number(balances?.historical || 0));
      values.dues = due > 0 ? reportMoney(due, identity.currency) : "Nil";
    }
    photoId = row.photo_asset_id || "";
    if (assessmentId) {
      if (
        !auth.permissions.has("examinations.view") ||
        !auth.permissions.has("result_cards.print")
      )
        throw new TemplateError("Examination access is required.", 403);
      const marks = await env.DB.prepare(
        `SELECT su.name subject,a.maximum_marks,m.obtained_marks,m.grade_label,m.is_absent,m.teacher_remarks
    FROM assessments base JOIN assessments a ON a.organization_id=base.organization_id AND a.campus_id=base.campus_id AND a.academic_year_id=base.academic_year_id AND a.class_id=base.class_id AND a.section_id IS base.section_id AND a.term_id IS base.term_id AND a.examination_type_id=base.examination_type_id
    JOIN subjects su ON su.id=a.subject_id AND su.organization_id=a.organization_id LEFT JOIN assessment_marks m ON m.assessment_id=a.id AND m.organization_id=a.organization_id AND m.campus_id=a.campus_id AND m.student_id=?3
    WHERE base.organization_id=?1 AND base.campus_id=?2 AND base.id=?4 AND base.status='published' AND a.status='published'
    AND EXISTS(SELECT 1 FROM enrollments e WHERE e.organization_id=?1 AND e.campus_id=?2 AND e.student_id=?3 AND e.academic_year_id=base.academic_year_id AND e.class_id=base.class_id AND (base.section_id IS NULL OR e.section_id=base.section_id))
    ORDER BY su.name,a.title,a.id`,
      )
        .bind(auth.organizationId, campus, id, assessmentId)
        .all<Record<string, unknown>>();
      if (!marks.results.length)
        throw new TemplateError(
          "No published results match this student and examination.",
        );
      const exam = await env.DB.prepare(
        "SELECT a.title exam,c.name class,s.name section,y.name year FROM assessments a JOIN classes c ON c.id=a.class_id AND c.organization_id=a.organization_id LEFT JOIN sections s ON s.id=a.section_id AND s.organization_id=a.organization_id JOIN academic_years y ON y.id=a.academic_year_id AND y.organization_id=a.organization_id WHERE a.organization_id=?1 AND a.id=?2 AND a.campus_id=?3 AND a.status='published'",
      )
        .bind(auth.organizationId, assessmentId, campus)
        .first<Record<string, string>>();
      if (exam)
        Object.assign(values, {
          exam: exam.exam || "",
          class: exam.class || "",
          section: exam.section || "",
          year: exam.year || "",
        });
      const rows = marks.results
        .map(
          (r) =>
            "<tr>" +
            [
              r.subject,
              r.maximum_marks,
              r.is_absent ? "Absent" : r.obtained_marks,
              r.grade_label,
              r.teacher_remarks,
            ]
              .map((v) => "<td>" + esc(v) + "</td>")
              .join("") +
            "</tr>",
        )
        .join("");
      const scored = marks.results.filter(
        (r) => !r.is_absent && r.obtained_marks !== null,
      );
      const maximum = marks.results.reduce(
          (n, r) => n + Number(r.maximum_marks || 0),
          0,
        ),
        obtained = scored.reduce(
          (n, r) => n + Number(r.obtained_marks || 0),
          0,
        );
      Object.assign(values, {
        maximum_marks: maximum ? String(maximum) : "",
        obtained_marks: scored.length ? String(obtained) : "",
        percentage: maximum && marks.results.every(r => r.is_absent || r.obtained_marks !== null)
          ? Math.round((obtained / maximum) * 10000) / 100 + "%"
          : "",
      });
      values.results_html =
        "<table><thead><tr>" +
        ["Subject", "Maximum", "Obtained", "Grade", "Remarks"]
          .map((v) => "<th>" + v + "</th>")
          .join("") +
        "</tr></thead><tbody>" +
        rows +
        "</tbody></table>" +
        (maximum
          ? "<p>Total " +
            esc(values.obtained_marks) +
            " / " +
            esc(values.maximum_marks) +
            " · " +
            esc(values.percentage) +
            "</p>"
          : "");
    }
  }
  if (design.audience === "staff" && id) {
    const r = await env.DB.prepare(
      "SELECT *,trim(first_name||' '||coalesce(last_name,'')) name FROM staff WHERE organization_id=?1 AND campus_id=?2 AND id=?3",
    )
      .bind(auth.organizationId, campus, id)
      .first<Record<string, string>>();
    if (!r)
      throw new TemplateError("Employee unavailable in this campus.", 404);
    Object.assign(values, {
      guardian: r.father_name || "",
      name: r.name,
      number: r.employee_number,
      dob: r.date_of_birth || "",
      dob_words: dateInWords(r.date_of_birth),
      joined: r.joined_on || "",
      left: r.left_on || "",
      designation: r.designation || "",
      department: r.department || "",
    });
    photoId = r.photo_asset_id || "";
  }
  if (!values.year && design.editableFields?.includes("year")) {
    const currentYear = await env.DB.prepare("SELECT name FROM academic_years WHERE organization_id=?1 AND is_current=1 ORDER BY starts_on DESC,id LIMIT 1").bind(auth.organizationId).first<{name:string}>();
    values.year = currentYear?.name || "";
  }
  // Only explicitly editable document wording can override recorded values.
  for (const key of ["award", "reason", "remarks", ...design.customFields])
    values[key] = custom[key] || values[key] || "";
  for (const key of design.editableFields || []) {
    if (custom[key]?.trim()) values[key] = custom[key].trim();
  }
  if (design.audience === "general") values.name = custom.name || "";
  return { values, photoId, identity };
}
export async function officialTemplateImages(
  auth: AuthzContext,
  campus: string,
  design: TemplateDesign,
  photoId: string,
) {
  const wanted = new Set([
    "logo",
    ...design.signatures,
    ...design.fields.map((f) => f.key),
  ]);
  const out: Record<string, { key: string; type: string }> = {};
  const settings = await env.DB.prepare(
    "SELECT use_school_logo1,use_school_principal_signature FROM campus_settings WHERE campus_id=?1",
  )
    .bind(campus)
    .first<{
      use_school_logo1: number;
      use_school_principal_signature: number;
    }>();
  for (const slot of [
    "logo",
    "photo",
    "award_first",
    "award_second",
    "award_third",
    ...signatureFields,
  ]) {
    if (!wanted.has(slot)) continue;
    const type = slot === "logo" ? "logo_primary" : slot;
    if (
      signatureFields.includes(slot) &&
      !auth.permissions.has("templates.issue")
    )
      continue;
    const controlled = slot === "logo" || slot === "principal_signature";
    const forceCampus =
      (slot === "logo" && settings?.use_school_logo1 === 0) ||
      (slot === "principal_signature" &&
        settings?.use_school_principal_signature === 0);
    const row =
      slot === "photo"
        ? photoId
          ? await env.DB.prepare(
              "SELECT r2_key,content_type FROM storage_assets WHERE organization_id=?1 AND id=?2 AND campus_id=?3 AND content_type IN ('image/png','image/jpeg')",
            )
              .bind(auth.organizationId, photoId, campus)
              .first<{ r2_key: string; content_type: string }>()
          : null
        : await env.DB.prepare(
            "SELECT r2_key,content_type FROM storage_assets WHERE organization_id=?1 AND asset_type=?2 AND ((?5=1 AND ((?4=1 AND campus_id=?3) OR (?4=0 AND campus_id IS NULL))) OR (?5=0 AND (campus_id=?3 OR campus_id IS NULL))) AND content_type IN ('image/png','image/jpeg') ORDER BY campus_id IS NOT NULL DESC,created_at DESC,rowid DESC LIMIT 1",
          )
            .bind(
              auth.organizationId,
              type,
              campus,
              Number(forceCampus),
              Number(controlled),
            )
            .first<{ r2_key: string; content_type: string }>();
    if (row) out[slot] = { key: row.r2_key, type: row.content_type };
  }
  return out;
}
