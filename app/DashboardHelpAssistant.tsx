"use client";
import "./styles/dashboard-help-dock.css";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";

type Message = { id: string; role: "assistant" | "user"; text: string };

const moduleQuestions: Record<string, string[]> = {
  Home: ["What should I do first today?", "Where can I find reports?", "How do I change campus?"],
  Admissions: ["How do I admit a new student?", "How do I convert an application to enrollment?", "Where can I print an admission form?"],
  Students: ["How do I update a student profile?", "How do I transfer a student?", "Where can I print student ID cards?"],
  Staff: ["How do I update a staff profile?", "How do I upload staff documents?", "How do I transfer staff to another campus?"],
  Teachers: ["How do I assign a class teacher?", "How do I assign subjects?", "How can I edit teacher workload?"],
  "Student Attendance": ["How do I mark attendance?", "How do I correct attendance?", "Where is the attendance report?"],
  "Staff Attendance": ["How do I mark staff attendance?", "How do I request a correction?", "How do I review leave?"],
  Biometrics: ["How do I enroll a face sample?", "How do I test the camera?", "Why was a biometric match rejected?"],
  Payroll: ["How do I create payslips?", "Where can I record an advance?", "How do I pay a staff balance?"],
  Academics: ["How do grades, batches and sections work?", "How do I add a subject?", "How do I map curriculum?"],
  Examinations: ["How do I enter marks?", "How do I submit results for approval?", "Where can I print result cards?"],
  Fees: ["How do I collect a fee?", "How do I print a receipt?", "Where can I view a student statement?"],
  Accounts: ["How do I record income?", "How do I reconcile accounts?", "Where can I review the register?"],
  Expenses: ["How do I record an expense?", "How do I add a category?", "How can I edit an entry?"],
  Reports: ["Which reports are available?", "How do I export a report?", "How do campus filters work?"],
  "Landing Page": ["How do I update staff profiles?", "How do I publish an event?", "How do I add a public download?"],
};

const defaultQuestions = ["How do I use this module?", "What can I do on this page?", "Where should I go next?"];

const preferredShortcuts = [
  "Home", "Admissions", "Students", "Staff", "Teachers", "Student Attendance",
  "Staff Attendance", "Biometrics", "Payroll", "Academics", "Examinations", "Fees",
  "Accounts", "Expenses", "Reports", "Landing Page",
];

export default function DashboardHelpAssistant({
  activeView,
  campusName,
  availableViews,
  onNavigate,
}: {
  activeView: string;
  campusName: string;
  availableViews: string[];
  onNavigate: (view: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const endRef = useRef<HTMLDivElement>(null);
  const questions = useMemo(() => moduleQuestions[activeView] ?? defaultQuestions, [activeView]);
  const shortcuts = useMemo(
    () => [activeView, ...preferredShortcuts].filter((view, index, items) => availableViews.includes(view) && items.indexOf(view) === index).slice(0, 9),
    [activeView, availableViews],
  );
  const remainingShortcuts = useMemo(() => availableViews.filter((view) => !shortcuts.includes(view)), [availableViews, shortcuts]);

  useEffect(() => {
    setMessages([]);
    setInput("");
  }, [activeView]);

  useEffect(() => {
    if (open) endRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages, open, sending]);

  async function send(question = input) {
    const text = question.trim().slice(0, 600);
    if (!text || sending) return;
    const userMessage: Message = { id: crypto.randomUUID(), role: "user", text };
    const history = [...messages, userMessage];
    setMessages(history);
    setInput("");
    setSending(true);
    try {
      const response = await fetch("/api/dashboard-assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          message: text,
          currentModule: activeView,
          campusName,
          availableViews,
          history: history.slice(-8).map(({ role, text: content }) => ({ role, content })),
        }),
      });
      const result = (await response.json()) as { answer?: string; error?: string };
      if (!response.ok || !result.answer) throw new Error(result.error || "Help is temporarily unavailable.");
      setMessages((current) => [...current, { id: crypto.randomUUID(), role: "assistant", text: result.answer! }]);
    } catch (error) {
      setMessages((current) => [...current, { id: crypto.randomUUID(), role: "assistant", text: error instanceof Error ? error.message : "Help is temporarily unavailable." }]);
    } finally {
      setSending(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void send();
  }

  return (
    <aside className={`dashboard-help-dock ${open?"is-open":""} fixed right-3 z-[75] flex flex-col items-end`} aria-label="HAZA dashboard help assistant">
      {open ? (
        <section className="flex h-[min(650px,calc(100dvh-32px))] w-[min(410px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-violet-400/35 bg-[#070a19] shadow-[0_28px_90px_rgba(0,0,0,.68)]" role="dialog" aria-label="HAZA contextual help">
          <header className="flex items-center gap-3 border-b border-white/10 bg-[#11152d] px-4 py-3">
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-violet-600"><img src="/tms-original-logo-transparent.png" alt="دی منٹور سکول original logo" className="h-9 w-8 object-contain" /></span>
            <span className="min-w-0 flex-1"><strong className="block text-sm font-black text-white">HAZA Help Assistant</strong><small className="text-xs font-semibold text-violet-200">{activeView} · {campusName}</small></span>
            <button type="button" onClick={() => setOpen(false)} className="grid h-10 w-10 place-items-center rounded-xl border border-white/10 text-2xl text-slate-300 hover:bg-white/5" aria-label="Close help assistant">×</button>
          </header>
          <div className="flex-1 overflow-y-auto p-4" aria-live="polite" aria-busy={sending}>
            <div className="grid gap-3">
              {!messages.length && <div className="rounded-2xl border border-violet-400/20 bg-[#11162b] p-4 text-sm leading-6 text-slate-100">Assalam-o-Alaikum! I can guide you through <b>{activeView}</b>, explain HAZA‑SMS workflows, and take you to modules you are permitted to use. I will never change school records without your action.</div>}
              {messages.map((message) => <div key={message.id} className={`max-w-[90%] whitespace-pre-wrap rounded-2xl border px-4 py-3 text-sm leading-6 ${message.role === "assistant" ? "justify-self-start border-slate-700 bg-[#11162b] text-slate-100" : "justify-self-end border-violet-400/35 bg-violet-500/15 text-violet-50"}`}>{message.text}</div>)}
              {!messages.length && <div className="grid gap-2"><small className="font-bold uppercase tracking-[.14em] text-slate-500">Suggested for {activeView}</small>{questions.map((question) => <button type="button" key={question} onClick={() => void send(question)} className="rounded-xl border border-violet-400/25 bg-violet-500/10 px-3 py-2 text-left text-xs font-bold text-violet-100 hover:bg-violet-500/20">{question}</button>)}</div>}
              {sending && <div className="w-fit rounded-xl border border-slate-700 bg-[#11162b] px-4 py-3 text-sm text-violet-200">Thinking…</div>}
              <div ref={endRef} />
            </div>
          </div>
          <div className="border-t border-white/10 bg-[#0b1024] px-3 py-2"><small className="mb-2 block font-bold uppercase tracking-[.14em] text-slate-500">Quick navigation</small><div className="flex flex-wrap gap-2">{shortcuts.map((view) => <button type="button" key={view} onClick={() => onNavigate(view)} className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${view === activeView ? "border-violet-400 bg-violet-600 text-white" : "border-white/10 bg-[#171d38] text-slate-200 hover:border-violet-400/50"}`}>{view}</button>)}</div>{remainingShortcuts.length > 0 && <label className="mt-2 block"><span className="sr-only">More dashboard modules</span><select value="" onChange={(event) => { if (event.target.value) onNavigate(event.target.value); }} className="w-full rounded-lg border border-white/10 bg-[#171d38] px-3 py-2 text-xs font-bold text-slate-200"><option value="">More modules…</option>{remainingShortcuts.map((view) => <option key={view} value={view}>{view}</option>)}</select></label>}</div>
          <footer className="border-t border-white/10 bg-[#0b1024] p-3">
            <form onSubmit={submit} className="flex items-end gap-2"><label className="sr-only" htmlFor="dashboard-help-question">Ask for help</label><textarea id="dashboard-help-question" rows={1} value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(); } }} placeholder={`Ask about ${activeView}…`} maxLength={600} className="min-h-12 flex-1 resize-none rounded-xl border border-slate-700 bg-[#050816] px-3 py-3 text-sm text-white outline-none placeholder:text-slate-500 focus:border-violet-400" /><button type="submit" disabled={!input.trim() || sending} className="grid h-12 w-12 place-items-center rounded-xl bg-violet-600 text-xl font-black text-white hover:bg-violet-500 disabled:opacity-40" aria-label="Send help question">➤</button></form>
            <p className="mt-2 text-center text-[11px] text-slate-500">Help mode only · No records are changed · English / اردو</p>
          </footer>
        </section>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="dashboard-help-launcher" aria-label="Open HAZA Help Assistant" title={`Ask HAZA · Help with ${activeView}`}><img src="/tms-original-logo-transparent.png" alt=""/><span className="sr-only">Ask HAZA</span></button>
      )}
    </aside>
  );
}
