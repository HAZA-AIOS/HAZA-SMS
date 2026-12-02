"use client";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { reportDefinitions, reportFilterKeys, type ReportFilters, type ReportKind, type ReportRow } from "../lib/lms-report-definitions";
import AssessmentInsightsPanel from './AssessmentInsightsPanel';
import type {TeachingSeed} from '../lib/assessment-insight-definitions';
import { Button } from "./ui/TailwindPrimitives";
import { ReportMetric, ReportTable } from "./ui/ReportPrimitives";

type Choice = { id: string; name: string };
type Options = { campuses: Choice[]; years: Array<Choice & { is_current: number }>; terms: Array<Choice & { academic_year_id: string }>; classes: Array<Choice & { campus_id: string; academic_year_id: string; grade_level_id: string; grade_name: string }>; sections: Array<Choice & { class_id: string }>; subjects: Choice[]; teacherScoped: boolean };
type Result = { rows: ReportRow[]; summary: ReportRow; total: number; page: number; pageSize: number; generatedAt: string };
const empty: ReportFilters = { campusId: "", academicYearId: "", termId: "", gradeId: "", classId: "", sectionId: "", subjectId: "" };
const label = (key: string) => key.replaceAll("_", " ").replace(/^./, c => c.toUpperCase());
const queryFor = (report: ReportKind, filters: ReportFilters, page: number, format = "json") => new URLSearchParams({ ...filters, report, page: String(page), format }).toString();

function DeliveryReportsPanel({ initialFilters }: { initialFilters: ReportFilters }) {
  const [options, setOptions] = useState<Options | null>(null), [filters, setFilters] = useState({ ...empty, ...initialFilters });
  const [applied, setApplied] = useState({ ...empty, ...initialFilters }), [kind, setKind] = useState<ReportKind>("engagement");
  const [data, setData] = useState<Result | null>(null), [message, setMessage] = useState(""), [busy, setBusy] = useState(true);
  const [page, setPage] = useState(1), [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/learning/reports?options=1&campusId=", { cache: "no-store", signal: controller.signal }).then(async response => {
      const body = await response.json(); if (!response.ok) throw new Error(body.error); setOptions(body);
    }).catch(error => { if (!controller.signal.aborted) setMessage(error.message); });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const controller = new AbortController(); setBusy(true); setData(null); setMessage("");
    fetch(`/api/learning/reports?${queryFor(kind, applied, page)}`, { cache: "no-store", signal: controller.signal }).then(async response => {
      const body = await response.json(); if (!response.ok) throw new Error(body.error); setData(body);
    }).catch(error => { if (!controller.signal.aborted) setMessage(error.message); }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [kind, applied, page, refresh]);
  const classes = useMemo(() => options?.classes.filter(c => (!filters.campusId || c.campus_id === filters.campusId) && (!filters.academicYearId || c.academic_year_id === filters.academicYearId) && (!filters.gradeId || c.grade_level_id === filters.gradeId)) || [], [options, filters]);
  const grades = useMemo(() => [...new Map((options?.classes || []).filter(c => (!filters.campusId || c.campus_id === filters.campusId) && (!filters.academicYearId || c.academic_year_id === filters.academicYearId)).filter(c => c.grade_level_id).map(c => [c.grade_level_id, { id: c.grade_level_id, name: c.grade_name || c.name }])).values()], [options, filters]);
  const sections = options?.sections.filter(s => classes.some(c => c.id === s.class_id) && (!filters.classId || s.class_id === filters.classId)) || [];
  const terms = options?.terms.filter(t => !filters.academicYearId || t.academic_year_id === filters.academicYearId) || [];
  function change(key: keyof ReportFilters, value: string) {
    setFilters(current => { const next = { ...current, [key]: value }; if (key === "campusId" || key === "academicYearId" || key === "gradeId") { next.classId = ""; next.sectionId = ""; if (key !== "gradeId") next.gradeId = ""; } if (key === "academicYearId") next.termId = ""; if (key === "classId") next.sectionId = ""; if (key === "termId" && value) { const term = options?.terms.find(t => t.id === value); if (term && current.academicYearId !== term.academic_year_id) { next.academicYearId = term.academic_year_id; next.classId = ""; next.sectionId = ""; next.gradeId = ""; } } return next; });
  }
  function apply(event: FormEvent) { event.preventDefault(); setApplied({ ...filters }); setPage(1); setRefresh(v => v + 1); }
  const pending = reportFilterKeys.some(k => filters[k] !== applied[k]);
  const definition = reportDefinitions[kind], summary = Object.entries(data?.summary || {}).filter(([key]) => key !== "total");
  const choices = (key: keyof ReportFilters): Choice[] => key === "campusId" ? options?.campuses || [] : key === "academicYearId" ? options?.years || [] : key === "termId" ? terms : key === "gradeId" ? grades : key === "classId" ? classes : key === "sectionId" ? sections : options?.subjects || [];
  const fieldLabels: Record<keyof ReportFilters, string> = { campusId: "Campus", academicYearId: "Academic year", termId: "Term", gradeId: "Grade", classId: "Class", sectionId: "Section", subjectId: "Subject" };
  const filterCaption = reportFilterKeys.filter(k => applied[k]).map(k => { const list = k === "campusId" ? options?.campuses : k === "academicYearId" ? options?.years : k === "termId" ? options?.terms : k === "gradeId" ? grades : k === "classId" ? options?.classes : k === "sectionId" ? options?.sections : options?.subjects; return `${fieldLabels[k]}: ${list?.find(v => v.id === applied[k])?.name || "Selected"}`; }).join(" · ") || "All authorized academic scopes";
  const completion = data?.summary?.completion ?? data?.summary?.delivered;
  return <section className="lms-reports">
    <header className="lms-report-heading"><div><span>ACADEMIC INSIGHTS</span><h2>LMS Analytics & Reports</h2><p>{options?.teacherScoped ? "Reports for your assigned classes, sections and subjects." : "Explore learning delivery and student progress across your authorized campuses."}</p></div><Button disabled={busy} onClick={() => setRefresh(v => v + 1)}>Refresh</Button></header>
    <nav className="lms-report-tabs" aria-label="Report type">{Object.entries(reportDefinitions).map(([id, d]) => <button key={id} aria-pressed={id === kind} className={id === kind ? "active" : ""} onClick={() => { setKind(id as ReportKind); setPage(1); }}>{d.title}</button>)}</nav>
    <form className="lms-report-filters" onSubmit={apply}>{reportFilterKeys.map(key => <label key={key}>{fieldLabels[key]}<select disabled={!options} value={filters[key]} onChange={e => change(key, e.target.value)}><option value="">All authorized</option>{choices(key).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>)}<Button disabled={busy || !options}>Apply filters</Button></form>
    {pending && <p className="learning-message">Filters changed. Apply them to update the report.</p>}
    {message && <p className="learning-message" role="alert">{message}</p>}
    <div className="lms-report-caption"><h3>{definition.title}</h3><p>{filterCaption}</p><p>{definition.note}</p></div>
    {busy ? <div className="learning-empty" role="status">Loading authorized report…</div> : data && <>
      <div className="lms-report-metrics">{summary.map(([key, value]) => <ReportMetric key={key} label={label(key)} value={value ?? "—"}/>)}</div>
      {completion !== undefined && completion !== null && <div className="lms-report-meter"><label>{(kind === "coverage" || kind === "syllabus") ? "Recorded coverage" : "Activity completion"}<strong>{completion}%</strong></label><progress max={100} value={Number(completion)} aria-label="Completion percentage"/></div>}
      <div className="lms-report-toolbar"><span>{data.total.toLocaleString()} report rows · Updated {new Date(data.generatedAt).toLocaleString()}</span><div><a href={`/api/learning/reports?${queryFor(kind, applied, 1, "csv")}`}>Export CSV</a><a href={`/api/learning/reports?${queryFor(kind, applied, 1, "print")}`} target="_blank" rel="noopener noreferrer">Print / PDF</a></div></div>
      {data.rows.length ? <ReportTable columns={definition.columns} rows={data.rows}/> : <div className="learning-empty">No records match these filters. Try another academic scope or add learning evidence.</div>}
      <footer className="lms-report-pagination"><Button disabled={page === 1} onClick={() => setPage(p => p - 1)}>Previous</Button><span>Page {page} of {Math.max(1, Math.ceil(data.total / data.pageSize))} · {data.pageSize} rows per page</span><Button disabled={page * data.pageSize >= data.total} onClick={() => setPage(p => p + 1)}>Next</Button></footer>
      <p className="lms-permission-note">Exports include all matching rows, up to 10,000. Narrow the filters for larger reports. Reports use current active enrolments; they are not a historical enrolment snapshot.</p>
    </>}
  </section>;
}

export default function LmsReportsPanel({initialFilters,onTeachingDraft}:{initialFilters:ReportFilters;onTeachingDraft?:(seed:TeachingSeed)=>void}){
 const [area,setArea]=useState('evidence');
 return <div><nav className="lms-report-tabs" aria-label="Report workspace"><button type="button" aria-pressed={area==='evidence'} onClick={()=>setArea('evidence')}>Assessments & mastery</button><button type="button" aria-pressed={area==='delivery'} onClick={()=>setArea('delivery')}>Learning delivery reports</button></nav>{area==='evidence'?<AssessmentInsightsPanel initialFilters={initialFilters} onTeachingDraft={onTeachingDraft}/>:<DeliveryReportsPanel initialFilters={initialFilters}/>}</div>;
}
