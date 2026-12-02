"use client";
import SearchFirstList from "./SearchFirstList";
import {useAppDialogs} from "./AppDialogs";
import { useEffect, useState } from "react";
type R = Record<string, unknown> & { id: string };
const money = (v: unknown) => `PKR ${Number(v || 0).toLocaleString()}`,
  today = () => new Date().toISOString().slice(0, 10);
export default function FeeCorrectionsPanel({
  onMessage,
}: {
  onMessage: (v: string) => void;
}) {
  const dialogs=useAppDialogs();
  const [d, setD] = useState<{
      campusId: string;
      requests: R[];
      deposits: R[];
      depositBalances: R[];
      students: R[];
      invoices: R[];
      payments: R[];
      accounts: R[];
      canManage: boolean;
      canApprove: boolean;
      canCollect: boolean;
    }>({
      campusId: "",
      requests: [],
      deposits: [],
      depositBalances: [],
      students: [],
      invoices: [],
      payments: [],
      accounts: [],
      canManage: false,
      canApprove: false,
      canCollect: false,
    }),
    [tab, setTab] = useState("corrections"),
    [busy, setBusy] = useState(true);
  const load = async () => {
    setBusy(true);
    try {
      const r = await fetch("/api/fees/corrections", { cache: "no-store" }),
        j = await r.json();
      if (!r.ok) throw Error(j.error);
      setD(j);
    } catch (e) {
      onMessage(e instanceof Error ? e.message : "Unable to load controls.");
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void load();
  }, []);
  const send = async (e: React.FormEvent<HTMLFormElement>, action: string) => {
    e.preventDefault();
    setBusy(true);
    const f = e.currentTarget;
    try {
      const r = await fetch("/api/fees/corrections", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action,
            campusId: d.campusId,
            ...Object.fromEntries(new FormData(f)),
          }),
        }),
        j = await r.json();
      if (!r.ok) throw Error(j.error);
      f.reset();
      onMessage(j.message);
      await load();
    } catch (x) {
      onMessage(x instanceof Error ? x.message : "Unable to save.");
    } finally {
      setBusy(false);
    }
  };
  const decide = async (id: string, decision: string) => {
    const decisionNotes = await dialogs.prompt("Decision notes");
    if(decisionNotes===null)return;
    const r = await fetch("/api/fees/corrections", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "decide",
          campusId: d.campusId,
          id,
          decision,
          decisionNotes,
        }),
      }),
      j = await r.json();
    if (!r.ok) return onMessage(j.error);
    onMessage(j.message);
    await load();
  };
  const balances = new Map(
    d.depositBalances.map((x) => [String(x.student_id), Number(x.balance)]),
  );
  return (
    <div className="fee-enhancements">
      <header>
        <h2>Financial corrections & recovery</h2>
        <p>
          Approval-controlled adjustments and separately held security deposits.
        </p>
      </header>
      <div
        className="fee-enhancement-tabs"
        role="tablist"
        aria-label="Financial controls"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "corrections"}
          className={tab === "corrections" ? "active" : ""}
          onClick={() => setTab("corrections")}
        >
          Corrections & notes
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "security"}
          className={tab === "security" ? "active" : ""}
          onClick={() => setTab("security")}
        >
          Security deposits
        </button>
      </div>
      {tab === "corrections" ? (
        <div className="fee-enhancement-layout">
          {d.canManage && (
            <form
              className="fee-enhancement-form"
              onSubmit={(e) => send(e, "request")}
            >
              <h3>Request correction</h3>
              <label>
                Student
                <select name="studentId" required>
                  <option value="">Select</option>
                  {d.students.map((x) => (
                    <option key={x.id} value={x.id}>
                      {String(x.student_name)} · {String(x.admission_number)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Type
                <select name="correctionType">
                  <option value="fine_waiver">Fine waiver</option>
                  <option value="write_off">Balance write-off</option>
                  <option value="refund">Payment refund</option>
                  <option value="credit_note">Credit note</option>
                  <option value="debit_note">Debit note</option>
                </select>
              </label>
              <label className="wide">
                Voucher
                <select name="invoiceId" required>
                  <option value="">Select voucher</option>
                  {d.invoices.map((x) => (
                    <option key={x.id} value={x.id}>
                      {String(x.invoice_number)} · balance{" "}
                      {money(x.balance_amount)} · fine {money(x.late_fee)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="wide">
                Payment for refund
                <select name="paymentId">
                  <option value="">Not applicable</option>
                  {d.payments.map((x) => (
                    <option key={x.id} value={x.id}>
                      {String(x.receipt_number)} · {money(x.amount)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Amount
                <input name="amount" type="number" min="1" required />
              </label>
              <label>
                Reason
                <input name="reason" required />
              </label>
              <button disabled={busy}>Submit for approval</button>
            </form>
          )}
          <SearchFirstList label="records"><section className="fee-enhancement-register">
            <h3>Correction register</h3>
            {d.requests.map((x) => (
              <article key={x.id}>
                <div>
                  <b>{String(x.correction_type).replaceAll("_", " ")}</b>
                  <small>
                    {String(x.student_name)} · {String(x.invoice_number)} ·{" "}
                    {String(x.reason)}
                  </small>
                </div>
                <strong>{money(x.amount)}</strong>
                <em className={`fee-record-status ${String(x.status)}`}>
                  {String(x.status)}
                </em>
                {d.canApprove && x.status === "pending" && (
                  <div className="fee-crud-actions">
                    <button
                      type="button"
                      onClick={() => void decide(x.id, "approved")}
                    >
                      ✓
                    </button>
                    <button
                      type="button"
                      className="danger"
                      onClick={() => void decide(x.id, "rejected")}
                    >
                      ×
                    </button>
                  </div>
                )}
              </article>
            ))}
          </section></SearchFirstList>
        </div>
      ) : (
        <div className="fee-enhancement-layout">
          {d.canCollect && (
            <form
              className="fee-enhancement-form"
              onSubmit={(e) => send(e, "security_transaction")}
            >
              <h3>Security deposit transaction</h3>
              <label className="wide">
                Student
                <select name="studentId" required>
                  <option value="">Select student</option>
                  {d.students.map((x) => (
                    <option key={x.id} value={x.id}>
                      {String(x.student_name)} · available{" "}
                      {money(balances.get(x.id) || 0)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Transaction
                <select name="transactionType">
                  <option value="deposit">Receive deposit</option>
                  <option value="deduction">Authorized deduction</option>
                  <option value="refund">Refund deposit</option>
                </select>
              </label>
              <label>
                Amount
                <input name="amount" type="number" min="1" required />
              </label>
              <label>
                Date
                <input
                  name="transactionDate"
                  type="date"
                  defaultValue={today()}
                  required
                />
              </label>
              <label>
                Financial account
                <select name="financialAccountId">
                  <option value="">Not applicable</option>
                  {d.accounts.map((x) => (
                    <option key={x.id} value={x.id}>
                      {String(x.name)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Reference
                <input name="referenceNumber" />
              </label>
              <label>
                Notes
                <input name="notes" />
              </label>
              <button disabled={busy}>Post transaction</button>
            </form>
          )}
          <SearchFirstList label="records"><section className="fee-enhancement-register">
            <h3>Security deposit ledger</h3>
            {d.deposits.map((x) => (
              <article key={x.id}>
                <div>
                  <b>{String(x.student_name)}</b>
                  <small>
                    {String(x.transaction_date)} · {String(x.transaction_type)}{" "}
                    · {String(x.reference_number || "")}
                  </small>
                </div>
                <strong>{money(x.amount)}</strong>
                <em className="fee-record-status posted">posted</em>
              </article>
            ))}
          </section></SearchFirstList>
        </div>
      )}
    </div>
  );
}
