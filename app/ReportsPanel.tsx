"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import ReportCriteriaFields from "./ReportCriteriaFields";
import ReportPrintDesigner from "./ReportPrintDesigner";
import ReportBudgetEditor from "./ReportBudgetEditor";
import StudentStatementFinder from "./StudentStatementFinder";
import "./styles/report-finder.css";

type Report = {
  key: string;
  category: string;
  title: string;
  description: string;
  icon: string;
  snapshot?:boolean;
};
type Campus = { id: string; name: string };
type Column = { key: string; label: string; type?: "money" | "date" | "status" };
type Catalog = {
  currency:string;
  reports: Report[];
  campuses: Campus[];
  canExport: boolean;
  canManageBudget?:boolean;
  defaultCampusId?:string;
  allCampuses:boolean;
};
type Result = {
  report: Report;
  columns: Column[];
  rows: Array<Record<string, unknown>>;
  error?: string;
  hasMore?:boolean;
};

const today = new Date().toISOString().slice(0, 10);
const yearStart = `${today.slice(0, 4)}-01-01`;

function queryString(report: Report, campusId: string, from: string, to: string, selections:Record<string,string>) {
  const query = new URLSearchParams({ key: report.key, from, to });
  for(const [key,value] of Object.entries(selections))if(value)query.set(key,value);
  if (campusId) query.set("campusId", campusId);
  return query;
}

function display(value: unknown, type?: Column["type"],currency="") {
  if (value === null || value === undefined || value === "") return "—";
  if (type === "money")
    return [currency,Number(value).toLocaleString("en-GB",{maximumFractionDigits:2})].filter(Boolean).join(" ");
  return String(value);
}

export default function ReportsPanel() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [selected, setSelected] = useState<Report | null>(null);
  const [category, setCategory] = useState("All reports");
  const [search, setSearch] = useState("");
  const [campusId, setCampusId] = useState("");
  const [from, setFrom] = useState(yearStart);
  const [to, setTo] = useState(today);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const [selections,setSelections]=useState<Record<string,string>>({});
  const [printLayoutId,setPrintLayoutId]=useState("");
  const [offset,setOffset] = useState(0);

  useEffect(() => {
    let active = true;
    fetch("/api/reports", { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json()) as Catalog & { error?: string };
        if (!response.ok) throw new Error(body.error || "Reports could not be loaded.");
        if (active) {
          setCatalog(body);
          setCampusId(body.defaultCampusId || (body.allCampuses ? "" : body.campuses[0]?.id || ""));
          const requested = new URLSearchParams(window.location.search).get("report");
          if (requested) setSelected(body.reports.find(r => r.key === requested) ?? null);
        }
      })
      .catch((error: Error) => active && setMessage(error.message));
    return () => {
      active = false;
    };
  }, []);

  const categories = useMemo(
    () => ["All reports", ...new Set(catalog?.reports.map((report) => report.category) ?? [])],
    [catalog],
  );
  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (catalog?.reports ?? []).filter(
      (report) =>
        (category === "All reports" || report.category === category) &&
        (!term ||
          `${report.title} ${report.description} ${report.category}`.toLowerCase().includes(term)),
    );
  }, [catalog, category, search]);

  const pendingReport = useRef<AbortController | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => () => pendingReport.current?.abort(), []);
  useEffect(() => {
    if (selected && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [selected]);

  function clearPreview() {
    setOffset(0);
    pendingReport.current?.abort();
    pendingReport.current = null;
    setBusy(false);
    setResult(null);
    setMessage("");
  }

  function openReport(report: Report | null) {
    clearPreview();
    if (!report) dialog.current?.close();
    setSelections({});
    setPrintLayoutId("");
    setSelected(report);
  }

  function changeSelection(key:string,value:string){
    clearPreview();
    const next={...selections,[key]:value};
    if(key==="mode"||key==="detail"||key==="basis"||key==="historyScope"){
      for(const field of Object.keys(next))if(field.startsWith("f.")||["sort","group","amountKey","min","max"].includes(field))delete next[field];
    }
    const levels=["f.academic_year","f.stage","f.grade","f.class","f.section"];
    const level=levels.indexOf(key);
    if(level>=0){for(const field of levels.slice(level+1))delete next[field];delete next["f.student_record"];delete next["f.admission"];}
    if(key==="group"||key==="fine"){delete next.sort;delete next.direction;}
    if(key==="amountKey"||key==="fine"){delete next.min;delete next.max;}
    if(key==="fine")delete next.amountKey;
    setSelections(next);
  }
  async function runReport(start = 0) {
    if (!selected) return;
    clearPreview();
    const controller = new AbortController();
    pendingReport.current = controller;
    setBusy(true);
    try {
      const params = queryString(selected,campusId,from,to,selections);
      params.set("offset",String(start));
      const response = await fetch(`/api/reports?${params}`, {
        cache: "no-store", signal: controller.signal,
      });
      const body = (await response.json()) as Result;
      if (controller.signal.aborted) return;
      if (!response.ok) throw new Error(body.error || "The report could not be generated.");
      setOffset(start);
      setResult(body);
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : "The report could not be loaded. Try again.");
    } finally {
      if (pendingReport.current === controller) {
        pendingReport.current = null;
        setBusy(false);
      }
    }
  }

  function exportUrl(format: "csv" | "print") {
    if (!selected) return "#";
    const query = queryString(selected,campusId,from,to,selections);
    query.set("format", format);
    if(selected.key==="fees.receivables"&&printLayoutId)query.set("printLayoutId",printLayoutId);
    return `/api/reports?${query}`;
  }

  return (
    <section className="space-y-5" aria-label="Reports Center">
      <header className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-violet-400/20 bg-[#12142a] p-5 shadow-xl shadow-black/10">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-violet-300">Decision-ready school data</p>
          <h1 className="mt-1 text-2xl font-bold text-white">Reports Center</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">Run permission-aware operational reports, preview live records, and export approved results without leaving HAZA-SMS.</p>
        </div>
        <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-3">
          <div className="rounded-xl bg-violet-500/15 px-4 py-2"><strong className="block text-lg text-white">{catalog?.reports.length ?? "—"}</strong><span className="text-xs text-violet-200">Reports</span></div>
          <div className="rounded-xl bg-teal-500/15 px-4 py-2"><strong className="block text-lg text-white">{Math.max(0, categories.length - 1) || "—"}</strong><span className="text-xs text-teal-200">Categories</span></div>
          <div className="col-span-2 rounded-xl bg-sky-500/15 px-4 py-2 sm:col-span-1"><strong className="block text-lg text-white">CSV · PDF</strong><span className="text-xs text-sky-200">Exports</span></div>
        </div>
      </header>

      {message && !selected ? <p className="rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-sm text-rose-100">{message}</p> : null}

      <div className="grid gap-4 lg:grid-cols-[230px_minmax(0,1fr)]">
        <aside className="h-fit rounded-2xl border border-slate-700/70 bg-[#111329] p-3">
          <label className="mb-3 block">
            <span className="sr-only">Search reports</span>
            <input className="w-full rounded-xl border border-slate-700 bg-[#0b0d20] px-3 py-2.5 text-sm text-white outline-none placeholder:text-slate-500 focus:border-violet-400" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search reports…" />
          </label>
          <nav className="space-y-1" aria-label="Report categories">
            {categories.map((item) => (
              <button key={item} type="button" onClick={() => setCategory(item)} aria-pressed={category === item} className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-semibold transition ${category === item ? "bg-violet-600 text-white" : "text-slate-300 hover:bg-slate-800 hover:text-white"}`}>
                <span>{item}</span><span className="text-xs opacity-70">{item === "All reports" ? catalog?.reports.length ?? 0 : catalog?.reports.filter((report) => report.category === item).length ?? 0}</span>
              </button>
            ))}
          </nav>
        </aside>

        <div>
          {!catalog && !message ? <div className="rounded-2xl border border-slate-700 bg-[#111329] p-12 text-center text-slate-400">Loading your report catalog…</div> : null}
          {catalog && !visible.length ? <div className="rounded-2xl border border-dashed border-slate-700 p-12 text-center text-slate-400">No reports match this search.</div> : null}
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {visible.map((report) => (
              <button key={report.key} type="button" onClick={() => openReport(report)} className="group min-h-44 rounded-2xl border border-slate-700/70 bg-[#111329] p-4 text-left shadow-lg shadow-black/10 transition hover:-translate-y-0.5 hover:border-violet-400/60 hover:bg-[#151832] focus:outline-none focus:ring-2 focus:ring-violet-400">
                <span className="inline-grid size-10 place-items-center rounded-xl bg-violet-500/15 text-xl ring-1 ring-violet-400/25">{report.icon}</span>
                <p className="mt-3 text-xs font-bold uppercase tracking-wider text-violet-300">{report.category}</p>
                <h2 className="mt-1 font-bold text-white">{report.title}</h2>
                <p className="mt-2 text-sm leading-5 text-slate-400">{report.description}</p>
                <span className="mt-3 inline-block text-sm font-semibold text-teal-300 group-hover:text-teal-200">Open report →</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {selected ? (
        <dialog ref={dialog} onCancel={(event) => { event.preventDefault(); openReport(null); }} className="fixed inset-0 z-[90] m-0 grid h-full w-full max-h-none max-w-none place-items-center border-0 bg-[#050617]/85 p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="report-title" onMouseDown={(event) => event.target === event.currentTarget && openReport(null)}>
          <div className="flex max-h-[92vh] w-full md:w-[70vw] max-w-6xl flex-col overflow-hidden rounded-2xl border border-violet-400/30 bg-[#0f1125] shadow-2xl shadow-black/60">
            <header className="flex items-start justify-between gap-4 bg-[#27204f] px-5 py-4">
              <div className="flex gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-white/10 text-2xl">{selected.icon}</span><div><p className="text-xs font-bold uppercase tracking-wider text-violet-200">{selected.category}</p><h2 id="report-title" className="text-xl font-bold text-white">{selected.title}</h2><p className="mt-1 text-sm text-violet-100/70">{selected.description}</p></div></div>
              <button type="button" onClick={() => openReport(null)} className="grid size-9 shrink-0 place-items-center rounded-lg bg-rose-600 text-lg font-bold text-white hover:bg-rose-500" aria-label="Close report">×</button>
            </header>

            <div className="overflow-y-auto p-4 sm:p-5">
              {["fees.statement","staff.profile"].includes(selected.key) ? <StudentStatementFinder key={selected.key} employee={selected.key==="staff.profile"} canPrint={!!catalog?.canExport} campuses={catalog?.campuses ?? []}
                allCampuses={!!catalog?.allCampuses} campusId={campusId} onCampus={setCampusId}/> : <>
              <div className="report-criteria">
                <label className="report-control">Campus<select value={campusId} onChange={e=>{clearPreview();setCampusId(e.target.value);setSelections({});}}>{catalog?.allCampuses&&<option value="">All permitted campuses</option>}{catalog?.campuses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
                <ReportCriteriaFields key={selected.key} reportKey={selected.key} snapshot={!!selected.snapshot} today={today}
                  query={queryString(selected,campusId,from,to,selections).toString()} values={selections} change={changeSelection}
                  from={from} to={to} onFrom={v=>{clearPreview();setFrom(v);}} onTo={v=>{clearPreview();setTo(v);}}/>
                <div className="report-run">
                <button type="button" disabled={busy} onClick={() => runReport()} className="rounded-lg bg-violet-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-violet-500 disabled:opacity-60">{busy ? "Running…" : "Run report"}</button></div>
              </div>

              {selected.key==="fees.receivables" && catalog?.canExport && <ReportPrintDesigner campusId={campusId} query={queryString(selected,campusId,from,to,selections).toString()} onSelect={setPrintLayoutId}/>}
              {selected.key==="financial.budget" && catalog?.canManageBudget && <ReportBudgetEditor campusId={campusId} month={selections.month||today.slice(0,7)} onSaved={clearPreview}/>}
              {message ? <p role="alert" className="mt-3 rounded-lg border border-rose-400/30 bg-rose-500/10 p-3 text-sm text-rose-100">{message}</p> : null}
              {!result && !busy ? <div className="mt-4 rounded-xl border border-dashed border-slate-700 p-10 text-center"><p className="text-3xl">📑</p><h3 className="mt-2 font-bold text-white">Choose filters and run the report</h3><p className="mt-1 text-sm text-slate-400">Only records allowed by your role and campus scope will be included.</p></div> : null}
              {result ? (
                <div className="mt-4 overflow-hidden rounded-xl border border-slate-700">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-700 bg-[#15182e] px-4 py-3"><p className="text-sm text-slate-300">{result.rows.length ? <>Records <strong>{offset+1}–{offset+result.rows.length}</strong>{result.hasMore ? " · More available" : ""}</> : "0 records"}</p>{catalog?.canExport ? <div className="flex gap-2"><a href={exportUrl("csv")} className="rounded-lg bg-teal-700 px-3 py-2 text-xs font-bold text-white hover:bg-teal-600">Download CSV</a><a href={exportUrl("print")} target="_blank" rel="noreferrer" className="rounded-lg bg-sky-700 px-3 py-2 text-xs font-bold text-white hover:bg-sky-600">Print / Save PDF</a></div> : null}</div>
                  {(offset>0 || result.hasMore) && <nav className="report-pages" aria-label="Report pages">
                    <button disabled={offset===0} onClick={()=>void runReport(Math.max(0,offset-100))}>Previous</button>
                    <span>Page {offset/100+1}</span><button disabled={!result.hasMore} onClick={()=>void runReport(offset+100)}>Next</button>
                  </nav>}
                  <div className="max-h-[48vh] overflow-auto">
                    <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                      <thead className="sticky top-0 z-10 bg-[#27204f] text-xs uppercase tracking-wide text-violet-100"><tr>{result.columns.map((column) => <th key={column.key} className="px-3 py-3 font-bold">{column.label}</th>)}</tr></thead>
                      <tbody className="divide-y divide-slate-800">{result.rows.map((row, index) => <tr key={index} className="text-slate-300 odd:bg-[#0f1125] even:bg-[#12152b] hover:bg-violet-500/10">{result.columns.map((column) => <td key={column.key} className="whitespace-nowrap px-3 py-2.5">{display(row[column.key], column.type,catalog?.currency)}</td>)}</tr>)}</tbody>
                    </table>
                    {!result.rows.length ? <p className="p-10 text-center text-slate-400">No records were found for the selected filters.</p> : null}
                  </div>
                </div>
              ) : null}</>}
            </div>
          </div>
        </dialog>
      ) : null}
    </section>
  );
}
