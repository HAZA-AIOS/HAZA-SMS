"use client";

import { FormEvent, useEffect, useState } from "react";

type Item = { id: string; name: string; message: string; created_at: number };

const fieldClass = "grid gap-2 text-sm text-slate-200";
const controlClass = "min-h-11 w-full rounded-lg border border-violet-300/25 bg-[#05091b] px-3 py-2.5 text-base text-white outline-none transition focus-visible:border-violet-400 focus-visible:ring-2 focus-visible:ring-violet-400/40";
const buttonClass = "min-h-11 rounded-xl bg-gradient-to-r from-violet-700 to-fuchsia-600 px-5 py-2.5 text-sm font-bold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50";

export default function ParentFeedback() {
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [id, setId] = useState("");

  async function load() {
    try {
      const response = await fetch("/api/parent-feedback", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw Error(data.error);
      setItems(data.feedback);
      setError("");
    } catch {
      setError("Unable to load parent feedback. Please try again.");
    }
  }

  useEffect(() => {
    setId(crypto.randomUUID());
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 15_000);
    return () => clearInterval(timer);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/parent-feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, name: data.get("name"), message: data.get("message"), consent: data.get("consent") === "on", website: data.get("website") }),
      });
      const body = await response.json();
      if (!response.ok) throw Error(body.error);
      form.reset();
      setId(crypto.randomUUID());
      setMessage("Thank you. Your feedback is now published.");
      await load();
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "Unable to publish. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto mt-10 max-w-5xl text-left">
      <div className="grid gap-5 md:grid-cols-2">
        <form className="grid gap-4 rounded-2xl border border-violet-300/20 bg-[#0a102b] p-5 text-slate-100 sm:p-6" onSubmit={submit}>
          <h3 className="text-xl font-bold">Share your experience</h3>
          <p className="text-sm text-slate-400">Your name and message will appear publicly. Please leave children’s personal details out of your message.</p>
          <fieldset className="grid min-w-0 gap-4" disabled={busy}>
            <label className={fieldClass}>Your display name<input className={controlClass} name="name" required minLength={2} maxLength={80} /></label>
            <label className={fieldClass}>Your thoughts<textarea className={controlClass} name="message" required minLength={10} maxLength={1000} rows={5} /></label>
            <input name="website" className="hidden" tabIndex={-1} autoComplete="off" aria-hidden="true" />
            <label className="flex items-start gap-2.5 text-sm leading-6 text-slate-200">
              <input className="mt-1 h-[18px] w-[18px] shrink-0 accent-violet-600" type="checkbox" name="consent" required />
              I agree to publish my name and message on this website.
            </label>
            <button className={buttonClass} disabled={!id}>{busy ? "Publishing…" : "Publish feedback"}</button>
          </fieldset>
          {message && <p className="rounded-lg border border-violet-300/20 bg-violet-500/10 px-3 py-2.5 text-sm text-violet-100" role="status">{message}</p>}
        </form>

        <div className="grid max-h-[600px] content-start gap-4 overflow-y-auto" aria-label="Recent parent feedback">
          {error && <p className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2.5 text-sm text-rose-200" role="alert">{error}</p>}
          {items.length ? items.map(item => (
            <blockquote key={item.id} className="rounded-2xl border border-violet-300/15 bg-[#0a102b] p-6">
              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-200">{item.message}</p>
              <footer className="mt-4 text-sm"><strong className="text-violet-300">{item.name}</strong><small className="ml-3 text-slate-500">{new Date(item.created_at).toLocaleDateString()}</small></footer>
            </blockquote>
          )) : !error && <p className="rounded-2xl border border-violet-300/15 p-6 text-slate-400">Be the first to share your experience with The Mentor School.</p>}
          <button type="button" className="min-h-11 justify-self-start rounded-lg border border-violet-400/40 px-4 text-sm font-semibold text-violet-300 transition hover:bg-violet-500/10" onClick={load}>Refresh feedback</button>
        </div>
      </div>
    </div>
  );
}
