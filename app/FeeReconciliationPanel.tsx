"use client";
import SearchFirstList from "./SearchFirstList";
import {useAppDialogs} from "./AppDialogs";
import { useEffect, useMemo, useState } from "react";
type R = Record<string, any>;
const money = (v: unknown) => `PKR ${Number(v || 0).toLocaleString()}`,
  today = () => new Date().toISOString().slice(0, 10);
export default function FeeReconciliationPanel({
  onMessage,
}: {
  onMessage: (v: string) => void;
}) {
  const dialogs=useAppDialogs();
  const [d, setD] = useState<R>({
      accounts: [],
      methods: [],
      cashiers: [],
      aging: [],
      duplicates: [],
      unmatched: [],
      closings: [],
      deposits: [],
      locks: [],
      canManage: false,
      canApprove: false,
      campusId: "",
      asOf: today(),
    }),
    [tab, setTab] = useState("overview"),
    [busy, setBusy] = useState(true),
    [asOf, setAsOf] = useState(today());
  const load = async () => {
    setBusy(true);
    try {
      const r = await fetch(`/api/fees/reconciliation?asOf=${asOf}`, {
          cache: "no-store",
        }),
        j = await r.json();
      if (!r.ok) throw Error(j.error);
      setD(j);
    } catch (e) {
      onMessage(
        e instanceof Error ? e.message : "Unable to load reconciliation.",
      );
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void load();
  }, [asOf]);
  const send = async (e: React.FormEvent<HTMLFormElement>, action: string) => {
    e.preventDefault();
    setBusy(true);
    const form = e.currentTarget;
    try {
      const r = await fetch("/api/fees/reconciliation", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action,
            campusId: d.campusId,
            ...Object.fromEntries(new FormData(form)),
          }),
        }),
        j = await r.json();
      if (!r.ok) throw Error(j.error);
      form.reset();
      onMessage(j.message);
      await load();
    } catch (x) {
      onMessage(x instanceof Error ? x.message : "Unable to save.");
    } finally {
      setBusy(false);
    }
  };
  const decide = async (action: string, id: string, decision: string) => {
    const decisionNotes = await dialogs.prompt("Decision notes");
    if(decisionNotes===null)return;
    const r = await fetch("/api/fees/reconciliation", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action,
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
  const total = useMemo(
    () =>
      d.accounts.reduce(
        (s: number, x: R) => s + Number(x.system_balance || 0),
        0,
      ),
    [d.accounts],
  );
  return (
    <div className="fee-enhancements">
      <header>
        <div>
          <h2>Reconciliation, reporting & closing</h2>
          <p>
            Close collection days, reconcile accounts, track deposits and lock
            approved periods.
          </p>
        </div>
        <label>
          Report date
          <input
            type="date"
            value={asOf}
            onChange={(e) => setAsOf(e.target.value)}
          />
        </label>
      </header>
      <div
        className="fee-enhancement-tabs"
        role="tablist"
        aria-label="Reconciliation controls"
      >
        {[
          ["overview", "Overview"],
          ["closing", "Cashier closing"],
          ["deposits", "Bank deposits"],
          ["locks", "Period locks"],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? "active" : ""}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "overview" && (
        <>
          <div className="fee-kpi-grid">
            <article>
              <span>Account position</span>
              <b>{money(total)}</b>
            </article>
            <article>
              <span>Unmatched payments</span>
              <b>{d.unmatched.length}</b>
            </article>
            <article>
              <span>Duplicate warnings</span>
              <b>{d.duplicates.length}</b>
            </article>
            <article>
              <span>Pending closings</span>
              <b>
                {d.closings.filter((x: R) => x.status === "pending").length}
              </b>
            </article>
            <article>
              <span>30-day collection forecast</span>
              <b>{money(d.forecast?.expected_next_30)}</b>
            </article>
          </div>
          <div className="fee-enhancement-layout">
            <SearchFirstList label="records"><section className="fee-enhancement-register">
              <h3>Receivables aging</h3>
              {d.aging.map((x: R) => (
                <article key={x.bucket}>
                  <div>
                    <b>{x.bucket} days</b>
                    <small>{x.invoice_count} open vouchers</small>
                  </div>
                  <strong>{money(x.balance)}</strong>
                </article>
              ))}
            </section></SearchFirstList>
            <SearchFirstList label="records"><section className="fee-enhancement-register">
              <h3>Payment-method reconciliation</h3>
              {d.methods.map((x: R) => (
                <article key={x.payment_method}>
                  <div>
                    <b>{x.payment_method}</b>
                    <small>{x.transaction_count} receipts</small>
                  </div>
                  <strong>{money(x.amount)}</strong>
                </article>
              ))}
            </section></SearchFirstList>
            <SearchFirstList label="records"><section className="fee-enhancement-register">
              <h3>Cashier performance</h3>
              {d.cashiers.map((x: R) => (
                <article key={x.received_by}>
                  <div>
                    <b>{x.cashier || "Cashier"}</b>
                    <small>
                      {x.receipt_count} receipts · last {x.last_collection}
                    </small>
                  </div>
                  <strong>{money(x.collected)}</strong>
                </article>
              ))}
            </section></SearchFirstList>
            <SearchFirstList label="records"><section className="fee-enhancement-register">
              <h3>Exceptions</h3>
              {d.unmatched.map((x: R) => (
                <article key={x.id}>
                  <div>
                    <b>Missing reference · {x.receipt_number}</b>
                    <small>
                      {x.payment_date} · {x.payment_method}
                    </small>
                  </div>
                  <strong>{money(x.amount)}</strong>
                </article>
              ))}
              {d.duplicates.map((x: R, i: number) => (
                <article key={`d${i}`}>
                  <div>
                    <b>Possible duplicate × {x.duplicate_count}</b>
                    <small>
                      {x.payment_date} · {x.payment_method} ·{" "}
                      {x.reference_number || "no reference"}
                    </small>
                  </div>
                  <strong>{money(x.amount)}</strong>
                </article>
              ))}
            </section></SearchFirstList>
          </div>
        </>
      )}
      {tab === "closing" && (
        <div className="fee-enhancement-layout">
          {d.canManage && (
            <form
              className="fee-enhancement-form"
              onSubmit={(e) => send(e, "closing_request")}
            >
              <h3>Submit daily closing</h3>
              <label className="wide">
                Account
                <select name="financialAccountId" required>
                  <option value="">Select account</option>
                  {d.accounts.map((x: R) => (
                    <option key={x.id} value={x.id}>
                      {x.name} · system {money(x.system_balance)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Closing date
                <input
                  name="closingDate"
                  type="date"
                  defaultValue={today()}
                  required
                />
              </label>
              <label>
                Counted balance
                <input name="countedAmount" type="number" min="0" required />
              </label>
              <label className="wide">
                Notes
                <input name="notes" />
              </label>
              <button disabled={busy}>Submit for approval</button>
            </form>
          )}
          <Register
            title="Closing register"
            rows={d.closings}
            render={(x: R) => (
              <>
                <div>
                  <b>{x.account_name}</b>
                  <small>
                    {x.closing_date} · system {money(x.system_amount)} · counted{" "}
                    {money(x.counted_amount)}
                  </small>
                </div>
                <strong>{money(x.difference_amount)}</strong>
                <em className={`fee-record-status ${x.status}`}>{x.status}</em>
                {d.canApprove && x.status === "pending" && (
                  <Actions
                    approve={() => decide("closing_decide", x.id, "approved")}
                    reject={() => decide("closing_decide", x.id, "rejected")}
                  />
                )}
              </>
            )}
          />
        </div>
      )}
      {tab === "deposits" && (
        <div className="fee-enhancement-layout">
          {d.canManage && (
            <form
              className="fee-enhancement-form"
              onSubmit={(e) => send(e, "bank_deposit")}
            >
              <h3>Cash-to-bank deposit</h3>
              <label>
                Cash source
                <select name="sourceAccountId" required>
                  <option value="">Select cash</option>
                  {d.accounts
                    .filter((x: R) => x.account_type === "cash")
                    .map((x: R) => (
                      <option key={x.id} value={x.id}>
                        {x.name} · {money(x.system_balance)}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Bank destination
                <select name="targetAccountId" required>
                  <option value="">Select bank</option>
                  {d.accounts
                    .filter((x: R) => x.account_type === "bank")
                    .map((x: R) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Amount
                <input name="amount" type="number" min="1" required />
              </label>
              <label>
                Date
                <input
                  name="depositDate"
                  type="date"
                  defaultValue={today()}
                  required
                />
              </label>
              <label>
                Bank reference
                <input name="referenceNumber" required />
              </label>
              <label>
                Notes
                <input name="notes" />
              </label>
              <button disabled={busy}>Record deposit</button>
            </form>
          )}
          <Register
            title="Deposit register"
            rows={d.deposits}
            render={(x: R) => (
              <>
                <div>
                  <b>
                    {x.source_name} → {x.target_name}
                  </b>
                  <small>
                    {x.deposit_date} · {x.reference_number}
                  </small>
                </div>
                <strong>{money(x.amount)}</strong>
                <em className="fee-record-status posted">posted</em>
              </>
            )}
          />
        </div>
      )}
      {tab === "locks" && (
        <div className="fee-enhancement-layout">
          {d.canManage && (
            <form
              className="fee-enhancement-form"
              onSubmit={(e) => send(e, "period_request")}
            >
              <h3>Request period lock</h3>
              <label>
                From
                <input name="periodStart" type="date" required />
              </label>
              <label>
                To
                <input name="periodEnd" type="date" required />
              </label>
              <label className="wide">
                Reason
                <input name="reason" required />
              </label>
              <button disabled={busy}>Submit lock request</button>
            </form>
          )}
          <Register
            title="Period controls"
            rows={d.locks}
            render={(x: R) => (
              <>
                <div>
                  <b>
                    {x.period_start} → {x.period_end}
                  </b>
                  <small>
                    {x.reason} · requested by {x.requested_by_name || "user"}
                  </small>
                </div>
                <em className={`fee-record-status ${x.status}`}>{x.status}</em>
                {d.canApprove && x.status === "pending" && (
                  <Actions
                    approve={() => decide("period_decide", x.id, "locked")}
                    reject={() => decide("period_decide", x.id, "rejected")}
                  />
                )}{" "}
                {d.canApprove && x.status === "locked" && (
                  <button
                    type="button"
                    onClick={() =>
                      void decide("period_decide", x.id, "reopened")
                    }
                  >
                    Reopen
                  </button>
                )}
              </>
            )}
          />
        </div>
      )}
    </div>
  );
}
function Register({
  title,
  rows,
  render,
}: {
  title: string;
  rows: R[];
  render: (x: R) => React.ReactNode;
}) {
  return (
    <SearchFirstList label="records"><section className="fee-enhancement-register">
      <h3>{title}</h3>
      {rows.length ? (
        rows.map((x) => <article key={x.id}>{render(x)}</article>)
      ) : (
        <p>No records yet.</p>
      )}
    </section></SearchFirstList>
  );
}
function Actions({
  approve,
  reject,
}: {
  approve: () => void;
  reject: () => void;
}) {
  return (
    <div className="fee-crud-actions">
      <button type="button" aria-label="Approve" onClick={approve}>
        ✓
      </button>
      <button
        type="button"
        aria-label="Reject"
        className="danger"
        onClick={reject}
      >
        ×
      </button>
    </div>
  );
}
