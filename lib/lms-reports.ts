import type { AuthzContext } from "./authorization";
import { reportDefinitions, type ReportKind, type ReportRow, type ReportFilters } from "./lms-report-definitions";
export * from "./lms-report-definitions";

// All caller-supplied identifiers are bound; SQL identifiers below are fixed application constants.
export function reportQuery(auth: AuthzContext, f: ReportFilters, term?: { starts_on: string; ends_on: string }, now = Date.now()) {
  const teacher = auth.linkedStaffId && !auth.organizationWide ? auth.linkedStaffId : "";
  const values = [auth.organizationId, f.campusId, f.academicYearId, f.gradeId, f.classId, f.sectionId, f.subjectId, teacher,
    auth.organizationWide ? null : JSON.stringify([...auth.allowedCampusIds]), term?.starts_on || "", term?.ends_on || "", now, auth.userId];
  const date = (expression: string) => `(?10='' OR ${expression} BETWEEN ?10 AND ?11)`;
  const teach = (alias: string, section: string, subject: string) => `(?8='' OR EXISTS(SELECT 1 FROM teacher_subject_assignments ta WHERE ta.organization_id=?1 AND ta.staff_id=?8 AND ta.status='active' AND ta.campus_id=${alias}.campus_id AND ta.academic_year_id=${alias}.academic_year_id AND ta.class_id=${alias}.class_id AND (${subject} IS NULL OR ta.subject_id=${subject}) AND (ta.section_id IS NULL ${alias === "e" ? "" : `OR ${section} IS NULL`} OR ta.section_id=${section})))`;
  const cte = `WITH report_context AS (SELECT ?13 actor), scoped_classes AS (
    SELECT c.*,cp.name campus,ry.name academic_year,g.name grade_name FROM classes c
    JOIN campuses cp ON cp.id=c.campus_id AND cp.organization_id=c.organization_id
    JOIN academic_years ry ON ry.id=c.academic_year_id AND ry.organization_id=c.organization_id
    LEFT JOIN grade_levels g ON g.id=c.grade_level_id AND g.organization_id=c.organization_id
    WHERE c.organization_id=?1 AND (?2='' OR c.campus_id=?2) AND (?3='' OR c.academic_year_id=?3)
    AND (?4='' OR c.grade_level_id=?4) AND (?5='' OR c.id=?5)
    AND (?9 IS NULL OR c.campus_id IN (SELECT value FROM json_each(?9)))
    AND (?8='' OR EXISTS(SELECT 1 FROM teacher_subject_assignments t WHERE t.organization_id=?1 AND t.staff_id=?8 AND t.status='active' AND t.class_id=c.id AND t.campus_id=c.campus_id AND t.academic_year_id=c.academic_year_id AND (?7='' OR t.subject_id=?7) AND (?6='' OR t.section_id IS NULL OR t.section_id=?6)))
  ), eligible AS (
    SELECT DISTINCT e.student_id,e.campus_id,e.academic_year_id,e.class_id,e.section_id,c.campus,c.academic_year,
    CASE WHEN c.grade_name IS NULL THEN c.name ELSE c.grade_name||' — '||c.name END class_name,
    coalesce(se.name,'—') section,trim(st.first_name||' '||coalesce(st.last_name,'')) student,st.admission_number
    FROM enrollments e JOIN scoped_classes c ON c.id=e.class_id AND c.academic_year_id=e.academic_year_id AND c.campus_id=e.campus_id
    JOIN students st ON st.id=e.student_id AND st.organization_id=e.organization_id
    LEFT JOIN sections se ON se.id=e.section_id AND se.organization_id=e.organization_id
    WHERE e.organization_id=?1 AND e.status='active' AND (?6='' OR e.section_id=?6)
    AND ${teach("e", "e.section_id", "nullif(?7,'')")}
  ), activity_pairs AS (
    SELECT DISTINCT a.id activity_id,e.*,a.subject_id,su.name subject,a.assigned_on,a.due_at
    FROM assignments a JOIN eligible e ON e.campus_id=a.campus_id AND e.academic_year_id=a.academic_year_id AND e.class_id=a.class_id
    JOIN subjects su ON su.id=a.subject_id AND su.organization_id=a.organization_id
    WHERE a.organization_id=?1 AND a.status IN ('published','closed') AND a.is_template=0
    AND (a.available_from IS NULL OR a.available_from<=?12) AND a.assigned_on<=date(?12/1000,'unixepoch')
    AND (?7='' OR a.subject_id=?7) AND ${date("a.assigned_on")}
    AND (a.section_id IS NULL OR a.section_id=e.section_id) AND (a.target_student_id IS NULL OR a.target_student_id=e.student_id)
    AND (NOT EXISTS(SELECT 1 FROM assignment_targets at WHERE at.organization_id=?1 AND at.assignment_id=a.id)
      OR EXISTS(SELECT 1 FROM assignment_targets at WHERE at.organization_id=?1 AND at.assignment_id=a.id AND at.campus_id=e.campus_id AND at.class_id=e.class_id AND (at.section_id IS NULL OR at.section_id=e.section_id) AND (at.student_id IS NULL OR at.student_id=e.student_id)))
    AND ${teach("e", "e.section_id", "a.subject_id")}
  ), pair_evidence AS (
    SELECT p.*,CASE WHEN EXISTS(SELECT 1 FROM assignment_submissions sub WHERE sub.organization_id=?1 AND sub.assignment_id=p.activity_id AND sub.student_id=p.student_id AND sub.submitted_at IS NOT NULL AND sub.status!='draft') THEN 1 ELSE 0 END submitted,
    (SELECT coalesce(g.override_score,g.percentage) FROM lms_gradebook_entries g WHERE g.organization_id=?1 AND g.assignment_id=p.activity_id AND g.student_id=p.student_id AND g.status='published') score
    FROM activity_pairs p
  )`;
  const names = "p.campus,p.academic_year,p.class_name,p.section";
  const bodies: Record<ReportKind, string> = {
    engagement: `SELECT p.student,p.admission_number,${names},p.subject,count(*) assigned,sum(p.submitted) submitted,
      sum(CASE WHEN p.submitted=0 AND p.due_at<?12 THEN 1 ELSE 0 END) missing,round(100.0*sum(p.submitted)/count(*),1) completion,
      round(avg(p.score),1) average,CASE WHEN sum(CASE WHEN p.submitted=0 AND p.due_at<?12 THEN 1 ELSE 0 END)>0 THEN 'Overdue work' WHEN avg(p.score)<50 THEN 'Review learning support' ELSE 'No signal' END support
      FROM pair_evidence p GROUP BY p.student_id,p.campus_id,p.academic_year_id,p.class_id,p.section_id,p.subject_id`,
    progress: `SELECT strftime('%Y-%m',g.published_at/1000,'unixepoch') month,p.campus,p.academic_year,p.class_name,p.subject,count(DISTINCT p.student_id) learners,count(*) grades,sum(p.score) total_score,round(avg(p.score),1) average,round(min(p.score),1) minimum,round(max(p.score),1) maximum
      FROM pair_evidence p JOIN lms_gradebook_entries g ON g.organization_id=?1 AND g.assignment_id=p.activity_id AND g.student_id=p.student_id AND g.status='published' WHERE p.score IS NOT NULL
      GROUP BY month,p.campus_id,p.academic_year_id,p.class_id,p.subject_id`,
    coverage: `SELECT c.campus,c.academic_year,CASE WHEN c.grade_name IS NULL THEN c.name ELSE c.grade_name||' — '||c.name END class_name,coalesce(se.name,'All sections') section,su.name subject,
      count(*) planned,sum(CASE WHEN l.status='completed' THEN 1 ELSE 0 END) completed,sum(CASE WHEN l.status IN ('draft','submitted') THEN 1 ELSE 0 END) awaiting,
      sum(CASE WHEN l.status!='completed' AND l.lesson_date<date(?12/1000,'unixepoch') THEN 1 ELSE 0 END) overdue,round(100.0*sum(CASE WHEN l.status='completed' THEN 1 ELSE 0 END)/count(*),1) coverage
      FROM lms_lesson_plans l JOIN lms_units u ON u.id=l.unit_id AND u.organization_id=l.organization_id
      JOIN scoped_classes c ON c.id=u.class_id AND c.campus_id=u.campus_id AND c.academic_year_id=u.academic_year_id
      JOIN subjects su ON su.id=u.subject_id AND su.organization_id=u.organization_id LEFT JOIN sections se ON se.id=u.section_id AND se.organization_id=u.organization_id
      WHERE l.organization_id=?1 AND l.status!='archived' AND u.status!='archived' AND (?7='' OR u.subject_id=?7) AND (?6='' OR u.section_id IS NULL OR u.section_id=?6)
      AND ${date("l.lesson_date")} AND ${teach("u", "u.section_id", "u.subject_id")}
      GROUP BY u.campus_id,u.academic_year_id,u.class_id,u.section_id,u.subject_id`,
    syllabus: `SELECT c.campus,c.academic_year,CASE WHEN c.grade_name IS NULL THEN c.name ELSE c.grade_name||' — '||c.name END class_name,coalesce(se.name,'All sections') section,su.name subject,
      count(*) planned,sum(CASE WHEN sy.coverage_status='completed' THEN 1 ELSE 0 END) completed,sum(CASE WHEN sy.coverage_status='in_progress' THEN 1 ELSE 0 END) in_progress,
      sum(CASE WHEN sy.coverage_status!='completed' AND sy.planned_end<date(?12/1000,'unixepoch') THEN 1 ELSE 0 END) overdue,round(100.0*sum(CASE WHEN sy.coverage_status='completed' THEN 1 ELSE 0 END)/count(*),1) coverage
      FROM syllabus_items sy JOIN scoped_classes c ON c.id=sy.class_id AND c.campus_id=sy.campus_id AND c.academic_year_id=sy.academic_year_id
      JOIN subjects su ON su.id=sy.subject_id AND su.organization_id=sy.organization_id LEFT JOIN sections se ON se.id=sy.section_id AND se.organization_id=sy.organization_id
      WHERE sy.organization_id=?1 AND sy.status='active' AND (?7='' OR sy.subject_id=?7) AND (?6='' OR sy.section_id IS NULL OR sy.section_id=?6)
      AND ${date("coalesce(sy.planned_start,sy.planned_end)")} AND ${teach("sy", "sy.section_id", "sy.subject_id")}
      GROUP BY sy.campus_id,sy.academic_year_id,sy.class_id,sy.section_id,sy.subject_id`,
    objectives: `SELECT o.title objective,o.code,su.name subject,count(DISTINCT p.activity_id) activities,count(DISTINCT CASE WHEN p.score IS NOT NULL THEN p.student_id END) learners,count(p.score) grades,round(avg(p.score),1) average
      FROM pair_evidence p JOIN assignment_objectives ao ON ao.organization_id=?1 AND ao.assignment_id=p.activity_id
      JOIN learning_objectives o ON o.id=ao.objective_id AND o.organization_id=ao.organization_id JOIN subjects su ON su.id=o.subject_id AND su.organization_id=o.organization_id
      WHERE o.status!='archived' GROUP BY o.id`,
    portfolios: `SELECT e.student,e.admission_number,e.campus,e.academic_year,e.class_name,e.section,p.title,p.status,
      count(pe.id) entries,sum(CASE WHEN pe.status='published' THEN 1 ELSE 0 END) published,sum(CASE WHEN pe.reviewed_at IS NOT NULL THEN 1 ELSE 0 END) reviewed,max(coalesce(pe.evidence_date,date(pe.created_at/1000,'unixepoch'))) latest
      FROM student_portfolios p JOIN eligible e ON e.student_id=p.student_id AND e.academic_year_id=p.academic_year_id
      LEFT JOIN portfolio_entries pe ON pe.portfolio_id=p.id AND pe.organization_id=p.organization_id AND pe.status!='archived'
      AND (?7='' OR pe.subject_id=?7) AND ${date("coalesce(pe.evidence_date,date(pe.created_at/1000,'unixepoch'))")}
      AND (?8='' OR (pe.subject_id IS NULL AND pe.created_by=?13) OR (pe.subject_id IS NOT NULL AND ${teach("e", "e.section_id", "pe.subject_id")}))
      WHERE p.organization_id=?1 AND p.status!='archived' GROUP BY p.id,e.class_id,e.section_id`,
    interventions: `SELECT e.student,e.admission_number,e.campus,e.academic_year,e.class_name,e.section,coalesce(su.name,'General') subject,p.title,p.goal,p.status,p.review_date,
      CASE WHEN p.status NOT IN ('completed','cancelled') AND p.review_date<date(?12/1000,'unixepoch') THEN 'Yes' ELSE 'No' END overdue,
      count(up.id) updates,max(up.update_date) latest,p.outcome
      FROM lms_intervention_plans p JOIN eligible e ON e.student_id=p.student_id AND (p.academic_year_id=e.academic_year_id OR (p.academic_year_id IS NULL AND e.academic_year_id=(SELECT z.academic_year_id FROM eligible z JOIN academic_years ay ON ay.id=z.academic_year_id AND ay.organization_id=?1 WHERE z.student_id=e.student_id ORDER BY ay.starts_on DESC,z.academic_year_id LIMIT 1)))
      LEFT JOIN subjects su ON su.id=p.subject_id AND su.organization_id=p.organization_id
      LEFT JOIN lms_intervention_updates up ON up.intervention_id=p.id AND up.organization_id=p.organization_id AND ${date("up.update_date")}
      WHERE p.organization_id=?1 AND p.status!='archived' AND (?7='' OR p.subject_id=?7) AND ${date("coalesce(p.start_date,date(p.created_at/1000,'unixepoch'))")}
      AND (?8='' OR (p.subject_id IS NULL AND p.owner_user_id=?13) OR (p.subject_id IS NOT NULL AND ${teach("e", "e.section_id", "p.subject_id")}))
      GROUP BY p.id,e.academic_year_id,e.class_id,e.section_id`,
  };
  const orders: Record<ReportKind, string> = { engagement: "missing DESC,student,subject", progress: "month,campus,class_name,subject", coverage: "campus,class_name,subject,section", syllabus: "campus,class_name,subject,section", objectives: "subject,code,objective", portfolios: "student,title", interventions: "overdue DESC,review_date,student,title" };
  const summaries: Record<ReportKind, string> = {
    engagement: "sum(assigned) assigned,sum(submitted) submitted,sum(missing) overdue,round(100.0*sum(submitted)/nullif(sum(assigned),0),1) completion",
    progress: "sum(grades) published_grades,round(sum(total_score)/nullif(sum(grades),0),1) average",
    coverage: "sum(planned) planned_lessons,sum(completed) completed_lessons,sum(overdue) past_date_incomplete,round(100.0*sum(completed)/nullif(sum(planned),0),1) delivered",
    syllabus: "sum(planned) syllabus_items,sum(completed) completed_items,sum(overdue) behind_plan,round(100.0*sum(completed)/nullif(sum(planned),0),1) delivered",
    objectives: "count(*) linked_objectives,sum(CASE WHEN grades>0 THEN 1 ELSE 0 END) objectives_with_grade_evidence",
    portfolios: "count(*) portfolios,sum(entries) evidence_entries,sum(published) published_entries,sum(reviewed) reviewed_entries",
    interventions: "count(*) plans,sum(CASE WHEN overdue='Yes' THEN 1 ELSE 0 END) overdue_reviews,sum(CASE WHEN status='completed' THEN 1 ELSE 0 END) completed_plans,sum(updates) follow_ups",
  };
  return { values, cte, bodies, orders, summaries };
}

export function reportCsv(kind: ReportKind, rows: ReportRow[]) {
  const cells = (v: unknown) => { let s = String(v ?? ""); if (/^[\s\u0000-\u001f]*[=+\-@]/.test(s) || /^[\t\r\n]/.test(s)) s = "'" + s; return '"' + s.replaceAll('"', '""') + '"'; };
  const cols = Object.entries(reportDefinitions[kind].columns);
  return "\uFEFF" + [cols.map(([, label]) => cells(label)).join(","), ...rows.map(row => cols.map(([key]) => cells(row[key])).join(","))].join("\r\n");
}
export function reportHtml(kind: ReportKind, rows: ReportRow[], school: string, filters: string) {
  const esc = (v: unknown) => String(v ?? "—").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
  const d = reportDefinitions[kind], cols = Object.entries(d.columns);
  const mentor = /mentor|دی منٹور/i.test(school);
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>${esc(d.title)}</title><style>body{font:12px Arial,sans-serif;color:#172033;padding:24px}header{display:flex;gap:16px;align-items:center}img{width:65px}h1{font-size:20px}p{line-height:1.5}table{border-collapse:collapse;width:100%;font-size:10px}th,td{border:1px solid #bbb;padding:6px;text-align:left;overflow-wrap:anywhere}th{background:#eee}thead{display:table-header-group}tr{break-inside:avoid}@page{size:A4 landscape;margin:12mm}@media print{button{display:none}body{padding:0}}</style><header>${mentor ? '<img src="/tms-original-logo-transparent.png" alt="School logo">' : ""}<div><h2>${esc(mentor ? "دی منٹور سکول" : school)}</h2><h1>${esc(d.title)}</h1></div></header><p>${esc(filters)}<br>Generated ${esc(new Date().toISOString())} · ${rows.length} rows</p><p>${esc(d.note)}</p><button onclick="window.print()">Print / Save as PDF</button><table><thead><tr>${cols.map(([, label]) => `<th>${esc(label)}</th>`).join("")}</tr></thead><tbody>${rows.map(row => `<tr>${cols.map(([key]) => `<td>${esc(row[key])}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${cols.length}">No records match these filters.</td></tr>`}</tbody></table></html>`;
}
