"use client";
import SearchFirstList from "./SearchFirstList";
import { FormEvent, useEffect, useMemo, useState, useRef } from "react";
import { cn, moduleSurface } from "./ui/TailwindPrimitives";
import {useAppDialogs} from "./AppDialogs";
import ExaminationPerformancePanel from "./ExaminationPerformancePanel";
type Row = Record<string, unknown> & { id: string; name?: string };
type ResultData = { campusId: string; assessments: Row[]; roster: Row[]; canApprove: boolean; canPublish: boolean; canPrint: boolean };
type Data = {
  campusId: string;
  entries: Row[];
  events: Row[];
  academicYears: Row[];
  terms: Row[];
  classes: Row[];
  sections: Row[];
  subjects: Row[];
  staff: Row[];
  examTypes: Row[];
  gradingSchemes: Row[];
  gradeBoundaries: Row[];
  assessments: Row[];
  markRoster: Row[];
  canManage: boolean;
  canManageEvents: boolean;
  canManageTypes: boolean;
  canManageAssessments: boolean;
  canManageGrading: boolean;
  canEnterMarks: boolean;
};
const empty: Data = {
  campusId: "",
  entries: [],
  events: [],
  academicYears: [],
  terms: [],
  classes: [],
  sections: [],
  subjects: [],
  staff: [],
  examTypes: [],
  gradingSchemes: [],
  gradeBoundaries: [],
  assessments: [],
  markRoster: [],
  canManage: false,
  canManageEvents: false,
  canManageTypes: false,
  canManageAssessments: false,
  canManageGrading: false,
  canEnterMarks: false,
};
const emptyResults: ResultData = { campusId: "", assessments: [], roster: [], canApprove: false, canPublish: false, canPrint: false };
const nice = (v: unknown) =>
  new Date(`${String(v)}T00:00:00`).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
const clock = (v: unknown) => {
  const [h, m] = String(v).split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
};
export default function ExaminationSchedulePanel() {
  const dialogs=useAppDialogs();
  const [editingRecord,setEditingRecord]=useState<{entity:string;row:Row}|null>(null),[recordBusy,setRecordBusy]=useState(false);
  const recordEditor=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(editingRecord)recordEditor.current?.scrollIntoView({behavior:"smooth",block:"start"});},[editingRecord]);
  const [data, setData] = useState<Data>(empty),
    [tab, setTab] = useState("analytics"),
    [busy, setBusy] = useState(true),
    [message, setMessage] = useState(""),
    [selectedAssessment, setSelectedAssessment] = useState(""),
    [resultData, setResultData] = useState<ResultData>(emptyResults),
    [resultAssessment, setResultAssessment] = useState("");
  const load = async (assessmentId = selectedAssessment) => {
    setBusy(true);
    setMessage("");
    try {
      const r = await fetch(
          `/api/examination-schedule${assessmentId ? `?assessmentId=${encodeURIComponent(assessmentId)}` : ""}`,
          { cache: "no-store" },
        ),
        j = (await r.json().catch(() => ({
          error: "The server returned an empty response. Please try again.",
        }))) as Data & { error?: string };
      if (!r.ok) throw new Error(j.error || "Unable to load schedules.");
      setData(j);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Unable to load schedules.");
    } finally {
      setBusy(false);
    }
  };
  const loadResults = async (assessmentId = resultAssessment) => {
    const r = await fetch(`/api/examination-results${assessmentId ? `?assessmentId=${encodeURIComponent(assessmentId)}` : ""}`, { cache: "no-store" }),
      j = await r.json().catch(() => ({ error: "The server returned an empty response. Please try again." })) as ResultData & { error?: string };
    if (!r.ok) { setMessage(j.error || "Unable to load result workflow."); return; }
    setResultData(j);
  };
  useEffect(() => {
    void load();
    void loadResults();
    // Initial campus load only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const openResults = async (id: string) => { setResultAssessment(id); await loadResults(id); };
  const resultAction = async (action: string) => {
    if (!resultAssessment) return;
    const remarks = action === "return" || action === "unpublish" ? await dialogs.prompt("Reason for this action:") : "";
    if ((action === "return" || action === "unpublish") && !remarks) return;
    const r = await fetch("/api/examination-results", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, assessmentId: resultAssessment, campusId: resultData.assessments.find(a=>a.id===resultAssessment)?.campus_id || resultData.campusId, remarks }) }),
      j = await r.json().catch(() => ({ error: "The server returned an empty response. Please try again." })) as { error?: string; status?: string };
    if (!r.ok) { setMessage(j.error || "Unable to update results."); return; }
    setMessage(`Results moved to ${j.status}.`); await loadResults(resultAssessment); await load(selectedAssessment);
  };
  const openMarks = async (id: string) => {
    setSelectedAssessment(id);
    setTab("marks");
    await load(id);
  };
  const editMark = (studentId: string, field: string, value: unknown) =>
    setData((current) => ({
      ...current,
      markRoster: current.markRoster.map((row) =>
        row.student_id === studentId ? { ...row, [field]: value } : row,
      ),
    }));
  const saveMarks = async () => {
    setMessage("");
    setBusy(true);
    try {
      const r = await fetch("/api/examination-schedule", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "save_marks",
          campusId: data.assessments.find(a=>a.id===selectedAssessment)?.campus_id || data.campusId,
          assessmentId: selectedAssessment,
          records: data.markRoster.map((v) => ({
            studentId: v.student_id,
            enrollmentId: v.enrollment_id,
            obtainedMarks: v.obtained_marks ?? "",
            isAbsent: Boolean(v.is_absent),
            teacherRemarks: v.teacher_remarks ?? "",
          })),
        }),
      }),
        j = (await r
          .json()
          .catch(() => ({
            error: "The server returned an empty response. Please try again.",
          }))) as {
          error?: string;
          saved?: number;
          pending?: number;
          status?: string;
        };
      if (!r.ok) {
        setMessage(j.error || "Unable to save marks.");
        return;
      }
      setMessage(
        j.pending
          ? `Saved marks for ${j.saved ?? 0} students. ${j.pending} students are still pending.`
          : `Saved and calculated results for ${j.saved ?? data.markRoster.length} students.`,
      );
      await load(selectedAssessment);
      setResultAssessment(selectedAssessment);
      await loadResults(selectedAssessment);
    } catch {
      setMessage("The marks service could not be reached. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };
  const send = async (e: FormEvent<HTMLFormElement>, action: string) => {
    e.preventDefault();if(recordBusy)return;if(!data.campusId){setMessage('Select a campus in the dashboard to create an examination record.');return;}const form=e.currentTarget;setRecordBusy(true);setMessage('');
    try{const body=Object.fromEntries(new FormData(form)),response=await fetch('/api/examination-schedule',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,campusId:data.campusId,...body})}),result=await response.json().catch(()=>({error:'The server returned an empty response. Please try again.'}));if(!response.ok)throw Error(result.error||'Unable to save.');form.reset();await load();setMessage('Record created.');}catch(error){setMessage((error as Error).message);}finally{setRecordBusy(false);}
  };
  const maintainRecord=async(entity:string,row:Row,method:string,changes:Record<string,unknown>={})=>{
    if(!row.campus_id&&!data.campusId){setMessage('Select a campus in the dashboard to manage examination settings.');return;}
    const label=String(row.title||row.name||row.exam_name||row.grade_label||'this record');
    if(method==='DELETE'&&!await dialogs.confirm(`Permanently delete ${label}? ${entity==='grading_scheme'?'Its unused grade bands will also be removed. ':''}Assessments with marks or result history and in-use configuration cannot be deleted.`,{title:'Delete examination record',confirmLabel:'Delete'}))return;
    if(changes.status&&!await dialogs.confirm(`${changes.status==='active'?'Activate':'Deactivate'} ${label}? Existing results will be preserved.`))return;
    setRecordBusy(true);setMessage('');try{const response=await fetch('/api/examination-schedule/records',{method,headers:{'content-type':'application/json'},body:JSON.stringify({entity,id:row.id,campusId:row.campus_id||data.campusId,expectedUpdatedAt:row.updated_at,...changes})}),result=await response.json();if(!response.ok)throw Error(result.error||'Record could not be saved.');setEditingRecord(null);if(method==='DELETE'&&row.id===selectedAssessment)setSelectedAssessment('');if(method==='DELETE'&&row.id===resultAssessment)setResultAssessment('');await load(method==='DELETE'&&row.id===selectedAssessment?'':selectedAssessment);await loadResults(method==='DELETE'&&row.id===resultAssessment?'':resultAssessment);setMessage(method==='DELETE'?'Record deleted.':'Record updated.');}catch(error){setMessage((error as Error).message);}finally{setRecordBusy(false);}
  };
  const cancelSchedule=async(entity:string,row:Row)=>{if(!await dialogs.confirm(`Cancel ${String(row.exam_name||row.title)}? The original record will be kept in history.`))return;setRecordBusy(true);try{const response=await fetch('/api/examination-schedule',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:entity==='exam'?'cancel_exam':'cancel_event',id:row.id,campusId:row.campus_id||data.campusId})}),result=await response.json();if(!response.ok)throw Error(result.error||'Unable to cancel.');setEditingRecord(null);await load();setMessage('Record cancelled; history retained.');}catch(error){setMessage((error as Error).message);}finally{setRecordBusy(false);}};
  const recordActions=(entity:string,row:Row,allowed:boolean)=>{if(!allowed)return null;const locked=entity==='assessment'&&!['draft','marks_entered'].includes(String(row.status));const protectedDelete=entity==='assessment'&&(row.status!=='draft'||Number(row.marked_count)>0||Number(row.history_count)>0)||['exam_type','grading_scheme'].includes(entity)&&Number(row.used_count)>0||entity==='grade_boundary'&&Number(data.gradingSchemes.find(s=>s.id===row.grading_scheme_id)?.used_count)>0;
    return <span className="exam-crud-actions"><button type="button" disabled={recordBusy||locked||entity==='grade_boundary'&&protectedDelete} aria-label={`Edit ${String(row.title||row.name||row.exam_name||row.grade_label)}`} title={locked?'Return results for correction before editing':'Edit'} onClick={()=>setEditingRecord({entity,row})}><ExamIcon kind="edit"/></button>{['exam','event'].includes(entity)&&<button type="button" disabled={recordBusy} aria-label={`Cancel ${String(row.exam_name||row.title)}`} title="Cancel and keep history" onClick={()=>void cancelSchedule(entity,row)}><ExamIcon kind="status"/></button>}{['exam_type','grading_scheme'].includes(entity)&&<button type="button" disabled={recordBusy} aria-label={`${row.status==='active'?'Deactivate':'Activate'} ${row.name}`} title={row.status==='active'?'Deactivate':'Activate'} onClick={()=>void maintainRecord(entity,row,'PATCH',{status:row.status==='active'?'archived':'active'})}><ExamIcon kind="status"/></button>}<button type="button" disabled={recordBusy||locked||protectedDelete} aria-label={`Delete ${String(row.title||row.name||row.exam_name||row.grade_label)}`} title={protectedDelete?'Linked records protect this item from deletion':'Delete mistaken record'} onClick={()=>void maintainRecord(entity,row,'DELETE')}><ExamIcon kind="delete"/></button></span>;
  };
  const upcoming = useMemo(
    () =>
      [...data.entries].filter(
        (v) => String(v.exam_date) >= new Date().toISOString().slice(0, 10),
      ),
    [data.entries],
  );
  if (busy)
    return (
      <div className="foundation-page">
        <div className="timetable-loading">Loading examination calendar…</div>
      </div>
    );
  const year =
    data.academicYears.find((v) => v.is_current) || data.academicYears[0];
  return (
    <div className={cn("foundation-page exam-schedule-page dashboard-module-page",moduleSurface)}>
      <div className="phase-heading">
        <div>
          <h1>Examinations, results and performance analysis</h1>
          <p>
            {data.canManageAssessments?"Define examination types, assessment plans and transparent grading rules while retaining campus timetables and events.":"View relevant assessments, subject results, examination duties and school events."}
          </p>
        </div>
        <span className="phase-badge complete">
          {data.assessments.length} assessments
        </span>
      </div>
      <section className="exam-summary">
        <article>
          <span>📝</span>
          <b>{data.examTypes.length}</b>
          <small>Examination types</small>
        </article>
        <article>
          <span>📅</span>
          <b>{data.assessments.length}</b>
          <small>Configured assessments</small>
        </article>
        <article>
          <span>🏫</span>
          <b>{data.gradingSchemes.length}</b>
          <small>Grading schemes</small>
        </article>
        <article>
          <span>👩‍🏫</span>
          <b>{upcoming.length}</b>
          <small>Upcoming timetable entries</small>
        </article>
      </section>
      {message && <p className="timetable-message">{message}</p>}
      <section className="exam-workspace">
        <nav className="exam-navigation" aria-label="Examination tasks">
          {[
            ["Results & analysis", [["analytics", "Performance analysis"], ["marks", "Marks entry"], ["results", "Approval & result cards"]]],
            ["Exam setup", [["assessments", "Exam assessments"], ["create-assessment", "Create exam assessment"], ["exam-types", "Exam types"], ["grading", "Grade configuration"]]],
            ["Scheduling", [["exams", "Examination timetable"], ["add-exam", "Schedule examination"], ["calendar", "Events calendar"], ["add-event", "Add event"]]],
          ].map(([group, items]) => {
            const allowed=(items as string[][]).filter(([id])=>id==="create-assessment"?data.canManageAssessments:id==="exam-types"?data.canManageTypes:id==="grading"?data.canManageGrading:id==="add-exam"?data.canManage:id==="add-event"?data.canManageEvents:id==="marks"?data.canEnterMarks:true);
            return allowed.length? <div key={String(group)}>
              <strong>{String(group)}</strong>
              {allowed.map(([id, label]) => (
                <button
                  key={id}
                  className={tab === id ? "active" : ""}
                  aria-current={tab === id ? "page" : undefined}
                  onClick={() => {
                    setEditingRecord(null);setTab(id);
                    if (id === "results") void loadResults(resultAssessment || selectedAssessment);
                  }}
                >
                  {id==="results"&&!data.canManageAssessments?"Subject results":label}
                </button>
              ))}
            </div>:null;
          })}
        </nav>
        {editingRecord&&<div ref={recordEditor} className="exam-record-editor"><ExamRecordEditor key={editingRecord.entity+editingRecord.row.id} entity={editingRecord.entity} row={editingRecord.row} data={data} busy={recordBusy} cancel={()=>setEditingRecord(null)} save={changes=>maintainRecord(editingRecord.entity,editingRecord.row,'PATCH',changes)}/></div>}
        {tab === "analytics" && <ExaminationPerformancePanel />}
        {tab === "results" && (
          <div className="results-workspace">
            <header className="results-header">
              <div><h2>Result approval and result-card printing</h2><p>Select an assessment below. After it is published, use the Print card action beside each student to open the school-branded result card for printing or PDF saving.</p></div>
              <select value={resultAssessment} onChange={(e) => void openResults(e.target.value)}><option value="">Select assessment</option>{resultData.assessments.map((v) => <option key={v.id} value={v.id}>{v.title as string} · {v.class_name as string} · {v.subject_name as string}</option>)}</select>
            </header>
            {!resultAssessment ? <div className="academic-empty"><span>✅</span><h3>Select results to review</h3><p>Only campus-owned assessments appear in this approval queue.</p></div> : (() => {
              const selected = resultData.assessments.find((v) => v.id === resultAssessment), status = String(selected?.status || "draft"), marked = Number(selected?.marked_count || 0), eligible = Number(selected?.eligible_count || 0), readyToSubmit = eligible > 0 && marked >= eligible;
              return <>
                <section className="result-approval-summary">
                  <article><small>Workflow status</small><b className={`result-status ${status}`}>{status.replaceAll("_", " ")}</b></article>
                  <article><small>Marked students</small><b>{marked} / {eligible || "—"}</b></article>
                  <article><small>Class average</small><b>{selected?.class_average == null ? "—" : `${selected.class_average}%`}</b></article>
                  <article><small>Passed / absent</small><b>{Number(selected?.passed_count || 0)} / {Number(selected?.absent_count || 0)}</b></article>
                </section>
                <div className="result-actions">
                  {(status === "marks_entered" || status === "draft" && readyToSubmit) && data.canEnterMarks && <button onClick={() => void resultAction("submit")}>Submit for approval</button>}
                  {status === "submitted" && resultData.canApprove && <><button onClick={() => void resultAction("approve")}>Approve results</button><button className="secondary" onClick={() => void resultAction("return")}>Return for correction</button></>}
                  {status === "approved" && resultData.canPublish && <><button onClick={() => void resultAction("publish")}>Publish results</button><button className="secondary" onClick={() => void resultAction("return")}>Return for correction</button></>}
                  {status === "published" && resultData.canPublish && <button className="secondary" onClick={() => void resultAction("unpublish")}>Unpublish</button>}
                  <span>{status === "published" ? "Published results are locked and printable." : status === "draft" && !readyToSubmit ? `${Math.max(0, eligible-marked)} student result(s) still pending.` : "Result cards become available after publication."}</span>
                </div>
                <SearchFirstList label="records"><div className="result-review-table"><div className="head"><span>Student</span><span>Marks</span><span>Grade</span><span>Status</span><span>Remarks</span><span>Result card</span></div>{resultData.roster.map((v) => <div key={String(v.student_id)}><span><b>{v.first_name as string} {v.last_name as string}</b><small>{v.admission_number as string} · Roll {String(v.roll_number || "—")}</small></span><span>{Boolean(v.is_absent) ? "Absent" : `${String(v.obtained_marks)} · ${String(v.percentage)}%`}</span><span>{String(v.grade_label || "—")}</span><span><i className={Boolean(v.is_passing) ? "pass" : "fail"}>{Boolean(v.is_passing) ? "Pass" : "Not passing"}</i></span><span>{String(v.teacher_remarks || "—")}</span><span>{status === "published" && resultData.canPrint ? <a target="_blank" rel="noreferrer" href={`/api/examination-results/cards/${v.student_id}?assessmentId=${resultAssessment}`}>Print card</a> : "Locked"}</span></div>)}</div></SearchFirstList>
              </>;
            })()}
          </div>
        )}
        {tab === "marks" && (
          <div className="marks-workspace">
            <header>
              <div>
                <h2>Marks entry and teacher remarks</h2>
                <p>
                  Choose an assessment, enter each student’s marks, and let
                  HAZA-SMS calculate percentages, grades and pass status.
                </p>
              </div>
              <select
                value={selectedAssessment}
                onChange={(e) => void openMarks(e.target.value)}
              >
                <option value="">Select assessment</option>
                {data.assessments.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.title as string} · {v.class_name as string} ·{" "}
                    {v.subject_name as string}
                  </option>
                ))}
              </select>
            </header>
            {!selectedAssessment ? (
              <div className="academic-empty">
                <span>✍️</span>
                <h3>Select an assessment to begin</h3>
                <p>
                  The correct enrolled students will be loaded automatically.
                </p>
              </div>
            ) : data.markRoster.length ? (
              <>
                <SearchFirstList label="records"><div className="marks-table-wrap">
                  <table className="marks-table">
                    <thead>
                      <tr>
                        <th>Student</th>
                        <th>Roll no.</th>
                        <th>Marks</th>
                        <th>Absent</th>
                        <th>Result</th>
                        <th>Teacher remarks</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.markRoster.map((v) => {
                        const assessment = data.assessments.find(
                            (a) => a.id === selectedAssessment,
                          ),
                          max = Number(assessment?.maximum_marks || 100),
                          marks =
                            v.obtained_marks == null
                              ? ""
                              : String(v.obtained_marks),
                          percentage = Boolean(v.is_absent)
                            ? null
                            : marks === ""
                              ? null
                              : Math.round((Number(marks) / max) * 10000) / 100;
                        return (
                          <tr key={v.id || String(v.student_id)}>
                            <td>
                              <b>
                                {v.first_name as string} {v.last_name as string}
                              </b>
                              <small>{v.admission_number as string}</small>
                            </td>
                            <td>{(v.roll_number as string) || "—"}</td>
                            <td>
                              <div className="mark-input">
                                <input
                                  type="number"
                                  min="0"
                                  max={max}
                                  step="0.01"
                                  value={marks}
                                  disabled={Boolean(v.is_absent)}
                                  onChange={(e) =>
                                    editMark(
                                      String(v.student_id),
                                      "obtained_marks",
                                      e.target.value,
                                    )
                                  }
                                />
                                <span>/ {max}</span>
                              </div>
                            </td>
                            <td>
                              <input
                                className="marks-check"
                                type="checkbox"
                                checked={Boolean(v.is_absent)}
                                onChange={(e) =>
                                  editMark(
                                    String(v.student_id),
                                    "is_absent",
                                    e.target.checked ? 1 : 0,
                                  )
                                }
                              />
                            </td>
                            <td>
                              {Boolean(v.is_absent) ? (
                                <span className="result-pill absent">
                                  Absent
                                </span>
                              ) : v.grade_label ? (
                                <span
                                  className={`result-pill ${Boolean(v.is_passing) ? "pass" : "fail"}`}
                                >
                                  {v.grade_label as string} ·{" "}
                                  {v.percentage as number}%
                                </span>
                              ) : percentage == null ? (
                                <span className="result-pill">Pending</span>
                              ) : (
                                <span className="result-pill">
                                  {percentage}%
                                </span>
                              )}
                            </td>
                            <td>
                              <input
                                value={String(v.teacher_remarks || "")}
                                onChange={(e) =>
                                  editMark(
                                    String(v.student_id),
                                    "teacher_remarks",
                                    e.target.value,
                                  )
                                }
                                placeholder="Progress note or support needed"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div></SearchFirstList>
                <footer>
                  <span>{data.markRoster.length} enrolled students</span>
                  <button
                    disabled={!data.canEnterMarks || busy}
                    onClick={() => void saveMarks()}
                  >
                    {busy ? "Saving marks…" : "Save marks and calculate results"}
                  </button>
                </footer>
              </>
            ) : (
              <div className="academic-empty">
                <span>👥</span>
                <h3>No eligible students</h3>
                <p>
                  Students must have an active enrollment matching this
                  assessment’s year, campus, class and section.
                </p>
              </div>
            )}
          </div>
        )}
        {tab === "assessments" &&
          (data.assessments.length ? (
            <div className="assessment-grid">
              {data.assessments.map((v) => (
                <article key={v.id}>
                  <div className="assessment-card-top">
                    <span>🧾</span>
                    <small>{String(v.status).toUpperCase()}</small>
                  </div>
                  <h3>{v.title as string}</h3>
                  <p>
                    {v.examination_type_name as string} ·{" "}
                    {v.assessment_mode as string}
                  </p>
                  <dl>
                    <div>
                      <dt>Class</dt>
                      <dd>
                        {v.class_name as string}
                        {v.section_name ? ` / ${v.section_name}` : ""}
                      </dd>
                    </div>
                    <div>
                      <dt>Subject</dt>
                      <dd>{v.subject_name as string}</dd>
                    </div>
                    <div>
                      <dt>Date</dt>
                      <dd>{nice(v.assessment_date)}</dd>
                    </div>
                    <div>
                      <dt>Marks</dt>
                      <dd>
                        {v.passing_marks as number} /{" "}
                        {v.maximum_marks as number} pass
                      </dd>
                    </div>
                  </dl>
                  <footer>
                    {recordActions('assessment',v,data.canManageAssessments)}
                    <span>{v.weightage as number}% weightage</span>
                    <span>
                      {(v.grading_scheme_name as string) || "No grading scheme"}
                    </span>
                    {data.canEnterMarks && (
                      <button onClick={() => void openMarks(v.id)}>
                        Enter marks
                      </button>
                    )}
                  </footer>
                </article>
              ))}
            </div>
          ) : (
            <div className="academic-empty">
              <span>🧾</span>
              <h3>No assessments configured</h3>
              <p>
                Create a class and subject assessment with marks and grading
                rules.
              </p>
              {data.canManageAssessments && (
                <button onClick={() => setTab("create-assessment")}>
                  ＋ Create exam assessment
                </button>
              )}
            </div>
          ))}
        {tab === "exam-types" && (
          <div className="exam-config-grid">
            <section>
              <h2>Reusable examination types</h2>
              <p>
                Standardize how assessments are classified across the school.
              </p>
              <div className="exam-type-grid">
                {data.examTypes.map((v) => (
                  <article key={v.id}>
                    <span>📝</span>
                    <div>
                      <h3>{v.name}</h3>
                      <p>
                        {v.code as string} · {v.assessment_mode as string}
                      </p>
                    </div>
                    <b>{v.default_weightage as number}% · {String(v.status)}</b>{recordActions('exam_type',v,data.canManageTypes)}
                  </article>
                ))}
              </div>
            </section>
            {data.canManageTypes && (
              <form
                className="exam-form compact"
                onSubmit={(e) => send(e, "create_exam_type")}
              >
                <h2>Add examination type</h2>
                <label>
                  Name
                  <input name="name" placeholder="Term Examination" required />
                </label>
                <div>
                  <label>
                    Code
                    <input name="code" placeholder="TERM" required />
                  </label>
                  <label>
                    Mode
                    <select name="assessmentMode">
                      <option value="written">Written</option>
                      <option value="oral">Oral</option>
                      <option value="practical">Practical</option>
                      <option value="project">Project</option>
                      <option value="mixed">Mixed</option>
                    </select>
                  </label>
                </div>
                <label>
                  Default weightage
                  <input
                    type="number"
                    name="defaultWeightage"
                    min="1"
                    max="100"
                    defaultValue="100"
                  />
                </label>
                <label className="check-label">
                  <input type="checkbox" name="requiresApproval" /> Results
                  require approval
                </label>
                <button>Save type</button>
              </form>
            )}
          </div>
        )}
        {tab === "grading" && (
          <div className="grading-grid">
            <section>
              <h2>Grading schemes</h2>
              {data.gradingSchemes.map((s) => (
                <article key={s.id}>
                  <header>
                    <div>
                      <h3>{s.name}</h3>
                      <p>
                        {s.code as string} ·{" "}
                        {(s.academic_year_name as string) ||
                          "All academic years"}
                      </p>
                    </div>
                    <span>{String(s.status)}{Boolean(s.is_default)?' · Default':''}</span>{recordActions('grading_scheme',s,data.canManageGrading)}
                  </header>
                  <div className="grade-bands">
                    {data.gradeBoundaries
                      .filter((b) => b.grading_scheme_id === s.id)
                      .map((b) => (
                        <div key={b.id}>
                          <b>{b.grade_label as string}</b>
                          <span>
                            {b.minimum_percentage as number}–
                            {b.maximum_percentage as number}%
                          </span>
                          <small>
                            {Boolean(b.is_passing) ? "Pass" : "Not passing"}
                          </small>{recordActions('grade_boundary',b,data.canManageGrading)}
                        </div>
                      ))}
                  </div>
                </article>
              ))}
            </section>
            {data.canManageGrading && (
              <section className="grading-forms">
                <form
                  className="exam-form compact"
                  onSubmit={(e) => send(e, "create_grading_scheme")}
                >
                  <h2>New grading scheme</h2>
                  <div>
                    <label>
                      Name
                      <input
                        name="name"
                        placeholder="Standard grading"
                        required
                      />
                    </label>
                    <label>
                      Code
                      <input name="code" placeholder="STD" required />
                    </label>
                  </div>
                  <label>
                    Academic year
                    <select name="academicYearId">
                      <option value="">All years</option>
                      {data.academicYears.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="check-label">
                    <input type="checkbox" name="isDefault" /> Set as default
                  </label>
                  <button>Save scheme</button>
                </form>
                <form
                  className="exam-form compact"
                  onSubmit={(e) => send(e, "add_grade_boundary")}
                >
                  <h2>Add grade band</h2>
                  <label>
                    Scheme
                    <select name="gradingSchemeId" required>
                      <option value="">Select scheme</option>
                      {data.gradingSchemes.filter(v=>v.status==='active'&&Number(v.used_count)===0).map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div>
                    <label>
                      Grade
                      <input name="label" placeholder="A+" required />
                    </label>
                    <label>
                      Minimum %
                      <input
                        type="number"
                        name="minimumPercentage"
                        min="0"
                        max="100"
                        required
                      />
                    </label>
                    <label>
                      Maximum %
                      <input
                        type="number"
                        name="maximumPercentage"
                        min="0"
                        max="100"
                        required
                      />
                    </label>
                  </div>
                  <label>
                    Grade point
                    <input
                      type="number"
                      name="gradePoint"
                      min="0"
                      max="10"
                      step="0.01"
                    />
                  </label>
                  <label>
                    Remarks
                    <input name="remarks" placeholder="Outstanding" />
                  </label>
                  <label className="check-label">
                    <input type="checkbox" name="isPassing" /> Passing grade
                  </label>
                  <button disabled={recordBusy||!data.gradingSchemes.some(v=>v.status==='active'&&Number(v.used_count)===0)}>Add grade band</button>{!data.gradingSchemes.some(v=>v.status==='active'&&Number(v.used_count)===0)&&<p>Create an unused active grading scheme before adding bands.</p>}
                </form>
              </section>
            )}
          </div>
        )}
        {tab === "create-assessment" && (
          <form
            className="exam-form"
            onSubmit={(e) => send(e, "create_assessment")}
          >
            <header>
              <span>🧾</span>
              <div>
                <h2>Create exam assessment</h2>
                <p>
                  Connect the assessment to the selected campus, academic year,
                  class and subject.
                </p>
              </div>
            </header>
            <input type="hidden" name="academicYearId" value={year?.id || ""} />
            <label>
              Assessment title
              <input name="title" placeholder="Term 1 Mathematics" required />
            </label>
            <div>
              <label>
                Examination type
                <select name="examinationTypeId" required>
                  <option value="">Select type</option>
                  {data.examTypes.filter(v=>v.status==='active').map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Term
                <select name="termId">
                  <option value="">No term</option>
                  {data.terms
                    .filter((v) => !year || v.academic_year_id === year.id)
                    .map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Grading scheme
                <select name="gradingSchemeId">
                  <option value="">No scheme</option>
                  {data.gradingSchemes.filter(v=>v.status==='active').map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div>
              <label>
                Class
                <select name="classId" required>
                  <option value="">Select class</option>
                  {data.classes.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Section
                <select name="sectionId">
                  <option value="">All sections</option>
                  {data.sections.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Subject
                <select name="subjectId" required>
                  <option value="">Select subject</option>
                  {data.subjects.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div>
              <label>
                Assessment date
                <input type="date" name="assessmentDate" required />
              </label>
              <label>
                Maximum marks
                <input
                  type="number"
                  name="maximumMarks"
                  min="1"
                  defaultValue="100"
                  required
                />
              </label>
              <label>
                Passing marks
                <input
                  type="number"
                  name="passingMarks"
                  min="0"
                  defaultValue="40"
                  required
                />
              </label>
              <label>
                Weightage %
                <input
                  type="number"
                  name="weightage"
                  min="1"
                  max="100"
                  defaultValue="100"
                  required
                />
              </label>
            </div>
            <button
              disabled={!data.canManageAssessments || !data.examTypes.some(v=>v.status==='active')}
            >
              Save assessment
            </button>
            {!data.examTypes.some(v=>v.status==='active') && <p>Create or activate an examination type first.</p>}
          </form>
        )}
        {tab === "exams" &&
          (data.entries.length ? (
            <SearchFirstList label="records"><div className="exam-list">
              {data.entries.map((v) => (
                <article key={v.id}>
                  <time>
                    <b>{String(v.exam_date).slice(8, 10)}</b>
                    <small>
                      {new Date(
                        `${String(v.exam_date)}T00:00:00`,
                      ).toLocaleDateString("en", { month: "short" })}
                    </small>
                  </time>
                  <div>
                    <small>
                      {String(v.exam_type).toUpperCase()} ·{" "}
                      {v.class_name as string}
                      {v.section_name ? ` / ${v.section_name}` : ""}
                    </small>
                    <h3>
                      {v.exam_name as string} — {v.subject_name as string}
                    </h3>
                    <p>
                      {clock(v.starts_at)}–{clock(v.ends_at)} ·{" "}
                      {String(v.room_name || "Room not assigned")} ·{" "}
                      {v.maximum_marks as number} marks
                    </p>
                  </div>
                  <aside>
                    <span>
                      {v.invigilator_name
                        ? `👩‍🏫 ${v.invigilator_name}`
                        : "Invigilator pending"}
                    </span>
                    {recordActions('exam',v,data.canManage)}
                  </aside>
                </article>
              ))}
            </div></SearchFirstList>
          ) : (
            <div className="academic-empty">
              <span>📝</span>
              <h3>No examinations scheduled</h3>
              <p>
                Create the first examination timetable entry for this campus.
              </p>
              {data.canManage && (
                <button onClick={() => setTab("add-exam")}>
                  ＋ Schedule examination
                </button>
              )}
            </div>
          ))}
        {tab === "calendar" &&
          (data.events.length ? (
            <div className="event-grid">
              {data.events.map((v) => (
                <article key={v.id}>
                  <span>
                    {v.event_type === "holiday"
                      ? "🌴"
                      : v.event_type === "meeting"
                        ? "🤝"
                        : "📌"}
                  </span>
                  <small>
                    {nice(v.starts_on)}
                    {v.ends_on !== v.starts_on ? ` — ${nice(v.ends_on)}` : ""}
                  </small>
                  <h3>{v.title as string}</h3>
                  <p>
                    {String(v.location || "School campus")} · {v.audience as string}
                  </p>
                  {Boolean(v.description) && <p>{v.description as string}</p>}
                  {recordActions('event',v,data.canManageEvents)}
                </article>
              ))}
            </div>
          ) : (
            <div className="academic-empty">
              <span>📅</span>
              <h3>No events in the calendar</h3>
              <p>Add holidays, meetings, examinations and school activities.</p>
              {data.canManageEvents && (
                <button onClick={() => setTab("add-event")}>
                  ＋ Add event
                </button>
              )}
            </div>
          ))}
        {tab === "add-exam" && (
          <form className="exam-form" onSubmit={(e) => send(e, "create_exam")}>
            <header>
              <span>📝</span>
              <div>
                <h2>Schedule an examination</h2>
                <p>Room and invigilator conflicts are checked before saving.</p>
              </div>
            </header>
            <input type="hidden" name="academicYearId" value={year?.id || ""} />
            <label>
              Examination name
              <input
                name="examName"
                placeholder="Mid-term Examination"
                required
              />
            </label>
            <div>
              <label>
                Type
                <select name="examType">
                  <option value="monthly">Monthly assessment</option>
                  <option value="term">Term examination</option>
                  <option value="final">Final examination</option>
                  <option value="practical">Practical</option>
                  <option value="oral">Oral assessment</option>
                </select>
              </label>
              <label>
                Term
                <select name="termId">
                  <option value="">No term</option>
                  {data.terms
                    .filter((v) => !year || v.academic_year_id === year.id)
                    .map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                </select>
              </label>
            </div>
            <div>
              <label>
                Class
                <select name="classId" required>
                  <option value="">Select class</option>
                  {data.classes.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Section
                <select name="sectionId">
                  <option value="">All sections</option>
                  {data.sections.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Subject
                <select name="subjectId" required>
                  <option value="">Select subject</option>
                  {data.subjects.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div>
              <label>
                Date
                <input type="date" name="examDate" required />
              </label>
              <label>
                Starts
                <input type="time" name="startsAt" required />
              </label>
              <label>
                Ends
                <input type="time" name="endsAt" required />
              </label>
            </div>
            <div>
              <label>
                Room
                <input name="roomName" placeholder="Hall A" />
              </label>
              <label>
                Invigilator
                <select name="invigilatorId">
                  <option value="">Assign later</option>
                  {data.staff.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Maximum marks
                <input
                  type="number"
                  name="maximumMarks"
                  min="1"
                  max="1000"
                  defaultValue="100"
                />
              </label>
            </div>
            <label>
              Instructions / notes
              <textarea name="notes" rows={3} />
            </label>
            <button disabled={!data.canManage}>Save examination</button>
          </form>
        )}
        {tab === "add-event" && (
          <form className="exam-form" onSubmit={(e) => send(e, "create_event")}>
            <header>
              <span>📅</span>
              <div>
                <h2>Add a school event</h2>
                <p>Publish a campus event for the selected audience.</p>
              </div>
            </header>
            <input type="hidden" name="academicYearId" value={year?.id || ""} />
            <label>
              Event title
              <input
                name="title"
                placeholder="Parent-teacher meeting"
                required
              />
            </label>
            <div>
              <label>
                Event type
                <select name="eventType">
                  <option value="school">School activity</option>
                  <option value="holiday">Holiday</option>
                  <option value="meeting">Meeting</option>
                  <option value="examination">Examination</option>
                  <option value="sports">Sports</option>
                </select>
              </label>
              <label>
                Audience
                <select name="audience">
                  <option value="all">Everyone</option>
                  <option value="students">Students</option>
                  <option value="parents">Parents</option>
                  <option value="staff">Staff</option>
                </select>
              </label>
              <label>
                Location
                <input name="location" placeholder="Main hall" />
              </label>
            </div>
            <div>
              <label>
                Starts on
                <input type="date" name="startsOn" required />
              </label>
              <label>
                Ends on
                <input type="date" name="endsOn" required />
              </label>
              <label>
                Starts at
                <input type="time" name="startsAt" />
              </label>
              <label>
                Ends at
                <input type="time" name="endsAt" />
              </label>
            </div>
            <label>
              Description
              <textarea name="description" rows={3} />
            </label>
            <button disabled={!data.canManageEvents}>Add to calendar</button>
          </form>
        )}
      </section>
    </div>
  );
}

function ExamIcon({kind}:{kind:'edit'|'delete'|'status'}){return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{kind==='edit'?<path d="m16 3 5 5-12 12-6 1 1-6L16 3Z M13 6l5 5"/>:kind==='delete'?<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>:<path d="M12 2v10M6.3 5.7a9 9 0 1 0 11.4 0"/>}</svg>}
type EditorField={name:string;column:string;label:string;type?:string;options?:Row[];choices?:string[];optional?:boolean;disabled?:boolean;min?:number;max?:number};
function ExamRecordEditor({entity,row,data,busy,cancel,save}:{entity:string;row:Row;data:Data;busy:boolean;cancel:()=>void;save:(changes:Record<string,unknown>)=>Promise<void>}){
 const [classId,setClassId]=useState(String(row.class_id||'')),[yearId,setYearId]=useState(String(row.academic_year_id||''));
 const used=Number(row.used_count)>0,restricted=Number(row.marked_count)>0||Number(row.history_count)>0||row.status==='marks_entered';
 const years:EditorField={name:'academicYearId',column:'academic_year_id',label:'Academic year',options:data.academicYears},terms:EditorField={name:'termId',column:'term_id',label:'Term',options:data.terms.filter(t=>t.academic_year_id===yearId),optional:true},classes:EditorField={name:'classId',column:'class_id',label:'Class / batch',options:data.classes},sections:EditorField={name:'sectionId',column:'section_id',label:'Section',options:data.sections.filter(s=>s.class_id===classId),optional:true},subjects:EditorField={name:'subjectId',column:'subject_id',label:'Subject',options:data.subjects};
 let fields:EditorField[]=[];
 if(entity==='assessment'){fields=[{name:'title',column:'title',label:'Assessment title'}];if(!restricted)fields.push(years,terms,{name:'examinationTypeId',column:'examination_type_id',label:'Examination type',options:data.examTypes.filter(t=>t.status==='active')},{name:'gradingSchemeId',column:'grading_scheme_id',label:'Grading scheme',options:data.gradingSchemes.filter(g=>g.status==='active'),optional:true},classes,sections,subjects,{name:'assessmentDate',column:'assessment_date',label:'Assessment date',type:'date'},{name:'maximumMarks',column:'maximum_marks',label:'Maximum marks',type:'number',min:1},{name:'passingMarks',column:'passing_marks',label:'Passing marks',type:'number',min:0},{name:'weightage',column:'weightage',label:'Weightage %',type:'number',min:1,max:100});}
 if(entity==='exam_type')fields=[{name:'name',column:'name',label:'Name'},{name:'code',column:'code',label:'Code'},{name:'assessmentMode',column:'assessment_mode',label:'Mode',choices:['written','oral','practical','project','mixed'],disabled:used},{name:'defaultWeightage',column:'default_weightage',label:'Default weightage %',type:'number',min:1,max:100,disabled:used},{name:'requiresApproval',column:'requires_approval',label:'Results require approval',type:'checkbox',disabled:used}];
 if(entity==='grading_scheme')fields=[{name:'name',column:'name',label:'Name'},{name:'code',column:'code',label:'Code'},{...years,optional:true,disabled:used},{name:'isDefault',column:'is_default',label:'Default scheme for this year',type:'checkbox'}];
 if(entity==='grade_boundary')fields=[{name:'label',column:'grade_label',label:'Grade label'},{name:'minimumPercentage',column:'minimum_percentage',label:'Minimum %',type:'number',min:0,max:100},{name:'maximumPercentage',column:'maximum_percentage',label:'Maximum %',type:'number',min:0,max:100},{name:'gradePoint',column:'grade_point',label:'Grade point',type:'number',min:0,max:10,optional:true},{name:'remarks',column:'remarks',label:'Remarks',optional:true},{name:'isPassing',column:'is_passing',label:'Passing grade',type:'checkbox'}];
 if(entity==='exam')fields=[{name:'examName',column:'exam_name',label:'Examination name'},{name:'examType',column:'exam_type',label:'Examination category'},years,terms,classes,sections,subjects,{name:'examDate',column:'exam_date',label:'Examination date',type:'date'},{name:'startsAt',column:'starts_at',label:'Starts at',type:'time'},{name:'endsAt',column:'ends_at',label:'Ends at',type:'time'},{name:'roomName',column:'room_name',label:'Room',optional:true},{name:'invigilatorId',column:'invigilator_staff_id',label:'Invigilator',options:data.staff,optional:true},{name:'maximumMarks',column:'maximum_marks',label:'Maximum marks',type:'number',min:1,max:1000},{name:'notes',column:'notes',label:'Instructions / notes',type:'textarea',optional:true}];
 if(entity==='event')fields=[{name:'title',column:'title',label:'Event title'},{...years,optional:true},{name:'eventType',column:'event_type',label:'Event type',choices:['school','holiday','meeting','examination','sports']},{name:'audience',column:'audience',label:'Audience',choices:['all','students','parents','staff']},{name:'startsOn',column:'starts_on',label:'Starts on',type:'date'},{name:'endsOn',column:'ends_on',label:'Ends on',type:'date'},{name:'startsAt',column:'starts_at',label:'Starts at',type:'time',optional:true},{name:'endsAt',column:'ends_at',label:'Ends at',type:'time',optional:true},{name:'location',column:'location',label:'Location',optional:true},{name:'description',column:'description',label:'Description',type:'textarea',optional:true}];
 return <form className="exam-form exam-edit-form" onSubmit={e=>{e.preventDefault();const changes:Record<string,unknown>=Object.fromEntries(new FormData(e.currentTarget));for(const f of fields)if(f.type==='checkbox'&&!f.disabled)changes[f.name]=changes[f.name]==='on';void save(changes);}}><header><div><h2>Edit {entity.replaceAll('_',' ')}</h2><p>{restricted?'Marks or result history exist: only the assessment title can change.':used?'Linked assessments preserve grading policy; descriptive fields remain editable.':'Update the record below. Changes are validated and audited.'}</p></div></header><fieldset disabled={busy}><div className="exam-edit-fields">{fields.map(f=><label className={f.type==='checkbox'?'check-label':f.type==='textarea'?'exam-edit-wide':''} key={f.name}>{f.label}{f.options||f.choices?<select name={f.name} disabled={f.disabled} defaultValue={String(row[f.column]??'')} required={!f.optional} onChange={e=>{if(f.name==='classId')setClassId(e.target.value);if(f.name==='academicYearId')setYearId(e.target.value);}}>{f.optional&&<option value="">None / school-wide</option>}{f.options?f.options.map(o=><option key={o.id} value={o.id}>{o.name}</option>):f.choices?.map(v=><option key={v} value={v}>{v}</option>)}{row[f.column]&&f.options&&!f.options.some(o=>o.id===row[f.column])?<option value={String(row[f.column])}>Current selection (inactive)</option>:null}</select>:f.type==='textarea'?<textarea name={f.name} defaultValue={String(row[f.column]||'')} rows={3} maxLength={500}/>:f.type==='checkbox'?<input name={f.name} type="checkbox" defaultChecked={Boolean(row[f.column])} disabled={f.disabled}/>:<input name={f.name} type={f.type||'text'} defaultValue={String(row[f.column]??'')} required={!f.optional} disabled={f.disabled} min={f.min} max={f.max} step={f.name==='gradePoint'?'0.01':f.type==='number'?'1':undefined} maxLength={f.name==='code'?20:140}/>}</label>)}</div><footer><button type="button" onClick={cancel}>Cancel editing</button><button disabled={busy}>{busy?'Saving…':'Save changes'}</button></footer></fieldset></form>;
}
