"use client";

import { useEffect, useMemo, useState } from "react";
import { useAppDialogs } from "./AppDialogs";

type Student = { id: string; student_name: string; admission_number: string; status?: string; enrollment_status?: string };
type Entry = {
  id: string;
  source_reference: string;
  transaction_date: string;
  transaction_type: string;
  description: string;
  debit: number;
  credit: number;
  running_balance: number;
  created_at: number;
  deleted_at: number | null;
  deleted_reason: string | null;
  created_by_name: string | null;
  deleted_by_name: string | null;
};
type Data = { canManage: boolean; student: Student; entries: Entry[]; includeRemoved: boolean };

const money = (value: unknown) => `PKR ${Number(value || 0).toLocaleString()}`;

export default function ImportedLedgerManager({
  studentId,
  onClose,
  onChanged,
}: {
  studentId: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const dialogs = useAppDialogs();
  const [data, setData] = useState<Data | null>(null);
  const [includeRemoved, setIncludeRemoved] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = async (showRemoved = includeRemoved) => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        `/api/fees/students/${encodeURIComponent(studentId)}/historical-ledger?includeRemoved=${showRemoved ? "1" : "0"}`,
        { cache: "no-store" },
      );
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Unable to load imported history.");
      setData(body as Data);
      setSelected(new Set());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load imported history.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void load(false);
  }, [studentId]);

  const active = data?.entries.filter((row) => row.deleted_at == null) ?? [];
  const removed = data?.entries.filter((row) => row.deleted_at != null) ?? [];
  const selectedActive = active.filter((row) => selected.has(row.id));
  const selectedRemoved = removed.filter((row) => selected.has(row.id));
  const activeTotals = useMemo(
    () => active.reduce((sum, row) => ({ debit: sum.debit + Number(row.debit || 0), credit: sum.credit + Number(row.credit || 0) }), { debit: 0, credit: 0 }),
    [active],
  );

  const mutate = async (action: "remove" | "restore", mode: "selected" | "all", entryIds?: string[]) => {
    if (!data?.canManage) return;
    const targets = action === "remove" ? active : removed;
    const rows = mode === "all" ? targets : entryIds ? targets.filter((row) => entryIds.includes(row.id)) : action === "remove" ? selectedActive : selectedRemoved;
    if (!rows.length) return;
    const debit = rows.reduce((sum, row) => sum + Number(row.debit || 0), 0);
    const credit = rows.reduce((sum, row) => sum + Number(row.credit || 0), 0);
    const isRemove = action === "remove";
    const message = isRemove
      ? `Remove ${rows.length} imported ledger row${rows.length === 1 ? "" : "s"} for ${data?.student.student_name}? This changes student receivables by ${money(debit - credit)}. HAZA-SMS invoices, payments and separately recorded opening balances will remain unchanged. The rows can be restored.`
      : `Restore ${rows.length} removed imported ledger row${rows.length === 1 ? "" : "s"} for ${data?.student.student_name}? This changes student receivables by ${money(debit - credit)}.`;
    const confirmed = await dialogs.confirm(message, {
      title: isRemove ? (mode === "all" ? "Remove full imported ledger" : "Remove selected imported rows") : "Restore imported rows",
      confirmLabel: isRemove ? "Remove rows" : "Restore rows",
    });
    if (!confirmed) return;
    const responseNote = await dialogs.prompt(
      isRemove ? "Reason for removing this imported history" : "Reason for restoring this imported history",
    );
    const reason = responseNote?.trim() || "";
    if (reason.length < 3) {
      setError("Enter a reason of at least three characters. No rows were changed.");
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/fees/students/${encodeURIComponent(studentId)}/historical-ledger`, {
        method: isRemove ? "DELETE" : "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode, entryIds: mode === "selected" ? rows.map((row) => row.id) : [], reason }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Unable to update imported history.");
      setNotice(isRemove ? `Removed ${body.removedRows} imported row${body.removedRows === 1 ? "" : "s"}.` : `Restored ${body.restoredRows} imported row${body.restoredRows === 1 ? "" : "s"}.`);
      onChanged();
      const showRemoved = isRemove ? true : includeRemoved;
      setIncludeRemoved(showRemoved);
      await load(showRemoved);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update imported history.");
    } finally {
      setBusy(false);
    }
  };

  const toggle = (id: string) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const toggleAllActive = () => setSelected((current) => {
    const next = new Set(current);
    const allSelected = active.length > 0 && active.every((row) => next.has(row.id));
    for (const row of active) allSelected ? next.delete(row.id) : next.add(row.id);
    return next;
  });

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/75 p-3 sm:p-6">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="imported-ledger-title"
        className="flex max-h-[88vh] w-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-slate-950 text-slate-100 shadow-2xl md:w-[70vw] md:max-w-6xl"
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-white/10 bg-slate-900 px-5 py-4">
          <div>
            <h2 id="imported-ledger-title" className="text-lg font-extrabold">Imported ledger management</h2>
            <p className="mt-1 text-sm text-slate-400">
              {data ? `${data.student.student_name} · ${data.student.admission_number}` : "Loading student…"}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close imported ledger manager" title="Close" className="rounded-lg border border-white/10 px-3 py-2 text-lg text-slate-300 hover:bg-white/10">×</button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          <div className="mb-4 rounded-xl border border-amber-400/20 bg-amber-400/[.06] p-3 text-sm leading-relaxed text-amber-100/90">
            Removal affects imported historical ledger rows only. HAZA-SMS invoices, payments and separately recorded opening balances remain unchanged. Removed rows are hidden from statements and receivables, and can be restored here.
          </div>
          {error && <p role="alert" className="mb-3 rounded-lg border border-red-400/30 bg-red-400/10 p-3 text-sm text-red-200">{error}</p>}
          {notice && <p role="status" className="mb-3 rounded-lg border border-emerald-400/25 bg-emerald-400/10 p-3 text-sm text-emerald-200">{notice}</p>}

          <div className="mb-4 grid gap-2 sm:grid-cols-3">
            <div className="rounded-xl border border-white/10 bg-white/[.03] p-3"><small className="text-slate-400">Active imported rows</small><strong className="mt-1 block">{active.length}</strong></div>
            <div className="rounded-xl border border-white/10 bg-white/[.03] p-3"><small className="text-slate-400">Imported debits</small><strong className="mt-1 block">{money(activeTotals.debit)}</strong></div>
            <div className="rounded-xl border border-white/10 bg-white/[.03] p-3"><small className="text-slate-400">Net imported balance</small><strong className="mt-1 block">{money(activeTotals.debit - activeTotals.credit)}</strong></div>
          </div>

          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={!data?.canManage || busy || !selectedActive.length} onClick={() => void mutate("remove", "selected")} className="rounded-lg border border-red-400/30 bg-red-400/10 px-3 py-2 text-sm font-bold text-red-200 disabled:opacity-40">Remove selected ({selectedActive.length})</button>
              <button type="button" disabled={!data?.canManage || busy || !active.length} onClick={() => void mutate("remove", "all")} className="rounded-lg border border-red-400/30 bg-red-400/10 px-3 py-2 text-sm font-bold text-red-200 disabled:opacity-40">Remove full imported ledger</button>
              {includeRemoved && <button type="button" disabled={!data?.canManage || busy || !selectedRemoved.length} onClick={() => void mutate("restore", "selected")} className="rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-3 py-2 text-sm font-bold text-emerald-200 disabled:opacity-40">Restore selected ({selectedRemoved.length})</button>}
              {includeRemoved && removed.length > 0 && <button type="button" disabled={!data?.canManage || busy} onClick={() => void mutate("restore", "all")} className="rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-3 py-2 text-sm font-bold text-emerald-200 disabled:opacity-40">Restore all removed</button>}
            </div>
            <button type="button" disabled={busy} onClick={() => { const next = !includeRemoved; setIncludeRemoved(next); void load(next); }} className="rounded-lg border border-white/10 px-3 py-2 text-sm font-semibold text-slate-300 hover:bg-white/[.06] disabled:opacity-40">
              {includeRemoved ? `Hide removed rows${removed.length ? ` (${removed.length})` : ""}` : "Show removed rows"}
            </button>
          </div>

          {busy && !data && <p role="status" className="py-8 text-center text-slate-400">Loading imported ledger…</p>}
          {data && (
            <div className="overflow-x-auto rounded-xl border border-white/10">
              <table className="w-full min-w-[940px] border-collapse text-left text-sm">
                <thead className="sticky top-0 bg-slate-900 text-xs uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className="p-3"><input type="checkbox" aria-label="Select all active imported rows" checked={active.length > 0 && active.every((row) => selected.has(row.id))} onChange={toggleAllActive} disabled={!data?.canManage || busy || !active.length} /></th>
                    <th className="p-3">Date / reference</th><th className="p-3">Description</th><th className="p-3">Debit</th><th className="p-3">Credit</th><th className="p-3">Imported balance</th><th className="p-3">Status / action</th>
                  </tr>
                </thead>
                <tbody>
                  {data.entries.map((row) => {
                    const isRemoved = row.deleted_at != null;
                    return (
                      <tr key={row.id} className={`border-t border-white/[.07] ${isRemoved ? "bg-slate-900/70 text-slate-500" : "text-slate-200"}`}>
                        <td className="p-3"><input type="checkbox" aria-label={`${isRemoved ? "Select removed" : "Select"} row ${row.source_reference}`} checked={selected.has(row.id)} onChange={() => toggle(row.id)} disabled={!data?.canManage || busy} /></td>
                        <td className="p-3"><strong>{row.transaction_date}</strong><small className="mt-1 block font-mono text-xs">{row.source_reference}</small></td>
                        <td className="p-3"><span>{row.description}</span><small className="mt-1 block text-xs text-slate-500">{row.transaction_type}{isRemoved && row.deleted_reason ? ` · ${row.deleted_reason}` : ""}</small></td>
                        <td className="p-3">{money(row.debit)}</td><td className="p-3">{money(row.credit)}</td><td className="p-3">{money(row.running_balance)}</td>
                        <td className="p-3">
                          {isRemoved ? <button type="button" title="Restore imported row" aria-label={`Restore imported row ${row.source_reference}`} disabled={!data?.canManage || busy} onClick={() => void mutate("restore", "selected", [row.id])} className="rounded-lg border border-emerald-400/25 bg-emerald-400/10 px-2 py-1 text-emerald-200 disabled:opacity-40">↶</button> : <button type="button" title="Remove imported row" aria-label={`Remove imported row ${row.source_reference}`} disabled={!data?.canManage || busy} onClick={() => void mutate("remove", "selected", [row.id])} className="rounded-lg border border-red-400/25 bg-red-400/10 px-2 py-1 text-red-200 disabled:opacity-40">⌫</button>}
                        </td>
                      </tr>
                    );
                  })}
                  {!data.entries.length && <tr><td colSpan={7} className="p-8 text-center text-slate-400">No imported history rows{includeRemoved ? "" : " are active"} for this student in the selected campus.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <footer className="flex shrink-0 justify-end border-t border-white/10 bg-slate-900 px-5 py-3">
          <button type="button" onClick={onClose} className="rounded-lg border border-white/10 px-4 py-2 text-sm font-semibold text-slate-200 hover:bg-white/[.06]">Close</button>
        </footer>
      </section>
    </div>
  );
}
