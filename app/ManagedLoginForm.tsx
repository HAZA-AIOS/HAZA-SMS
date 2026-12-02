"use client";
import { FormEvent, useState } from "react";

export default function ManagedLoginForm() {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const payload = Object.fromEntries(new FormData(event.currentTarget).entries());
    const response = await fetch("/api/auth/school-login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    const result = await response.json().catch(() => ({ error: "Sign-in failed." }));
    if (!response.ok) { setError(result.error || "Sign-in failed."); setBusy(false); return; }
    window.location.assign(result.redirectTo || "/?portal=dashboard");
  }
  return <form className="space-y-4" method="post" action="/api/auth/school-login" onSubmit={submit}>
    <label className="block text-sm font-bold text-white/85">School or campus code<input name="schoolCode" required autoComplete="organization" placeholder="e.g. TMS-MAIN or TMS-HADI" className="mt-2 min-h-12 w-full rounded-2xl border border-white/15 bg-white/10 px-4 text-white outline-none placeholder:text-white/35 focus:border-fuchsia-300" /></label>
    <label className="block text-sm font-bold text-white/85">Username<input name="username" required autoComplete="username" className="mt-2 min-h-12 w-full rounded-2xl border border-white/15 bg-white/10 px-4 text-white outline-none focus:border-fuchsia-300" /></label>
    <label className="block text-sm font-bold text-white/85">Password<input name="password" required type="password" autoComplete="current-password" className="mt-2 min-h-12 w-full rounded-2xl border border-white/15 bg-white/10 px-4 text-white outline-none focus:border-fuchsia-300" /></label>
    {error ? <p role="alert" className="rounded-xl border border-rose-300/25 bg-rose-500/15 p-3 text-sm text-rose-100">{error}</p> : null}
    <button disabled={busy} className="min-h-14 w-full rounded-2xl bg-gradient-to-r from-violet-500 via-fuchsia-500 to-purple-700 px-5 text-base font-black text-white shadow-lg shadow-fuchsia-950/40 transition hover:-translate-y-0.5 hover:brightness-110 disabled:opacity-60">{busy ? "Signing in…" : "Open my dashboard"}</button>
  </form>;
}
