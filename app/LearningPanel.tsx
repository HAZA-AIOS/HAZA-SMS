"use client";
import {activeLearningData} from "../lib/learning-archive";
import {useAppDialogs} from "./AppDialogs";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import LessonPlanPrintPanel from "./LessonPlanPrintPanel";
import LearningArchivePanel from './LearningArchivePanel';
import LearningCsvPanel from './LearningCsvPanel';
import './styles/learning-csv.css';
import LearningTrialPanel from './LearningTrialPanel';
import ConsolidatedLearningWorkspace from './ConsolidatedLearningWorkspace';
import type {WorkspaceAction} from './ui/LearningWorkspaceView';
import SyllabusCoveragePanel from "./SyllabusCoveragePanel";
import CurriculumObjectivesPanel from "./CurriculumObjectivesPanel";
import AcademicPlanningPanel from "./AcademicPlanningPanel";
import AdvancedResourceLibraryPanel from "./AdvancedResourceLibraryPanel";
import LearningActivitiesPanel from "./LearningActivitiesPanel";
import SubmissionsFeedbackPanel from "./SubmissionsFeedbackPanel";
import LmsGradebookPanel from "./LmsGradebookPanel";
import StudentPortfoliosPanel from "./StudentPortfoliosPanel";
import ProgressInterventionsPanel from "./ProgressInterventionsPanel";
import LmsReportsPanel from "./LmsReportsPanel";
import AcademicAiPanel from "./AcademicAiPanel";
import BadgeAchievementsPanel from './BadgeAchievementsPanel';
import QuestionBankAssessmentsPanel from "./QuestionBankAssessmentsPanel";

type Row = Record<string, string | number | null>;
type Named = { id: string; name: string };
type Tab = "print_plans" | "archives" | "achievements" | "overview" | "objectives" | "planning" | "resources" | "syllabus" | "activities" | "submissions" | "gradebook" | "portfolios" | "progress" | "assessments" | "ai" | "reports" | "settings";
type Filters = { academicYearId: string; termId: string; campusId: string; gradeId: string; classId: string; sectionId: string; subjectId: string };
type LearningData = {
  workspaceKey:string;
  resources: Row[];
  academicYears: Array<Named & { is_current: number }>;
  terms: Array<Named & { academic_year_id: string }>;
  grades: Named[];
  classes: Array<Named & { grade_level_id: string | null; campus_id: string; academic_year_id: string }>;
  sections: Array<Named & { class_id: string; campus_id: string }>;
  subjects: Array<Named & { code: string }>;
  campuses: Named[];
  activeCampusId: string | null;
  settings: Row;
  preference: Row;
  summary: Row;
  timeline: Row[];
  queue: Row[];
  role: string;
  permissions: { canManageResources: boolean; canPlan: boolean; canPublish: boolean; canReview: boolean; canViewAnalytics: boolean; canManageSettings: boolean };
};

const tabs: Array<{ id: Tab; icon: string; label: string }> = [
  { id: "overview", icon: "🧭", label: "Overview" }, { id: "objectives", icon: "🎯", label: "Curriculum & objectives" },
  { id: "planning", icon: "🗓️", label: "Units & lesson plans" }, {id:"print_plans",icon:"⎙",label:"Print lesson plans"}, { id: "resources", icon: "📚", label: "Resource library" },
  { id: "syllabus", icon: "✅", label: "Syllabus coverage" }, { id: "activities", icon: "📝", label: "Learning activities" },
  { id: "submissions", icon: "📥", label: "Submissions & feedback" }, { id: "gradebook", icon: "📊", label: "Rubrics & gradebook" },
  { id: "portfolios", icon: "🗂️", label: "Student portfolios" }, { id: "progress", icon: "📈", label: "Progress & interventions" }, { id: "assessments", icon: "❓", label: "Question bank & assessments" },
  { id: "achievements", icon: "🏅", label: "Badges & achievements" },
  { id: "ai", icon: "✨", label: "Academic AI assistance" },
  { id: "archives", icon: "🗄️", label: "Archived items" },
  { id: "reports", icon: "📑", label: "LMS reports" }, { id: "settings", icon: "⚙️", label: "Settings" },
];

const emptyFilters: Filters = { academicYearId: "", termId: "", campusId: "", gradeId: "", classId: "", sectionId: "", subjectId: "" };
const text = (value: unknown) => String(value ?? "");
const number = (value: unknown) => Number(value || 0);
const dateLabel = (value: unknown) => { const date = new Date(number(value)); return Number.isNaN(date.valueOf()) ? "Recently" : date.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" }); };

export default function LearningPanel() {
 const dialogs=useAppDialogs();
  const [data, setData] = useState<LearningData | null>(null), [message, setMessage] = useState(""), [busy, setBusy] = useState(false);
  const [csvRevision,setCsvRevision]=useState(0);
  const [teachingSeed,setTeachingSeed]=useState<import('../lib/assessment-insight-definitions').TeachingSeed|undefined>(undefined);
  const [workspaceAction,setWorkspaceAction]=useState<WorkspaceAction|null>(null);
  const [activeTab, setActiveTab] = useState<Tab>("overview"), [filters, setFilters] = useState<Filters>(emptyFilters);
  const reload = async () => { const response = await fetch("/api/learning", { cache: "no-store" }); const body = await response.json(); if (!response.ok) throw new Error(body.error || "The LMS workspace is unavailable."); setData(activeLearningData(body)); return body as LearningData; };
  useEffect(() => { void reload().then(body => { const stored = (() => { try { return JSON.parse(localStorage.getItem("haza_lms_workspace_state:"+body.workspaceKey) || "null") as { activeTab?: Tab; filters?: Filters } | null; } catch { return null; } })(); const preference = body.preference || {}; const next: Filters = { academicYearId: text(preference.academic_year_id) || body.academicYears.find(item => item.is_current)?.id || "", termId: "", campusId: text(preference.campus_id) || body.activeCampusId || "", gradeId: "", classId: text(preference.class_id), sectionId: text(preference.section_id), subjectId: text(preference.subject_id) }; setFilters(stored?.filters ? { ...next, ...stored.filters } : next); setActiveTab(stored?.activeTab || (text(preference.active_tab) as Tab) || (text(body.settings?.default_landing_tab) as Tab) || "overview"); }).catch((error: Error) => setMessage(error.message)); }, []);
  useEffect(() => { if (data) localStorage.setItem("haza_lms_workspace_state:"+data.workspaceKey, JSON.stringify({ activeTab, filters })); }, [activeTab, filters, data]);

  const filteredClasses = useMemo(() => data?.classes.filter(item => (!filters.campusId || item.campus_id === filters.campusId) && (!filters.academicYearId || item.academic_year_id === filters.academicYearId) && (!filters.gradeId || item.grade_level_id === filters.gradeId)) ?? [], [data, filters]);
  const filteredSections = useMemo(() => data?.sections.filter(item => (!filters.campusId || item.campus_id === filters.campusId) && (!filters.classId || item.class_id === filters.classId)) ?? [], [data, filters]);
  const filteredTerms = useMemo(() => data?.terms.filter(item => !filters.academicYearId || item.academic_year_id === filters.academicYearId) ?? [], [data, filters.academicYearId]);
  const published = useMemo(() => data?.resources.filter(item => item.status === "published") ?? [], [data]);
  const setFilter = (key: keyof Filters, value: string) => setFilters(current => { const next = { ...current, [key]: value }; if (key === "academicYearId") { next.termId = ""; next.classId = ""; next.sectionId = ""; } if (key === "campusId" || key === "gradeId") { next.classId = ""; next.sectionId = ""; } if (key === "classId") next.sectionId = ""; return next; });
  const selectTab = (tab: Tab) => { setActiveTab(tab); window.scrollTo({ top: 0, behavior: "smooth" }); };
  async function saveView() { setBusy(true); setMessage(""); try { const response = await fetch("/api/learning", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "save_preference", activeTab, ...filters }) }); const result = await response.json(); if (!response.ok) throw new Error(result.error); setMessage(result.message); } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to save this view."); } finally { setBusy(false); } }
  async function submitResource(event: FormEvent<HTMLFormElement>) { event.preventDefault(); const form = event.currentTarget; setBusy(true); setMessage(""); try { const response = await fetch("/api/learning", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...Object.fromEntries(new FormData(form)), kind: "resource" }) }); const result = await response.json(); if (!response.ok) throw new Error(result.error); form.reset(); await reload(); setMessage("Resource saved."); } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to save the resource."); } finally { setBusy(false); } }
  async function changeStatus(id: string, status: string) { setBusy(true); const response = await fetch("/api/learning", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "resource", id, status }) }); const result = await response.json(); setMessage(response.ok ? "Resource status updated." : result.error); if (response.ok) await reload(); setBusy(false); }
  async function remove(id: string) { if (!await dialogs.confirm("Delete this learning resource permanently?")) return; setBusy(true); const response = await fetch(`/api/learning?kind=resource&id=${encodeURIComponent(id)}`, { method: "DELETE" }); if (response.ok) { await reload(); setMessage("Resource deleted."); } else setMessage((await response.json()).error); setBusy(false); }
  async function saveSettings(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setBusy(true); setMessage(""); try { const form = new FormData(event.currentTarget), payload = Object.fromEntries(form); const response = await fetch("/api/learning", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "save_settings", ...payload, showStudentProgress: form.has("showStudentProgress"), showParentProgress: form.has("showParentProgress"), teacherCanPublish: form.has("teacherCanPublish"), requirePlanReview: form.has("requirePlanReview") }) }); const result = await response.json(); if (!response.ok) throw new Error(result.error); await reload(); setMessage(result.message); } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to update LMS settings."); } finally { setBusy(false); } }

  if (!data) return <section className="learning-shell"><div className="learning-empty">{message || "Loading the LMS workspace…"}</div></section>;
  const coverage = number(data.summary.syllabus_items) ? Math.round(number(data.summary.completed_syllabus) / number(data.summary.syllabus_items) * 100) : 0;
  const roleName = data.role === "administrator" ? "Academic leadership" : data.role === "parent" ? "Parent learning view" : data.role === "student" ? "My learning" : "Teacher workspace";
  return <section className="learning-shell lms-shell">
    {/* <h1>Learning Resources</h1> remains available below as the integrated Resource library. */}
    <header className="lms-heading"><div><span>LEARNING MANAGEMENT</span><h1>Advanced Learning Management System</h1><p>{roleName} · Plan, deliver and monitor learning from one consistent workspace.</p></div><b>{roleName}</b></header>
    <nav className="learning-tabs lms-tabs" aria-label="Learning management sections">{tabs.filter(tab => (tab.id !== "settings" || data.permissions.canManageSettings) && (tab.id !== "ai" || data.permissions.canPlan) && (tab.id !== "reports" || data.permissions.canViewAnalytics || data.permissions.canPlan)).map(tab => <button type="button" key={tab.id} className={activeTab === tab.id ? "active" : ""} onClick={() => {setWorkspaceAction(null);selectTab(tab.id);}}><span data-module-tab-icon="">{tab.icon}</span>{tab.label}</button>)}</nav>
    {data.permissions.canManageSettings && <LearningCsvPanel activeTab={activeTab} onImported={()=>{void reload();setCsvRevision(x=>x+1);}}/>}
    {message && <p className="learning-message">{message}</p>}
    {activeTab === "overview" && <><ConsolidatedLearningWorkspace initialFilters={filters} onFiltersChange={next=>setFilters(f=>({...f,...next}))} onOpen={action=>{setWorkspaceAction(action);selectTab(action.tab);}}/><button type="button" disabled={busy} onClick={saveView}>Save my view</button></>}
    {activeTab === "resources" && <AdvancedResourceLibraryPanel key={csvRevision}/>}
    {activeTab === "syllabus" && <SyllabusCoveragePanel key={csvRevision}/>}
    {activeTab === "objectives" && <CurriculumObjectivesPanel key={csvRevision}/>}
    {activeTab === "print_plans" && <LessonPlanPrintPanel/>}
    {activeTab === "planning" && <AcademicPlanningPanel key={csvRevision}/>}
    {activeTab === "activities" && <LearningActivitiesPanel/>}
    {activeTab === "submissions" && <SubmissionsFeedbackPanel/>}
    {activeTab === "gradebook" && <LmsGradebookPanel/>}
    {activeTab === "portfolios" && <StudentPortfoliosPanel/>}
    {activeTab === "progress" && <ProgressInterventionsPanel/>}
    {activeTab === "assessments" && <QuestionBankAssessmentsPanel initialFocus={workspaceAction?.tab==="assessments"?workspaceAction:undefined}/>}
    {activeTab === "ai" && data.permissions.canPlan && <AcademicAiPanel teachingSeed={teachingSeed} canSave={data.permissions.canManageResources} campusId={filters.campusId || data.activeCampusId || ""}/>}
    {activeTab === "achievements" && <BadgeAchievementsPanel initialStudentId={workspaceAction?.studentId} initialPathwayId={workspaceAction?.pathwayId}/>}
    {activeTab === "archives" && <LearningArchivePanel/>}
    {activeTab === "settings" && data.permissions.canManageSettings && <LearningTrialPanel onOpen={trial=>{setFilters({...emptyFilters,campusId:data.activeCampusId||"",academicYearId:trial.academicYearId,classId:trial.classId,subjectId:trial.subjectId});void reload();selectTab("overview");}}/>}
    {activeTab === "settings" && data.permissions.canManageSettings && <form className="lms-settings lms-panel" onSubmit={saveSettings}><header><div><h2>LMS settings</h2><p>Organization-wide delivery controls. Only authorized administrators can change them.</p></div></header><div className="lms-settings-grid"><label>Default landing tab<select name="defaultLandingTab" defaultValue={text(data.settings.default_landing_tab) || "overview"} disabled={!data.permissions.canManageSettings}>{tabs.map(tab => <option key={tab.id} value={tab.id}>{tab.label}</option>)}</select></label><label>Activity history retention (months)<input name="activityRetentionMonths" type="number" min="12" max="120" defaultValue={number(data.settings.activity_retention_months) || 36} disabled={!data.permissions.canManageSettings}/></label><label className="lms-check"><input name="showStudentProgress" type="checkbox" defaultChecked={Boolean(data.settings.show_student_progress)} disabled={!data.permissions.canManageSettings}/> Show progress to students</label><label className="lms-check"><input name="showParentProgress" type="checkbox" defaultChecked={Boolean(data.settings.show_parent_progress)} disabled={!data.permissions.canManageSettings}/> Show progress to parents</label><label className="lms-check"><input name="teacherCanPublish" type="checkbox" defaultChecked={Boolean(data.settings.teacher_can_publish)} disabled={!data.permissions.canManageSettings}/> Teachers may publish</label><label className="lms-check"><input name="requirePlanReview" type="checkbox" defaultChecked={Boolean(data.settings.require_plan_review)} disabled={!data.permissions.canManageSettings}/> Require plan review</label></div>{data.permissions.canManageSettings ? <button disabled={busy}>Save LMS settings</button> : <p className="lms-permission-note">These controls are view-only for your role.</p>}</form>}
    {activeTab === "reports" && (data.permissions.canViewAnalytics || data.permissions.canPlan) && <LmsReportsPanel initialFilters={filters} onTeachingDraft={seed=>{setTeachingSeed(seed);selectTab("ai");}}/>}
  </section>;
}
