"use client";
import SearchFirstList from "./SearchFirstList";
import {useAppDialogs} from "./AppDialogs";

import { useEffect, useMemo, useState, type FormEvent } from "react";

type Named = { id: string; name: string };
type AcademicYear = Named & { is_current: number };
type ClassOption = Named & { campus_id: string; academic_year_id: string };
type SectionOption = Named & { class_id: string; campus_id: string };
type SubjectOption = Named & { code: string };
type SyllabusItem = Record<string, string | number | null> & { id: string };
type SyllabusData = {
  items: SyllabusItem[];
  academicYears: AcademicYear[];
  classes: ClassOption[];
  sections: SectionOption[];
  subjects: SubjectOption[];
  campuses: Named[];
  activeCampusId: string | null;
  canManage: boolean;
  teacherScoped: boolean;
};

const labels: Record<string, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  completed: "Completed",
};

export default function SyllabusCoveragePanel() {
 const dialogs=useAppDialogs();
  const [data, setData] = useState<SyllabusData | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<SyllabusItem | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [filters, setFilters] = useState({ classId: "", subjectId: "", status: "" });
  const [scope, setScope] = useState({ campusId: "", academicYearId: "", classId: "" });

  async function reload() {
    const response = await fetch("/api/syllabus", { cache: "no-store" });
    const body = (await response.json()) as SyllabusData & { error?: string };
    if (!response.ok) throw new Error(body.error || "Syllabus coverage is unavailable.");
    setData(body);
  }

  useEffect(() => {
    void reload().catch((error: Error) => setMessage(error.message));
  }, []);

  const defaultYear =
    data?.academicYears.find((item) => item.is_current)?.id ||
    data?.academicYears[0]?.id ||
    "";
  const defaultCampus = data?.activeCampusId || data?.campuses[0]?.id || "";

  const filteredItems = useMemo(
    () =>
      (data?.items || []).filter(
        (item) =>
          (!filters.classId || item.class_id === filters.classId) &&
          (!filters.subjectId || item.subject_id === filters.subjectId) &&
          (!filters.status || item.coverage_status === filters.status),
      ),
    [data, filters],
  );

  const summary = useMemo(() => {
    const items = data?.items || [];
    const today = new Date().toISOString().slice(0, 10);
    return {
      total: items.length,
      notStarted: items.filter((item) => item.coverage_status === "not_started").length,
      inProgress: items.filter((item) => item.coverage_status === "in_progress").length,
      completed: items.filter((item) => item.coverage_status === "completed").length,
      overdue: items.filter(
        (item) =>
          item.coverage_status !== "completed" &&
          item.planned_end &&
          String(item.planned_end) < today,
      ).length,
    };
  }, [data]);

  function openCreate() {
    setSelected(null);
    setScope({ campusId: defaultCampus, academicYearId: defaultYear, classId: "" });
    setModalOpen(true);
    setMessage("");
  }

  function openEdit(item: SyllabusItem) {
    setSelected(item);
    setScope({
      campusId: String(item.campus_id || ""),
      academicYearId: String(item.academic_year_id || ""),
      classId: String(item.class_id || ""),
    });
    setModalOpen(true);
    setMessage("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setMessage("");
    try {
      const payload = Object.fromEntries(new FormData(form));
      if (selected) payload.id = selected.id;
      const response = await fetch("/api/syllabus", {
        method: selected ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error || "Unable to save the syllabus item.");
      setModalOpen(false);
      setSelected(null);
      await reload();
      setMessage(selected ? "Syllabus item updated." : "Syllabus item added.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to save the syllabus item.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(item: SyllabusItem) {
    if (!await dialogs.confirm(`Archive “${String(item.title)}”?`)) return;
    setBusy(true);
    setMessage("");
    const response = await fetch(`/api/syllabus?id=${encodeURIComponent(item.id)}`, {
      method: "DELETE",
    });
    const result = (await response.json()) as { error?: string };
    if (response.ok) {
      await reload();
      setMessage("Syllabus item archived.");
    } else setMessage(result.error || "Unable to archive the syllabus item.");
    setBusy(false);
  }

  if (!data)
    return <div className="syllabus-empty">{message || "Loading syllabus coverage…"}</div>;

  const formClasses = data.classes.filter(
    (item) =>
      (!scope.campusId || item.campus_id === scope.campusId) &&
      (!scope.academicYearId || item.academic_year_id === scope.academicYearId),
  );
  const formSections = data.sections.filter(
    (item) => (!scope.classId || item.class_id === scope.classId) && (!scope.campusId || item.campus_id === scope.campusId),
  );

  return (
    <section className="syllabus-workspace">
      <header className="syllabus-toolbar">
        <div>
          <h2>Syllabus planning &amp; coverage</h2>
          <p>Plan curriculum topics and record actual teaching progress by class, section and subject.</p>
        </div>
        {data.canManage && <button onClick={openCreate}>＋ Add syllabus item</button>}
      </header>

      <div className="syllabus-stats">
        <article><span>▦</span><strong>{summary.total}</strong><small>Total items</small></article>
        <article><span>○</span><strong>{summary.notStarted}</strong><small>Not started</small></article>
        <article><span>◐</span><strong>{summary.inProgress}</strong><small>In progress</small></article>
        <article><span>✓</span><strong>{summary.completed}</strong><small>Completed</small></article>
        <article className={summary.overdue ? "attention" : ""}><span>!</span><strong>{summary.overdue}</strong><small>Overdue</small></article>
      </div>

      {message && <p className="learning-message">{message}</p>}

      <div className="syllabus-filters">
        <select value={filters.classId} onChange={(event) => setFilters({ ...filters, classId: event.target.value })}>
          <option value="">All classes</option>
          {data.classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <select value={filters.subjectId} onChange={(event) => setFilters({ ...filters, subjectId: event.target.value })}>
          <option value="">All subjects</option>
          {data.subjects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <select value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value })}>
          <option value="">All progress</option>
          <option value="not_started">Not started</option>
          <option value="in_progress">In progress</option>
          <option value="completed">Completed</option>
        </select>
      </div>

      <SearchFirstList browseOnFocus label="records"><div className="syllabus-list">
        {filteredItems.length ? filteredItems.map((item) => {
          const overdue = item.coverage_status !== "completed" && item.planned_end && String(item.planned_end) < new Date().toISOString().slice(0, 10);
          const placement = [item.grade_name, item.class_name, item.section_name].filter(Boolean).join(" — ");
          return <article key={item.id}>
            <b className="syllabus-sequence">{Number(item.sequence_no) || 1}</b>
            <div className="syllabus-item-main">
              <strong>{String(item.title)}</strong>
              <p>{String(item.description || "No description")}</p>
              <small>{placement} · {String(item.subject_name)}{item.subject_code ? ` (${String(item.subject_code)})` : ""}</small>
            </div>
            <div className="syllabus-dates">
              <small>Planned</small>
              <b>{item.planned_start || "Not set"} → {item.planned_end || "Not set"}</b>
              {item.completed_on && <em>Completed {String(item.completed_on)}</em>}
              {overdue && <em className="overdue">Overdue</em>}
            </div>
            <span className={`syllabus-status ${String(item.coverage_status)}`}>{labels[String(item.coverage_status)] || String(item.coverage_status)}</span>
            {data.canManage && <div className="syllabus-actions">
              <button aria-label="Edit syllabus item" title="Edit syllabus item" onClick={() => openEdit(item)}>✎</button>
              <button className="danger" aria-label="Archive syllabus item" title="Archive syllabus item" disabled={busy} onClick={() => void remove(item)}>×</button>
            </div>}
          </article>;
        }) : <div className="syllabus-empty"><span>▦</span><h3>No syllabus items found</h3><p>Add the first curriculum topic or change the filters.</p></div>}
      </div></SearchFirstList>

      {modalOpen && <div className="syllabus-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target && !busy) setModalOpen(false); }}>
        <section className="syllabus-modal" role="dialog" aria-modal="true" aria-labelledby="syllabus-dialog-title">
          <header><div><small>{selected ? "Update curriculum progress" : "Plan curriculum coverage"}</small><h2 id="syllabus-dialog-title">{selected ? "Edit syllabus item" : "Add syllabus item"}</h2></div><button type="button" aria-label="Close syllabus item dialog" disabled={busy} onClick={() => setModalOpen(false)}>×</button></header>
          <form key={selected?.id || "new"} onSubmit={submit}>
            <div className="syllabus-form-grid">
              <label>Campus<select name="campusId" value={scope.campusId} onChange={(event) => setScope({ campusId: event.target.value, academicYearId: scope.academicYearId, classId: "" })} required>{data.campuses.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
              <label>Academic year<select name="academicYearId" value={scope.academicYearId} onChange={(event) => setScope({ ...scope, academicYearId: event.target.value, classId: "" })} required>{data.academicYears.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
              <label>Class<select name="classId" value={scope.classId} onChange={(event) => setScope({ ...scope, classId: event.target.value })} required><option value="">Select class</option>{formClasses.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
              <label>Section<select name="sectionId" defaultValue={String(selected?.section_id || "")}><option value="">Whole class</option>{formSections.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
              <label>Subject<select name="subjectId" defaultValue={String(selected?.subject_id || "")} required><option value="">Select subject</option>{data.subjects.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.code})</option>)}</select></label>
              <label>Sequence<input name="sequenceNo" type="number" min="1" max="999" defaultValue={Number(selected?.sequence_no || 1)} required/></label>
            </div>
            <label>Syllabus item<input name="title" maxLength={180} defaultValue={String(selected?.title || "")} placeholder="e.g. Nouns and naming words" required/></label>
            <label>Description<textarea name="description" rows={3} defaultValue={String(selected?.description || "")} placeholder="Learning objectives, chapters or scope"/></label>
            <div className="syllabus-form-grid three">
              <label>Planned start<input name="plannedStart" type="date" defaultValue={String(selected?.planned_start || "")}/></label>
              <label>Planned completion<input name="plannedEnd" type="date" defaultValue={String(selected?.planned_end || "")}/></label>
              <label>Coverage status<select name="coverageStatus" defaultValue={String(selected?.coverage_status || "not_started")}><option value="not_started">Not started</option><option value="in_progress">In progress</option><option value="completed">Completed</option></select></label>
            </div>
            <label>Coverage notes<textarea name="coverageNotes" rows={3} defaultValue={String(selected?.coverage_notes || "")} placeholder="What was covered, remaining work or teacher observations"/></label>
            <footer><button type="button" className="secondary" disabled={busy} onClick={() => setModalOpen(false)}>Cancel</button><button disabled={busy}>{busy ? "Saving…" : selected ? "Save changes" : "Add syllabus item"}</button></footer>
          </form>
        </section>
      </div>}
    </section>
  );
}
