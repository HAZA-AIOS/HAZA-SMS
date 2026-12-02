"use client";

import { FormEvent, useEffect, useState } from "react";

type Options = {
  campuses: { id: string; name: string }[];
  classes: { id: string; name: string; campus_id: string | null }[];
};

const fieldClass = "grid gap-2 text-sm text-slate-200";
const controlClass = "min-h-11 w-full min-w-0 rounded-lg border border-violet-300/25 bg-[#05091b] px-3 py-2.5 text-base text-white outline-none transition placeholder:text-slate-500 focus-visible:border-violet-400 focus-visible:ring-2 focus-visible:ring-violet-400/40 disabled:cursor-not-allowed disabled:opacity-60";
const primaryButtonClass = "min-h-11 rounded-xl bg-gradient-to-r from-violet-700 to-fuchsia-600 px-5 py-2.5 text-sm font-bold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50";

export default function PublicAdmissionForm() {
  const [options, setOptions] = useState<Options | null>(null);
  const [campus, setCampus] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reference, setReference] = useState("");
  const [preview, setPreview] = useState("");
  const [id, setId] = useState("");

  async function load() {
    try {
      setError("");
      const response = await fetch("/api/public-admissions", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw Error(data.error);
      setOptions(data);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Admission form unavailable.");
    }
  }

  useEffect(() => {
    setId(crypto.randomUUID());
    void load();
  }, []);

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError("");
    try {
      const data = new FormData(form);
      data.set("submissionId", id);
      const response = await fetch("/api/public-admissions", { method: "POST", body: data });
      const body = await response.json();
      if (!response.ok) throw Error(body.error || "Unable to submit.");
      setReference(body.reference);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to submit. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (reference) {
    return (
      <div className="mx-auto mt-8 grid max-w-3xl gap-4 rounded-2xl border border-emerald-400/40 bg-emerald-950/75 p-6 text-left text-emerald-100 sm:p-8" role="status">
        <h3 className="text-2xl font-extrabold">Application received</h3>
        <p>Your child’s application is waiting for admission review and approval. The school will contact you using the details provided.</p>
        <p>Keep your reference: <strong className="break-all">{reference}</strong></p>
        <button className={`${primaryButtonClass} justify-self-start`} type="button" onClick={() => { setReference(""); setId(crypto.randomUUID()); setPreview(""); }}>
          Apply for another child
        </button>
      </div>
    );
  }

  const classes = options?.classes.filter(item => !item.campus_id || item.campus_id === campus) || [];

  return (
    <form onSubmit={submit} className="mx-auto mt-10 grid max-w-3xl gap-4 rounded-2xl border border-violet-300/20 bg-[#0a102b] p-5 text-left text-slate-100 shadow-[0_24px_70px_rgba(0,0,0,.25)] sm:p-6">
      <h3 className="text-xl font-bold">Online admission application</h3>
      <p className="text-sm text-slate-400">Submit one application per child. Admission is confirmed only after the school approves it.</p>
      {error && <p role="alert" className="border-l-4 border-rose-400 bg-rose-500/10 px-3 py-2.5 text-sm text-rose-200">{error}</p>}
      {!options ? (
        <button className={`${primaryButtonClass} justify-self-start`} type="button" onClick={load}>Load admission form</button>
      ) : (
        <fieldset className="grid min-w-0 gap-4" disabled={busy}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className={fieldClass}>Campus
              <select className={controlClass} name="campusId" required value={campus} onChange={event => setCampus(event.target.value)}>
                <option value="">Choose campus</option>
                {options.campuses.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            {classes.length ? (
              <label className={fieldClass}>Applying for class
                <select className={controlClass} name="classId" required key={campus}>
                  <option value="">Choose class</option>
                  {classes.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
            ) : (
              <label className={fieldClass}>Applying for class
                <input className={controlClass} name="requestedClass" placeholder="e.g. Reception 1 or Grade 3" maxLength={80} required />
              </label>
            )}
            <label className={fieldClass}>Child’s first name<input className={controlClass} name="firstName" maxLength={80} required autoComplete="given-name" /></label>
            <label className={fieldClass}>Child’s last name<input className={controlClass} name="lastName" maxLength={80} autoComplete="family-name" /></label>
            <label className={fieldClass}>Date of birth<input className={controlClass} name="dateOfBirth" type="date" min="1990-01-01" max={new Date().toISOString().slice(0, 10)} required /></label>
            <label className={fieldClass}>Gender
              <select className={controlClass} name="gender" required><option value="">Choose</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option></select>
            </label>
            <label className={fieldClass}>Parent / guardian name<input className={controlClass} name="guardianName" maxLength={120} required /></label>
            <label className={fieldClass}>Relationship
              <select className={controlClass} name="relationship" required><option value="">Choose</option><option>Father</option><option>Mother</option><option>Guardian</option></select>
            </label>
            <label className={fieldClass}>Phone / WhatsApp<input className={controlClass} name="phone" type="tel" maxLength={30} required autoComplete="tel" /></label>
            <label className={fieldClass}>Email (optional)<input className={controlClass} name="email" type="email" maxLength={160} autoComplete="email" /></label>
            <label className={`${fieldClass} sm:col-span-2`}>Home address<textarea className={controlClass} name="address" maxLength={400} required rows={2} autoComplete="street-address" /></label>
            <label className={fieldClass}>Previous school (optional)<input className={controlClass} name="previousSchool" maxLength={160} /></label>
            <label className={fieldClass}>Student photo (optional)
              <input className={`${controlClass} file:mr-3 file:rounded-lg file:border-0 file:bg-violet-600 file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-white`} name="photo" type="file" accept="image/jpeg,image/png" onChange={event => {
                const file = event.target.files?.[0];
                if (file && file.size > 5 * 1024 * 1024) {
                  setError("Photo must be 5 MB or smaller.");
                  event.target.value = "";
                  setPreview("");
                  return;
                }
                setError("");
                setPreview(file ? URL.createObjectURL(file) : "");
              }} />
              <small className="text-xs text-slate-400">JPEG or PNG, up to 5 MB. Visible only to authorised school staff.</small>
            </label>
            {preview && <img src={preview} alt="Selected student photo preview" className="h-28 w-28 rounded-lg object-cover" />}
            <label className={`${fieldClass} sm:col-span-2`}>Additional information (optional)<textarea className={controlClass} name="notes" rows={2} maxLength={600} /></label>
          </div>
          <input name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />
          <label className="flex items-start gap-2.5 text-sm leading-6 text-slate-200">
            <input className="mt-1 h-[18px] w-[18px] shrink-0 accent-violet-600" name="consent" type="checkbox" required />
            I am the parent or guardian, confirm these details are accurate, and agree that the school may use this information and photo to process this application and contact me.
          </label>
          <button className={primaryButtonClass} type="submit" disabled={!id || !options.campuses.length}>{busy ? "Submitting…" : "Submit admission application"}</button>
        </fieldset>
      )}
    </form>
  );
}
