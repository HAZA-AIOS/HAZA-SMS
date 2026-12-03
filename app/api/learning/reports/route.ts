import {loadReportIdentity} from "../../../../lib/report-identity";
import {registerReport} from "../../../../lib/register-report";
import { env } from "cloudflare:workers";
import { authorize, canAccessCampus } from "../../../../lib/authorization";
import { enforceRateLimit, safeMetadata } from "../../../../lib/security";
import { reportDefinitions, reportQuery, reportFilterKeys, reportCsv, type ReportKind, type ReportFilters, type ReportRow } from "../../../../lib/lms-reports";
export const dynamic = "force-dynamic";
const headers = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" };
const error = (message: string, status: number) => Response.json({ error: message }, { status, headers });

export async function GET(request: Request) {
  const auth = await authorize("learning.view");
  if (!auth || auth.linkedStudentId || auth.linkedGuardianId) return error("Staff reporting access is required.", 403);
  if (!auth.permissions.has("lms.analytics.view") && !(auth.linkedStaffId && auth.permissions.has("lms.plan"))) return error("LMS reporting permission is required.", 403);
  const params = new URL(request.url).searchParams;
  const format = params.get("format") || "json", optionsOnly = params.get("options") === "1";
  if (!["json", "csv", "print"].includes(format)) return error("Unsupported report format.", 400);
  const kind = (params.get("report") || "engagement") as ReportKind;
  if (!Object.hasOwn(reportDefinitions, kind)) return error("Unknown report.", 400);
  const f = Object.fromEntries(reportFilterKeys.map(key => [key, (params.get(key) || "").trim().slice(0, 100)])) as ReportFilters;
  if (f.campusId && (!canAccessCampus(auth, f.campusId) || (auth.activeCampusId && f.campusId !== auth.activeCampusId))) return error("Campus is outside your authorized scope.", 403);
  f.campusId = auth.activeCampusId || f.campusId;
  if (!await enforceRateLimit(auth, format === "json" ? "lms.reports.view" : "lms.reports.export", format === "json" ? 60 : 10, 300)) return error("Too many report requests. Please try again shortly.", 429);
  try {
    let term: { starts_on: string; ends_on: string; academic_year_id: string; name: string } | undefined;
    if (f.termId) {
      const row = await env.DB.prepare("SELECT starts_on,ends_on,academic_year_id,name FROM academic_terms WHERE id=?1 AND organization_id=?2").bind(f.termId, auth.organizationId).first<typeof term>();
      if (!row || f.academicYearId && f.academicYearId !== row.academic_year_id) return error("Select a term in the chosen academic year.", 400);
      term = row; f.academicYearId = row.academic_year_id;
    }
    const q = reportQuery(auth, f, term);
    if (optionsOnly) {
      // Retrieve only authorized academic scopes; do not return a school-wide student directory.
      const [classes, years, terms, subjects, sections] = await Promise.all([
        env.DB.prepare(`${q.cte} SELECT id,CASE WHEN grade_name IS NULL THEN name ELSE grade_name||' — '||name END name,campus_id,academic_year_id,grade_level_id,grade_name FROM scoped_classes ORDER BY name`).bind(...q.values).all(),
        env.DB.prepare(`${q.cte} SELECT DISTINCT y.id,y.name,y.is_current FROM academic_years y JOIN scoped_classes c ON c.academic_year_id=y.id WHERE y.organization_id=?1 ORDER BY y.is_current DESC,y.name DESC`).bind(...q.values).all(),
        env.DB.prepare(`${q.cte} SELECT DISTINCT t.id,t.name,t.academic_year_id FROM academic_terms t JOIN scoped_classes c ON c.academic_year_id=t.academic_year_id WHERE t.organization_id=?1 ORDER BY t.starts_on`).bind(...q.values).all(),
        env.DB.prepare(`${q.cte} SELECT s.id,s.name FROM subjects s WHERE s.organization_id=?1 AND s.status='active' AND (s.campus_id IS NULL OR ((?2='' OR s.campus_id=?2) AND (?9 IS NULL OR s.campus_id IN (SELECT value FROM json_each(?9))))) AND (?8='' OR EXISTS(SELECT 1 FROM teacher_subject_assignments t JOIN scoped_classes c ON c.id=t.class_id WHERE t.organization_id=?1 AND t.staff_id=?8 AND t.status='active' AND t.subject_id=s.id)) ORDER BY s.name`).bind(...q.values).all(),
        env.DB.prepare(`${q.cte} SELECT s.id,s.name,s.class_id FROM sections s JOIN scoped_classes c ON c.id=s.class_id WHERE s.organization_id=?1 AND (?8='' OR EXISTS(SELECT 1 FROM teacher_subject_assignments t WHERE t.organization_id=?1 AND t.staff_id=?8 AND t.class_id=s.class_id AND t.status='active' AND (t.section_id IS NULL OR t.section_id=s.id))) ORDER BY s.name`).bind(...q.values).all(),
      ]);
      return Response.json({ classes: classes.results, years: years.results, terms: terms.results, subjects: subjects.results, sections: sections.results,
        campuses: auth.campuses.filter(c => (!auth.activeCampusId || auth.activeCampusId === c.id) && canAccessCampus(auth, c.id)), activeCampusId: auth.activeCampusId, school: auth.schoolName, teacherScoped: Boolean(auth.linkedStaffId && !auth.organizationWide) }, { headers });
    }
    const rawPage = Number(params.get("page") || 1);
    if (!Number.isSafeInteger(rawPage) || rawPage < 1 || rawPage > 100000) return error("Invalid report page.", 400);
    const page = rawPage, size = 50, exportMode = format !== "json";
    const base = `${q.cte}, report_rows AS (${q.bodies[kind]})`;
    const total = await env.DB.prepare(`${base} SELECT count(*) total,${q.summaries[kind]} FROM report_rows`).bind(...q.values).first<ReportRow>();
    if (exportMode && Number(total?.total) > 10000) return error("This export exceeds 10,000 rows. Narrow the report filters and try again.", 400);
    const rows = await env.DB.prepare(`${base} SELECT * FROM report_rows ORDER BY ${q.orders[kind]} LIMIT ${exportMode ? 10001 : size} OFFSET ${exportMode ? 0 : (page - 1) * size}`).bind(...q.values).all<ReportRow>();
    if (exportMode && rows.results.length > 10000) return error("This export exceeds 10,000 rows. Narrow the report filters and try again.", 400);
    // Audit report scope and counts only; names, scores, goals and exported content are excluded.
    await env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,outcome,metadata_json) VALUES (?1,?2,?3,?4,?5,'lms_report','success',?6)")
      .bind(crypto.randomUUID(), auth.organizationId, f.campusId || null, auth.userId, exportMode ? "learning.report.export" : "learning.report.view", safeMetadata({ report: kind, format, filters: f, rowCount: rows.results.length, total: total?.total })).run();
    if (format === "csv") return new Response(reportCsv(kind, rows.results), { headers: { ...headers, "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="HAZA-SMS-${kind}.csv"` } });
    if (format === "print") {
      const names=await env.DB.prepare(q.cte+` SELECT
        (SELECT academic_year FROM scoped_classes WHERE academic_year_id=?3 LIMIT 1) AS academic_year,
        (SELECT grade_name FROM scoped_classes WHERE grade_level_id=?4 LIMIT 1) AS grade,
        (SELECT name FROM scoped_classes WHERE id=?5 LIMIT 1) AS class_name,
        (SELECT s.name FROM sections s JOIN scoped_classes c ON c.id=s.class_id WHERE s.organization_id=?1 AND s.id=?6 LIMIT 1) AS section,
        (SELECT s.name FROM subjects s WHERE s.organization_id=?1 AND s.id=?7 AND EXISTS
          (SELECT 1 FROM scoped_classes c WHERE (s.campus_id IS NULL OR s.campus_id=c.campus_id))) AS subject`).bind(...q.values).first<Record<string,string|null>>();
      const identity=await loadReportIdentity(env.DB,auth.organizationId,f.campusId||null);
      const values:Array<[string,string]>=[["Records",String(rows.results.length)]];
      if(term)values.push(["Term",term.name]);
      for(const [field,value] of Object.entries(names||{}))if(value && field!=="campus" && field!=="class_name" && rows.results.length)values.push([field.replaceAll("_"," "),String(value)]);
      const definition=reportDefinitions[kind];
      return new Response(registerReport(request,identity,definition.title,Object.entries(definition.columns),rows.results,values,true,names?.class_name||""), { headers: { ...headers, "content-type": "text/html; charset=utf-8", "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'self'", "referrer-policy": "same-origin" } });
    }
    return Response.json({ report: kind, definition: reportDefinitions[kind], filters: f, rows: rows.results, summary: total, total: Number(total?.total || 0), page, pageSize: size, generatedAt: new Date().toISOString() }, { headers });
  } catch {
    return error("The LMS report could not be loaded. Please try again or contact your administrator.", 503);
  }
}
