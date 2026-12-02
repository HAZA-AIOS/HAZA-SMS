"use client";
import SearchFirstList from "./SearchFirstList";
import {useAppDialogs} from "./AppDialogs";

import { useCallback, useEffect, useState, type FormEvent } from "react";

type Attempt = { id: string; assessment_id: string; student_id: string; assessment_title: string; student_name: string; admission_number?: string; attempt_no: number; status: string; state_version: number; total_score: number | null; maxScore: number | null; percentage: number | null; passed: boolean | null };
type Assessment = { id:string; title:string; status:string; show_result:number; revision_no:number };
type Result = { attempts: Attempt[]; assessments: Assessment[]; isStudent: boolean; isParent: boolean; canReview: boolean; canManage: boolean };
type History = { actor_user_id: string; metadata_json: string; created_at: number };

export default function AssessmentGradebook() {
 const dialogs=useAppDialogs();
  const [data, setData] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<Attempt | null>(null);
  const [history, setHistory] = useState<History[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [bestOnly, setBestOnly] = useState(false);
  const [releaseId, setReleaseId] = useState("");
  const load = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch("/api/learning/assessments", { cache: "no-store", signal });
    const body = await response.json(); if (!response.ok) throw new Error(body.error || "Unable to load assessment results.");
    setData(body as Result);
  }, []);
  useEffect(() => { const controller = new AbortController(); void load(controller.signal).catch(e => { if (e.name !== "AbortError") setError(e.message); }); return () => controller.abort(); }, [load]);
  async function showHistory(row: Attempt) {
    setSelected(row); setHistory(null); setError("");
    try { const r = await fetch(`/api/learning/assessments?resultHistoryId=${encodeURIComponent(row.id)}`, {cache:"no-store"}), b = await r.json(); if(!r.ok) throw Error(b.error); setHistory(b.history); } catch(e) { setError((e as Error).message); }
  }
  async function correct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected) return; const form = new FormData(event.currentTarget); setBusy(true); setError("");
    try { const r=await fetch("/api/learning/assessments",{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({action:"result_override",id:selected.id,expectedVersion:selected.state_version,score:form.get("score"),reason:form.get("reason")})}), b=await r.json(); if(!r.ok) throw Error(b.error); await load(); setSelected(null); setHistory(null); } catch(e) { setError((e as Error).message); } finally {setBusy(false);}
  }
  async function toggleRelease() {
    const assessment=data?.assessments.find(x=>x.id===releaseId); if(!assessment)return;
    const release=!assessment.show_result;
    if(!await dialogs.confirm(`${release?'Release':'Hide'} graded scores for ${assessment.title}? This applies to all eligible attempts.`))return;
    setBusy(true);setError("");try {const r=await fetch("/api/learning/assessments",{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({action:"assessment_status",id:assessment.id,expectedRevision:assessment.revision_no,status:assessment.status,showResult:release})}),b=await r.json();if(!r.ok)throw Error(b.error);await load();}catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  if (error && !data) return <p role="alert" className="learning-message">{error}</p>;
  if (!data) return <p className="learning-empty">Loading assessment results…</p>;
  let attempts = data.attempts.filter(row => ["submitted", "graded", "expired"].includes(row.status));
  if(bestOnly) { const best = new Map<string,Attempt>(); for(const row of attempts) { if(row.status!=="graded" || row.percentage==null) continue; const key=`${row.assessment_id}:${row.student_id}`, old=best.get(key); if(!old || Number(row.percentage)>Number(old.percentage))best.set(key,row); } attempts=[...best.values()]; }
  return <section aria-label="Assessment results">
    <div className="gradebook-summary"><b>Assessment results</b><span>Scores use the saved assessment attempt. Results awaiting marking or release remain hidden from learners.</span></div>
    {error && <p role="alert" className="learning-message">{error}</p>}
    <div className="gradebook-controls"><label>Attempts<select value={bestOnly?"best":"all"} onChange={e=>setBestOnly(e.target.value==="best")}><option value="all">All attempts</option><option value="best">Best graded attempt per assessment</option></select></label>{!data.isStudent&&!data.isParent&&data.canReview&&<a href="/api/learning/assessments?exportResults=csv">Export assessment results CSV</a>}</div>
    {data.canManage&&<div className="gradebook-controls"><label>Result release for assessment<select value={releaseId} onChange={e=>setReleaseId(e.target.value)}><option value="">Select assessment</option>{data.assessments.filter(x=>["published","closed"].includes(x.status)).map(x=><option key={x.id} value={x.id}>{x.title} · {x.show_result?"released":"hidden"}</option>)}</select></label><button type="button" disabled={!releaseId||busy} onClick={()=>void toggleRelease()}>{data.assessments.find(x=>x.id===releaseId)?.show_result?"Hide graded scores":"Release graded scores"}</button></div>}
    <SearchFirstList browseOnFocus label="records"><div className="gradebook-register">
      <div><span>Student</span><span>Assessment</span><span>Attempt</span><span>Score</span><span>Percentage</span><span>Outcome</span><span>Status / actions</span></div>
      {attempts.map(row => <article key={row.id}>
        <span><b>{row.student_name}</b><small>{row.admission_number || ""}</small></span><span>{row.assessment_title}</span><span>{row.attempt_no}</span>
        <strong>{row.status !== "graded" || row.total_score == null ? "—" : `${row.total_score}/${row.maxScore ?? "?"}`}</strong><strong>{row.status !== "graded" || row.percentage == null ? "—" : `${Number(row.percentage).toFixed(1)}%`}</strong>
        <span>{row.status !== "graded" || row.passed == null ? "—" : row.passed ? "Passed" : "Not passed"}</span><span>{row.status === "submitted" ? "Awaiting marking" : row.status === "graded" && row.percentage == null ? "Awaiting release" : row.status}{data.canReview&&row.status==='graded'&&<button onClick={()=>void showHistory(row)}>Review result</button>}</span>
      </article>)}
      {!attempts.length && <div className="learning-empty">No submitted assessment results are available for this view.</div>}
    </div></SearchFirstList>
    {selected&&<div className="curriculum-modal" role="dialog" aria-modal="true" aria-labelledby="assessment-result-title"><form className="learning-card gradebook-modal" onSubmit={correct}><header><div><h2 id="assessment-result-title">Review assessment result</h2><p>{selected.student_name} · {selected.assessment_title} · Attempt {selected.attempt_no}</p></div><button type="button" aria-label="Close" onClick={()=>setSelected(null)}>×</button></header><p>Correcting a result updates its total and records the previous score and reason. Individual answers and automatic marks remain unchanged. Released results update immediately.</p><label>Corrected score<input name="score" type="number" min="0" max={Number(selected.maxScore ?? 0)} step="any" defaultValue={selected.total_score ?? ""} required disabled={selected.maxScore==null}/></label><label>Reason<textarea name="reason" minLength={5} maxLength={500} required /></label><h3>Correction history</h3>{history===null?<p>Loading history…</p>:!history.length?<p>No score corrections recorded.</p>:history.map((h,i)=>{let detail:Record<string,unknown>={};try{detail=JSON.parse(h.metadata_json)}catch{}return <p key={`${h.created_at}-${i}`}>{new Date(h.created_at).toLocaleString()} · {h.actor_user_id || "Unknown reviewer"} · {String(detail.previousScore ?? "—")} → {String(detail.score ?? "—")} · {String(detail.reason ?? "")}</p>})}<footer><button disabled={busy||selected.maxScore==null}>{busy?"Saving…":"Save correction"}</button><button type="button" onClick={()=>setSelected(null)}>Cancel</button></footer></form></div>}
  </section>;
}
