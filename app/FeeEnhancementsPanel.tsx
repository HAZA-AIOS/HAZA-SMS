"use client";
import SearchFirstList from "./SearchFirstList";
import {useAppDialogs} from "./AppDialogs";

import { FormEvent, useEffect, useMemo, useState } from "react";

type Row = Record<string, unknown> & { id: string };
type Data = {
  campusId: string;
  concessions: Row[];
  plans: Row[];
  credits: Row[];
  creditBalances: Row[];
  students: Row[];
  invoices: Row[];
  categories: Row[];
  academicYears: Row[];
  financialAccounts: Row[];
  canManage: boolean;
  canInvoice: boolean;
  canCollect: boolean;
  canImportOpeningCredit?: boolean;
  canApprove: boolean;
  canViewFinancial: boolean;
};

const empty: Data = { campusId: "", concessions: [], plans: [], credits: [], creditBalances: [], students: [], invoices: [], categories: [], academicYears: [], financialAccounts: [], canManage: false, canInvoice: false, canCollect: false, canApprove: false, canViewFinancial: false };
const money = (value: unknown) => value === null ? "Protected" : `PKR ${Number(value || 0).toLocaleString()}`;
const today = () => new Date().toISOString().slice(0, 10);

export default function FeeEnhancementsPanel({ onMessage, initialView = "concessions" }: { onMessage: (message: string) => void; initialView?: "concessions" | "installments" | "credits" }) {
  const dialogs=useAppDialogs();
  const [data, setData] = useState<Data>(empty);
  const [view, setView] = useState<"concessions" | "installments" | "credits">(initialView);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/fees/enhancements", { cache: "no-store" });
      const result = await response.json() as Data & { error?: string };
      if (!response.ok) throw new Error(result.error || "Unable to load fee enhancements.");
      setData(result);
    } catch (error) {
      onMessage(error instanceof Error ? error.message : "Unable to load fee enhancements.");
    } finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);

  const send = async (event: FormEvent<HTMLFormElement>, action: string) => {
    event.preventDefault();
    setBusy(true);
    const form = event.currentTarget;
    try {
      const response = await fetch("/api/fees/enhancements", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, campusId: data.campusId, ...Object.fromEntries(new FormData(form)) }) });
      const result = await response.json() as { error?: string; message?: string };
      if (!response.ok) throw new Error(result.error || "Unable to save this fee record.");
      form.reset();
      onMessage(result.message || "Fee record saved.");
      await load();
    } catch (error) { onMessage(error instanceof Error ? error.message : "Unable to save this fee record."); }
    finally { setBusy(false); }
  };
  const act = async (action: string, id: string, promptLabel?: string) => {
    const decisionNotes = promptLabel ? await dialogs.prompt(promptLabel) : "";
    if(decisionNotes===null)return;
    if (promptLabel && decisionNotes === "" && action === "reject_concession") return;
    setBusy(true);
    try {
      const response = await fetch("/api/fees/enhancements", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, id, campusId: data.campusId, decisionNotes, transactionDate: today(), notes: decisionNotes }) });
      const result = await response.json() as { error?: string; message?: string };
      if (!response.ok) throw new Error(result.error || "Unable to complete this action.");
      onMessage(result.message || "Action completed.");
      await load();
    } catch (error) { onMessage(error instanceof Error ? error.message : "Unable to complete this action."); }
    finally { setBusy(false); }
  };
  const balances = useMemo(() => new Map(data.creditBalances.map(row => [String(row.student_id), Number(row.balance || 0)])), [data.creditBalances]);
  if (loading) return <div className="timetable-loading">Loading concessions, installments and credits…</div>;

  return <div className="fee-enhancements">
    <header><div><h2>{initialView === "credits" ? "Student advance fees" : "Fee support"}</h2><p>{initialView === "credits" ? "View each student’s available advance balance, receive a new advance fee, or apply credit to an outstanding voucher." : "Manage scholarships, concessions, installment schedules and student advance credits."}</p></div></header>
    <div className="fee-enhancement-tabs" role="tablist">
      <button type="button" role="tab" aria-selected={view === "concessions"} className={view === "concessions" ? "active" : ""} onClick={() => setView("concessions")}>Scholarships & concessions</button>
      <button type="button" role="tab" aria-selected={view === "installments"} className={view === "installments" ? "active" : ""} onClick={() => setView("installments")}>Installment plans</button>
      <button type="button" role="tab" aria-selected={view === "credits"} className={view === "credits" ? "active" : ""} onClick={() => setView("credits")}>Advance credits</button>
    </div>

    {view === "concessions" && <div className="fee-enhancement-layout">
      {data.canManage && <form className="fee-enhancement-form" onSubmit={event => send(event, "create_concession")}>
        <h3>Request concession</h3>
        <label>Student<select name="studentId" required><option value="">Select student</option>{data.students.map(row => <option key={row.id} value={row.id}>{String(row.student_name)} · {String(row.admission_number)} · {String(row.placement)}</option>)}</select></label>
        <label>Academic year<select name="academicYearId" required><option value="">Select year</option>{data.academicYears.map(row => <option key={row.id} value={row.id}>{String(row.name)}</option>)}</select></label>
        <label>Title<input name="name" placeholder="Scholarship, sibling concession…" required /></label>
        <label>Fee category<select name="categoryId"><option value="">All fee categories</option>{data.categories.map(row => <option key={row.id} value={row.id}>{String(row.name)}</option>)}</select></label>
        <label>Type<select name="concessionType"><option value="fixed">Fixed PKR amount</option><option value="percentage">Percentage</option></select></label>
        <label>Value<input name="value" type="number" min="1" required /></label>
        <label>Starts on<input name="startsOn" type="date" defaultValue={today()} required /></label>
        <label>Ends on<input name="endsOn" type="date" /></label>
        <label className="wide">Reason<textarea name="reason" rows={3} required /></label>
        <button disabled={busy}>Save for approval</button>
      </form>}
      <SearchFirstList label="records"><section className="fee-enhancement-register"><h3>Concession register</h3>{data.concessions.map(row => <article key={row.id}>
        <div><b>{String(row.name)}</b><small>{String(row.student_name)} · {String(row.admission_number)} · {String(row.academic_year_name)}</small><small>{row.category_name ? String(row.category_name) : "All fee categories"} · {String(row.starts_on)}{row.ends_on ? ` to ${String(row.ends_on)}` : " onward"}</small></div>
        <strong>{String(row.concession_type) === "percentage" ? `${Number(row.value || 0)}%` : money(row.value)}</strong><em className={`fee-record-status ${String(row.status)}`}>{String(row.status)}</em>
        <div className="fee-crud-actions">{data.canApprove && row.status === "pending" && <><button title="Approve" aria-label="Approve" disabled={busy} onClick={() => void act("approve_concession", row.id)}>✓</button><button className="danger" title="Reject" aria-label="Reject" disabled={busy} onClick={() => void act("reject_concession", row.id, "Reason for rejection")}>×</button></>}{data.canManage && !["archived", "inactive"].includes(String(row.status)) && <button title="Archive" aria-label="Archive" disabled={busy} onClick={() => void act("archive_concession", row.id)}>🗃️</button>}</div>
      </article>)}{!data.concessions.length && <p className="finance-empty">No concessions have been created.</p>}</section></SearchFirstList>
    </div>}

    {view === "installments" && <div className="fee-enhancement-layout">
      {data.canInvoice && <form className="fee-enhancement-form" onSubmit={event => send(event, "create_installment_plan")}>
        <h3>Create installment plan</h3>
        <label className="wide">Outstanding voucher<select name="invoiceId" required><option value="">Select voucher</option>{data.invoices.map(row => <option key={row.id} value={row.id}>{String(row.invoice_number)} · {String(row.student_name)} · balance {money(row.balance_amount)}</option>)}</select></label>
        <label>Number of installments<input name="installmentCount" type="number" min="2" max="12" defaultValue="2" required /></label>
        <label>First due date<input name="firstDueOn" type="date" defaultValue={today()} required /></label>
        <label className="wide">Notes<textarea name="notes" rows={3} /></label>
        <button disabled={busy}>Create schedule</button>
      </form>}
      <SearchFirstList label="records"><section className="fee-enhancement-register"><h3>Installment schedules</h3>{data.plans.map(row => <article className="installment-card" key={row.id}>
        <div><b>{String(row.plan_number)}</b><small>{String(row.student_name)} · {String(row.admission_number)} · {String(row.invoice_number)}</small><small>{Number(row.installment_count)} installments · Original balance {money(row.original_amount)}</small></div><em className={`fee-record-status ${String(row.status)}`}>{String(row.status)}</em>
        <div className="installment-schedule">{(row.schedule as Row[] || []).map(item => <span key={item.id}><b>#{Number(item.sequence_number)}</b><small>{String(item.due_on)}</small><strong>{money(item.amount)}</strong><i className={`fee-record-status ${String(item.payment_status)}`}>{String(item.payment_status)}</i></span>)}</div>
        {data.canInvoice && row.status === "active" && <button type="button" className="fee-reverse-button" disabled={busy} onClick={() => void act("cancel_installment_plan", row.id)}>Cancel schedule</button>}
      </article>)}{!data.plans.length && <p className="finance-empty">No installment plans have been created.</p>}</section></SearchFirstList>
    </div>}

    {view === "credits" && <div className="fee-enhancement-layout">
      <p className="fee-credit-guidance">Use this section to find a student’s current advance credit or record a new advance payment. During voucher creation, the optional “Apply available advance fee credit” checkbox can apply that student’s credit to the new voucher.</p>
      {data.canCollect && <div className="fee-credit-forms"><form className="fee-enhancement-form" onSubmit={event => send(event, "deposit_credit")}><h3>Receive advance fee</h3>
        <label className="wide">Student<select name="studentId" required><option value="">Select student</option>{data.students.map(row => <option key={row.id} value={row.id}>{String(row.student_name)} · {String(row.admission_number)} · available {money(balances.get(row.id) || 0)}</option>)}</select></label>
        <label>Amount<input name="amount" type="number" min="1" required /></label><label>Date<input name="transactionDate" type="date" defaultValue={today()} required /></label>
        <label>Method<select name="paymentMethod"><option value="cash">Cash</option><option value="bank">Bank</option><option value="card">Card</option><option value="online">Online</option><option value="cheque">Cheque</option></select></label>
        <label>Deposit account<select name="financialAccountId" required><option value="">Select account</option>{data.financialAccounts.map(row => <option key={row.id} value={row.id}>{String(row.name)}</option>)}</select></label>
        <label>Reference<input name="referenceNumber" /></label><label>Notes<input name="notes" /></label><button disabled={busy}>Receive advance</button></form>
        <form className="fee-enhancement-form" onSubmit={event => send(event, "apply_credit")}><h3>Apply credit to voucher</h3>
          <label className="wide">Outstanding voucher<select name="invoiceId" required><option value="">Select voucher</option>{data.invoices.filter(row => (balances.get(String(row.student_id)) || 0) > 0).map(row => <option key={row.id} value={row.id}>{String(row.invoice_number)} · {String(row.student_name)} · invoice {money(row.balance_amount)} · credit {money(balances.get(String(row.student_id)))}</option>)}</select></label>
          <label>Amount<input name="amount" type="number" min="1" required /></label><label>Application date<input name="transactionDate" type="date" defaultValue={today()} required /></label><label className="wide">Notes<input name="notes" /></label><button disabled={busy}>Apply credit</button>
        </form></div>}
      {data.canImportOpeningCredit && <details className="fee-enhancement-register">
        <summary>Carry forward a historical advance credit</summary>
        <form className="fee-enhancement-form" onSubmit={event => send(event,"import_opening_credit")}>
          <h3>Historical advance fee opening credit</h3><p>No new cash receipt. Existing credit must be zero.</p>
          <label className="wide">Opening credit student<select name="studentId" required><option value="">Select student</option>{data.students.map(row => <option key={row.id} value={row.id}>{String(row.student_name)} · {String(row.admission_number)} · available {money(balances.get(row.id) || 0)}</option>)}</select></label>
          <label>Opening credit amount<input name="amount" type="number" min="1" step="1" required /></label>
          <label>Opening credit cutoff date<input name="transactionDate" type="date" defaultValue={today()} required /></label>
          <label>Legacy credit reference<input name="referenceNumber" maxLength={70} required /></label>
          <label>Opening credit notes<input name="notes" maxLength={300} /></label>
          <button disabled={busy}>Record opening credit</button>
        </form>
      </details>}
      <SearchFirstList label="records"><section className="fee-enhancement-register"><h3>Advance credit ledger</h3>{data.credits.map(row => <article key={row.id}><div><b>{String(row.student_name)} · {String(row.admission_number)}</b><small>{String(row.transaction_date)} · {String(row.reference_number || "").startsWith("OPENING-") ? "opening credit" : String(row.transaction_type).replaceAll("_", " ")}{row.invoice_number ? ` · ${String(row.invoice_number)}` : ""}</small><small>{String(row.financial_account_name || row.notes || "Fee credit ledger")}</small></div><strong className={Number(row.amount) < 0 ? "negative" : ""}>{money(row.amount)}</strong><em className={`fee-record-status ${String(row.status)}`}>{String(row.status)}</em>{data.canCollect && row.status === "posted" && ["deposit", "application"].includes(String(row.transaction_type)) && <button type="button" className="fee-reverse-button" disabled={busy} onClick={() => void act("reverse_credit", row.id, "Reason for reversal")}>Reverse</button>}</article>)}{!data.credits.length && <p className="finance-empty">No advance fee credit transactions.</p>}</section></SearchFirstList>
    </div>}
  </div>;
}
