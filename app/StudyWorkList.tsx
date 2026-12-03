"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useAppDialogs } from "./AppDialogs";
import { StudyDialog } from "./StudyForms";

type Role = "manager" | "teacher" | "student" | "parent";
type WorkKind = "homework" | "assignment";
type WorkAction = "submit" | "paper" | "release" | "return";

type WorkRow = {
  assignment_id: string;
  title: string;
  kind: WorkKind;
  subject_name: string;
  class_name: string;
  student_id: string;
  student_name: string;
  due_at: number | null;
  instructions: string | null;
  teacher_name: string;
  year_name: string;
  assigned_on: string;
  submission_id: string | null;
  status: string;
  score: number | null;
  max_points: number | null;
  feedback: string | null;
  submitted_at: number | null;
  worksheet_id: string;
  has_file: boolean;
  updated_at: number;
};

type WorkListProps = {
  role: Role;
  childId?: string;
  canManage?: boolean;
  kind?: WorkKind;
  assignmentId?: string;
  refresh?: number;
};

type Page = { rows: WorkRow[]; hasMore: boolean };

const displayDate = (timestamp: number) =>
  new Date(timestamp).toLocaleString(undefined, {dateStyle: "medium", timeStyle: "short"});

function stage(row: WorkRow) {
  if (row.status === "returned") return "Returned for correction";
  if (row.status === "marked") return row.max_points == null ? "Completed" : "Marked";
  if (row.status === "submitted") {
    return row.due_at && row.submitted_at && row.submitted_at > row.due_at ? "Submitted late" : "Submitted";
  }
  return row.due_at && row.due_at < Date.now() ? "Overdue" : "Assigned";
}

function points(row: WorkRow) {
  if (row.max_points == null) return "Ungraded";
  if (row.status === "marked" && row.score != null) return row.score + " / " + row.max_points;
  return row.max_points + " marks available";
}

function worksheetUrl(row: WorkRow, childId?: string) {
  const params = new URLSearchParams({id: row.worksheet_id, assignmentId: row.assignment_id});
  if (childId) params.set("childId", childId);
  return "/api/study/file?" + params;
}

function solutionUrl(id: string, childId?: string) {
  const params = new URLSearchParams({submissionId: id});
  if (childId) params.set("childId", childId);
  return "/api/study/work/file?" + params;
}

// Remount on scope changes so a child or assignment switch immediately clears the previous results and dialog.
export function StudyWorkList(props: WorkListProps) {
  const scopeKey = JSON.stringify([props.role, props.childId, props.kind, props.assignmentId]);
  return <ScopedWorkList key={scopeKey} {...props} />;
}

export default StudyWorkList;

function ScopedWorkList({role, canManage = true, childId, kind, assignmentId, refresh}: WorkListProps) {
  const [browsing, setBrowsing] = useState(Boolean(assignmentId));
  const [query, setQuery] = useState("");
  const [offsets, setOffsets] = useState([0]);
  const [page, setPage] = useState<Page | null>(null);
  const [loadError, setLoadError] = useState("");
  const [message, setMessage] = useState("");
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<WorkRow | null>(null);
  const offset = offsets[offsets.length - 1];
  const searchId = useId();
  const mayBrowse = role !== "parent" || Boolean(childId);
  const teacher = role === "manager" || role === "teacher";

  useEffect(() => {
    if (!browsing || !mayBrowse) return;
    const controller = new AbortController();
    const params = new URLSearchParams({q: query.trim(), offset: String(offset)});
    if (childId) params.set("childId", childId);
    if (kind) params.set("kind", kind);
    if (assignmentId) params.set("assignmentId", assignmentId);
    setLoadError("");
    setPage(null);
    async function load() {
      try {
        const response = await fetch("/api/study/work?" + params, {
          cache: "no-store",
          signal: controller.signal,
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Unable to load assigned work.");
        if (!controller.signal.aborted) setPage({rows: body.rows, hasMore: body.hasMore});
      } catch (error) {
        if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : "Unable to load assigned work.");
      }
    }
    void load();
    return () => controller.abort();
  }, [browsing, mayBrowse, query, offset, role, childId, kind, assignmentId, refresh, revision]);

  function afterChange(notice: string) {
    setSelected(null);
    setMessage(notice);
    setPage(null);
    setRevision(value => value + 1);
  }

  function changeQuery(value: string) {
    setBrowsing(true);
    setPage(null);
    setOffsets([0]);
    setQuery(value);
    setMessage("");
  }

  if (!mayBrowse) return <p className="study-message">Choose a child to see their assigned worksheets.</p>;

  return <section aria-label="Assigned worksheets">
    <div className="study-toolbar">
      <label htmlFor={searchId}>Find assigned work
      <input id={searchId} type="search" value={query} placeholder={teacher ? "Worksheet or student name" : "Worksheet title or subject"}
        onFocus={() => setBrowsing(true)} onClick={() => setBrowsing(true)}
        onChange={event => changeQuery(event.target.value)} />
      </label>
    </div>
    {message && <p className="study-message" role="status">{message}</p>}
    {loadError && <div className="study-message" role="alert">
      {loadError} <button type="button" onClick={() => setRevision(value => value + 1)}>Retry</button>
    </div>}
    {browsing && !loadError && !page && <p role="status" className="study-message">Loading assigned work…</p>}
    {page && <>
      <div className="study-list">
        {page.rows.map(row => <article key={row.assignment_id + "/" + row.student_id} className="study-row">
          <div><strong>{row.title}</strong><p>{[teacher && row.student_name, row.subject_name, row.class_name].filter(Boolean).join(" · ")}</p></div>
          <div><strong>{stage(row)}</strong><p>{points(row)}{row.due_at ? " · Due " + displayDate(row.due_at) : ""}</p></div>
          <div className="study-actions">
            <button type="button" title="View assigned work" aria-label={`View ${row.title} for ${row.student_name}`} onClick={() => { setMessage(""); setSelected(row); }}>↗</button>
            <a href={worksheetUrl(row, childId)} title="Download worksheet" aria-label={`Download ${row.title}`}>↓</a>
          </div>
        </article>)}
      </div>
      {!page.rows.length && <p className="study-message">{query ? "No assigned worksheets match this search." : "No assigned worksheets here yet."}</p>}
      {(offsets.length > 1 || page.hasMore) && <nav className="study-work-pagination study-actions" aria-label="Assigned work pages">
        <button type="button" disabled={offsets.length === 1} onClick={() => { setPage(null); setOffsets(values => values.slice(0,-1)); }}>Previous</button>
        <span>Page {offsets.length}</span>
        <button type="button" disabled={!page.hasMore || !page.rows.length} onClick={() => { setPage(null); setOffsets(values => [...values, offset + page.rows.length]); }}>Next</button>
      </nav>}
    </>}
    {selected && <WorkDetails row={selected} role={role} canManage={canManage} childId={childId} onClose={() => setSelected(null)} onChange={afterChange} />}
  </section>;
}

function WorkDetails({row, role, canManage, childId, onClose, onChange}: {
  row: WorkRow; role: Role; canManage: boolean; childId?: string; onClose: () => void; onChange: (notice: string) => void;
}) {
  const teacher = canManage && (role === "manager" || role === "teacher");
  const student = role === "student";
  const handedIn = Boolean(row.submission_id);
  const canHandIn = ["assigned", "returned"].includes(row.status);
  const canRelease = teacher && handedIn && ["submitted", "returned", "marked"].includes(row.status);
  const canReturn = teacher && handedIn && ["submitted", "marked"].includes(row.status);
  const [action, setAction] = useState<WorkAction>(
    student ? "submit" : row.status === "returned" || !handedIn ? "paper" : "release"
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const inFlight = useRef(false);
  const {confirm} = useAppDialogs();
  const isGraded = row.max_points != null;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || conflict) return;
    const form = new FormData(event.currentTarget);
    form.set("assignmentId", row.assignment_id);
    form.set("studentId", row.student_id);
    form.set("version", String(row.updated_at || 0));
    form.set("action", action);
    if (action === "return" && !String(form.get("feedback") || "").trim()) {
      setError("Enter feedback explaining what the student should correct.");
      return;
    }
    const attachment = form.get("file");
    if (action === "submit" && (!(attachment instanceof File) || !attachment.size)) {
      setError("Choose the completed worksheet to hand in.");
      return;
    }
    inFlight.current = true;
    setSaving(true);
    setError("");
    try {
      if (action === "release") {
        const result = isGraded ? form.get("score") + " / " + row.max_points : "completion";
        const approved = await confirm(`Release ${result} and your feedback for ${row.student_name}? The student and their authorized guardian can view the result.`, {title:"Release worksheet result", confirmLabel:"Release result"});
        if (!approved) return;
      }
      const response = await fetch("/api/study/work", {method: "POST", body: form});
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        if (response.status === 409) setConflict(true);
        throw new Error(body.error || "This change could not be saved.");
      }
      const notice: Record<WorkAction,string> = {
        submit:"Worksheet handed in.", paper:"Paper hand-in recorded.",
        release:"Result released to the student and their authorized guardian.", return:"Worksheet returned for correction.",
      };
      onChange(notice[action]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "This change could not be saved.");
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return <StudyDialog title={row.title} onClose={onClose} busy={saving}>
    <div className="study-work-details">
      <p>{[row.student_name, row.class_name, row.subject_name].filter(Boolean).join(" · ")}</p>
      <dl className="study-work-summary">
        <div><dt>Assigned by</dt><dd>{row.teacher_name}</dd></div>
        <div><dt>Academic year</dt><dd>{row.year_name}</dd></div>
        <div><dt>Assigned on</dt><dd>{row.assigned_on}</dd></div>
        <div><dt>Type</dt><dd>{row.kind === "homework" ? "Homework" : "Assignment"}</dd></div>
        <div><dt>Status</dt><dd>{stage(row)}</dd></div>
        <div><dt>Due</dt><dd>{row.due_at ? displayDate(row.due_at) : "No due date"}</dd></div>
        <div><dt>Marks</dt><dd>{points(row)}</dd></div>
        {row.submitted_at && <div><dt>Handed in</dt><dd>{displayDate(row.submitted_at)}</dd></div>}
      </dl>
      {row.instructions && <section><h3>Instructions</h3><p style={{whiteSpace:"pre-wrap"}}>{row.instructions}</p></section>}
      <div className="study-actions">
        <a href={worksheetUrl(row, childId)}>Download worksheet</a>
        {row.submission_id && row.has_file && <a href={solutionUrl(row.submission_id, childId)}>Download submitted work</a>}
      </div>
      {row.feedback && (teacher || row.status === "returned" || row.status === "marked") && <section>
        <h3>Teacher feedback</h3><p style={{whiteSpace:"pre-wrap"}}>{row.feedback}</p>
      </section>}
    </div>
    {row.updated_at>0 && <WorkHistory row={row} childId={childId}/>}
    {((student && canHandIn) || (teacher && (canHandIn || canRelease || canReturn))) && <form onSubmit={save} className="study-form">
      {teacher && <label>Action<select value={action} onChange={event => { setAction(event.target.value as WorkAction); setError(""); }} disabled={saving || conflict}>
        {canHandIn && <option value="paper">Record paper hand-in</option>}
        {canRelease && <option value="release">{row.status === "marked" ? "Update released result" : "Release result"}</option>}
        {canReturn && <option value="return">Return for correction</option>}
      </select></label>}
      {action === "submit" && <label>Completed worksheet<input name="file" type="file" accept="application/pdf,image/jpeg,image/png" required disabled={saving || conflict} /><small>PDF, JPG or PNG</small></label>}
      {action === "release" && isGraded && <label>Marks earned out of {row.max_points}
        <input name="score" type="number" min={0} max={row.max_points ?? undefined} step="any" required defaultValue={row.score ?? ""} disabled={saving || conflict} />
      </label>}
      {(action === "release" || action === "return") && <label>{action === "return" ? "What should the student correct?" : "Feedback for the student and guardian"}
        <textarea key={action} name="feedback" rows={4} maxLength={3000} required={action === "return"} defaultValue={action === "release" && row.status === "marked" ? row.feedback || "" : ""} disabled={saving || conflict} />
      </label>}
      {error && <p className="study-message" role="alert">{error}</p>}
      {conflict ? <button type="button" onClick={() => onChange("Assigned work refreshed. Open the latest entry to continue.")}>Refresh assigned work</button>
        : <button type="submit" className="study-primary" disabled={saving}>{saving ? "Saving…" :
          ({submit:"Hand in worksheet", paper:"Record hand-in", release:"Release result", return:"Return worksheet"} as const)[action]}</button>}
    </form>}
  </StudyDialog>;
}

type HistoryEvent = {revision:number;action:string;score:number|null;feedback:string|null;created_at:number};
function WorkHistory({row,childId}:{row:WorkRow;childId?:string}){
  const [expanded,setExpanded]=useState(false);
  const [offset,setOffset]=useState(0);
  const [events,setEvents]=useState<HistoryEvent[]>([]);
  const [more,setMore]=useState(false);
  const [error,setError]=useState("");
  useEffect(()=>{
    if(!expanded)return;
    const controller=new AbortController();
    const params=new URLSearchParams({mode:"history",assignmentId:row.assignment_id,studentId:row.student_id,childId:childId||"",offset:String(offset)});
    setEvents([]);setError("");setMore(false);
    (async()=>{
      const response=await fetch("/api/study/work?"+params,{cache:"no-store",signal:controller.signal});
      const data=await response.json();
      if(!response.ok)throw Error(data.error||"History unavailable.");
      if(!controller.signal.aborted){setEvents(data.events);setMore(data.hasMore);}
    })().catch(e=>{if(!controller.signal.aborted)setError(e.message);});
    return ()=>controller.abort();
  },[expanded,offset,row.assignment_id,row.student_id,childId]);
  const labels:Record<string,string>={submit:"Digital hand-in",paper:"Paper hand-in",return:"Returned for correction",release:"Result released"};
  return <section className="study-history"><div className="study-actions"><button type="button" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>Work history</button></div>
    {expanded&&<><p role="alert">{error}</p><ol>{events.map(e=><li key={e.revision}><strong>{labels[e.action]}</strong> · {displayDate(e.created_at)}
      {e.score!==null&&<span> · {e.score} / {row.max_points}</span>}{e.feedback&&<p>{e.feedback}</p>}</li>)}</ol>
      {(more||offset>0)&&<div className="study-pages"><button disabled={offset===0} onClick={()=>setOffset(offset-25)}>Newer</button><button disabled={!more} onClick={()=>setOffset(offset+25)}>Older</button></div>}</>}
  </section>;
}
