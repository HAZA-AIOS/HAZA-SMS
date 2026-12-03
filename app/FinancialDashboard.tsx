"use client";
import { useEffect, useId, useState } from "react";
import FinancialKpiCard, { type FinancialPoint } from "./FinancialKpiCard";

type Flow = { month: string; kind: string; amount: number; category: string };
type Row = [string, number | null];
type Data = {
  from: string;
  to: string;
  today: string;
  campusId: string;
  campusName: string;
  allowAllCampuses?: boolean;
  canSetOpeningIncome?: boolean;
  campuses: { id: string; name: string }[];
  totals: { feeCollections: number; otherIncome: number; expenses: number; payrollPaid: number };
  allTimeTotals: {
    income: number; postedIncome: number; historicalIncome: number; historicalIncomeCutoff: string;
    expenses: number; postedExpenses: number; expenseAdjustment: number; retainedEarnings: number;
    capitalAccounts: number; startingBalanceEquity: number | null; equity: number; equityCutoffDate: string;
  };
  flows: Flow[];
  position: {
    receivables: number; studentsOwing: number; payrollPayable: number; staffAdvances: number;
    staffLoanAdvanceReceivable: number; recordedAssets: number; employeeAdvanceReceivable: number; employeeLoanReceivable: number; feeCredits: number; studentCreditBalances: number;
    security: number; employeeSecurity: number; liabilities: number;
  };
  cashBalances: { cash: number | null; bank: number; cashAccountName: string; cashAccountCode: string; cashCutoffAccountId?: string; cashCutoffAmount?: number; cashCutoffDate?: string };
  cashCoverage: Record<string, number>;
  positionCharts: { receivables: number[]; payroll: number[] };
  closings: { name: string; closing_date: string; counted_amount: number; account_type: string }[];
  imported: {
    feeMonths: { month: string; debit: number; credit: number }[];
    staffMonths: { month: string; debit: number; credit: number }[];
    fees: { entries: number; people: number; debit: number; credit: number };
    staff: { entries: number; debit: number; credit: number };
  };
  coverage: string;
};

const money = (n: number) => "PKR " + Number(n).toLocaleString("en-PK", { maximumFractionDigits: 2 });
const panel = "rounded-2xl border border-white/10 bg-gradient-to-br from-[#17243b] via-[#111a2d] to-[#0a1020] p-4 shadow-[0_12px_34px_rgba(0,0,0,.22)]";
const input = "rounded-lg border border-white/15 bg-[#090d1d] px-3 py-2 text-sm";
const colors = [
  { border: "border-emerald-300/30", bg: "from-emerald-500/20 to-teal-500/5", ink: "text-emerald-100", number: "text-emerald-200" },
  { border: "border-sky-300/30", bg: "from-sky-500/20 to-blue-500/5", ink: "text-sky-100", number: "text-sky-200" },
  { border: "border-violet-300/30", bg: "from-violet-500/20 to-fuchsia-500/5", ink: "text-violet-100", number: "text-violet-200" },
  { border: "border-amber-300/30", bg: "from-amber-500/20 to-orange-500/5", ink: "text-amber-100", number: "text-amber-200" },
  { border: "border-rose-300/30", bg: "from-rose-500/20 to-pink-500/5", ink: "text-rose-100", number: "text-rose-200" },
  { border: "border-cyan-300/30", bg: "from-cyan-500/20 to-teal-500/5", ink: "text-cyan-100", number: "text-cyan-200" },
];

function ColorCard({ title, children, index = 0, className = "" }: { title: string; children: React.ReactNode; index?: number; className?: string }) {
  const c = colors[index % colors.length];
  return <article className={`min-w-0 rounded-2xl border bg-gradient-to-br p-4 shadow-[0_10px_26px_rgba(0,0,0,.18)] ${c.border} ${c.bg} ${className}`}>
    <h3 className={`text-base font-semibold ${c.ink}`}>{title}</h3>{children}
  </article>;
}

function Lines({ title, rows, total }: { title: string; rows: Row[]; total?: number }) {
  return <ColorCard title={title}>
    {total !== undefined && <p className="mt-2 text-2xl font-bold"><strong>{money(total)}</strong></p>}
    <dl className="mt-3 grid gap-2 sm:grid-cols-2">
      {rows.map(([label, value], index) => {
        const c = colors[index % colors.length];
        return <div key={label} className={`flex min-h-[76px] flex-col justify-between gap-2 rounded-xl border bg-[#090d1d]/45 p-3 ${c.border}`}>
          <dt className="text-sm leading-5 text-white/80">{label}</dt>
          <dd className={`text-lg font-semibold leading-tight ${c.number}`}>{value === null ? "Not available" : money(value)}</dd>
        </div>;
      })}
    </dl>
  </ColorCard>;
}

function CutoffEditor({ data, onSaved }: { data: Data; onSaved: () => void }) {
  const values = data.allTimeTotals;
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(values.historicalIncomeCutoff || data.today);
  const [income, setIncome] = useState(String(values.historicalIncome));
  const [expense, setExpense] = useState(String(values.expenseAdjustment));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const valid = /^\d+$/.test(income) && /^-?\d+$/.test(expense) && Number.isSafeInteger(Number(income)) && Number.isSafeInteger(Number(expense));
  return <ColorCard title="Historical cutoff adjustments" index={1}>
    <p className="mt-2 text-sm text-white/80">For {data.campusName} only. Changes affect the all-time income and expense cards, not cash, bank, payroll, or student balances.</p>
    {!open ? <button type="button" className={input + " mt-3"} onClick={() => { setOpen(true); setMessage(""); }}>Edit cutoff adjustments</button> :
      <form className="mt-3 space-y-3" onSubmit={async (event) => {
        event.preventDefault();
        if (saving || !valid || !date) return;
        setSaving(true);
        setMessage("");
        try {
          const response = await fetch("/api/finance/opening-income", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ campusId: data.campusId, cutoffDate: date, amount: Number(income), expenseAdjustment: Number(expense) }),
          });
          const result = await response.json();
          if (!response.ok || !result.ok || result.campusId !== data.campusId) throw new Error(result.error || "The cutoff adjustment could not be verified.");
          setOpen(false);
          setMessage("Cutoff adjustments saved.");
          onSaved();
        } catch (error) {
          setMessage(error instanceof Error ? error.message : "Could not save the cutoff adjustments.");
        } finally { setSaving(false); }
      }}>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-sm">Cutoff date (inclusive)<input type="date" className={input} value={date} required disabled={saving} onChange={e => setDate(e.target.value)}/></label>
          <label className="flex flex-col gap-1 text-sm">Historical income (PKR)<input type="number" min="0" step="1" className={input} value={income} required disabled={saving} onChange={e => setIncome(e.target.value)}/></label>
          <label className="flex flex-col gap-1 text-sm">Historical expense adjustment (PKR)<input type="number" step="1" className={input} value={expense} required disabled={saving} onChange={e => setExpense(e.target.value)}/></label>
        </div>
        {valid && <p className="text-sm" role="status">Projected all-time cards: Income {money(values.postedIncome + Number(income))}; Expenses {money(values.postedExpenses + Number(expense))}.</p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={input + " border-sky-300/50"} disabled={saving || !valid || !date}>Save cutoff adjustments for {data.campusName}</button>
          <button type="button" className={input} disabled={saving} onClick={() => { setOpen(false); setDate(values.historicalIncomeCutoff || data.today); setIncome(String(values.historicalIncome)); setExpense(String(values.expenseAdjustment)); }}>Cancel</button>
        </div>
      </form>}
    {message && <p className="mt-2 text-sm" role="status">{message}</p>}
  </ColorCard>;
}

function CashCutoffEditor({ data, onSaved }: { data: Data; onSaved: () => void }) {
  const cash = data.cashBalances;
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(cash.cashCutoffDate || data.today);
  const [value, setValue] = useState(String(cash.cashCutoffAmount || 0));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const valid = /^-?\d+$/.test(value) && Number.isSafeInteger(Number(value)) && !!date && date <= data.today;
  return <ColorCard title="Historical cash cutoff" index={1}>
    <p className="mt-2 text-sm">{data.campusName}: {cash.cashAccountName} ({cash.cashAccountCode}). This changes the cash book only, not income, expenses, bank, or student balances.</p>
    {cash.cashCutoffDate && <p className="mt-2 text-sm">Recorded adjustment: {money(cash.cashCutoffAmount || 0)} through {cash.cashCutoffDate}.</p>}
    {!open ? <button type="button" className={input + " mt-3"} onClick={() => setOpen(true)}>Edit cash cutoff</button> :
      <form className="mt-3 space-y-3" onSubmit={async e => {
        e.preventDefault();
        if (pending || !valid) return;
        setPending(true); setError("");
        try {
          const response = await fetch("/api/finance/cash-cutoff", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ campusId: data.campusId, accountId: cash.cashCutoffAccountId, cutoffDate: date, amount: Number(value) }),
          });
          const result = await response.json();
          if (!response.ok || !result.ok || result.campusId !== data.campusId || result.accountId !== cash.cashCutoffAccountId) throw Error(result.error || "Cash adjustment was not verified.");
          onSaved();
        } catch (e) { setError(e instanceof Error ? e.message : "Cash adjustment could not be saved."); }
        finally { setPending(false); }
      }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">Cash cutoff date (inclusive)<input type="date" max={data.today} className={input} value={date} disabled={pending} required onChange={e => setDate(e.target.value)}/></label>
          <label className="flex flex-col gap-1 text-sm">Historical cash adjustment (PKR)<input type="number" step="1" className={input} value={value} disabled={pending} required onChange={e => setValue(e.target.value)}/></label>
        </div>
        {valid && cash.cash !== null && <p role="status">Projected current Cash in Hand: {money(cash.cash - (cash.cashCutoffAmount || 0) + Number(value))}.</p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={pending || !valid} className={input}>Save cash cutoff for {data.campusName}</button>
          <button type="button" disabled={pending} className={input} onClick={() => {setOpen(false);setError("");setDate(cash.cashCutoffDate || data.today);setValue(String(cash.cashCutoffAmount || 0));}}>Cancel</button>
        </div>
      </form>}
    {error && <p role="alert">{error}</p>}
  </ColorCard>;
}

function EquityCutoffEditor({ data, onSaved }: { data: Data; onSaved: () => void }) {
  const a = data.allTimeTotals;
  const [starting, setStarting] = useState(String(a.startingBalanceEquity ?? 0));
  const [retained, setRetained] = useState(String(a.retainedEarnings));
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <ColorCard title="Historical equity cutoff" index={2}>
    <p className="mt-2 text-sm">{data.campusName} · {a.equityCutoffDate}. Updates the equity snapshot only, not cash or other accounts.</p>
    {!open ? <button type="button" className={input + " mt-3"} onClick={() => setOpen(true)}>Edit opening equity</button> :
      <form className="mt-3 space-y-3" onSubmit={async e => {
        e.preventDefault();
        if (busy || !starting || !retained) return;
        setBusy(true);setError("");
        try {
          const response = await fetch("/api/finance/opening-equity", {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
            campusId:data.campusId,cutoffDate:a.equityCutoffDate,startingBalanceEquity:Number(starting),retainedEarnings:Number(retained),
          })});
          const result = await response.json();
          if (!response.ok || !result.ok || result.campusId !== data.campusId || result.cutoffDate !== a.equityCutoffDate) throw new Error(result.error || "Equity could not be verified.");
          onSaved();
        } catch(e) {setError(e instanceof Error ? e.message : "Could not save equity.");} finally {setBusy(false);}
      }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">Starting balance equity (PKR)<input className={input} type="number" step=".01" required value={starting} disabled={busy} onChange={e=>setStarting(e.target.value)}/></label>
          <label className="flex flex-col gap-1 text-sm">Retained earnings at cutoff (PKR)<input className={input} type="number" min="0" step=".01" required value={retained} disabled={busy} onChange={e=>setRetained(e.target.value)}/></label>
        </div>
        <p role="status">Projected equity: {money(a.capitalAccounts+Number(starting)+Number(retained))}.</p>
        <button className={input} type="submit" disabled={busy}>Save opening equity for {data.campusName}</button>
      </form>}
    {error && <p role="alert">{error}</p>}
  </ColorCard>;
}

export default function FinancialDashboard({ onNavigate }: { onNavigate: (view: string) => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [query, setQuery] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [tab, setTab] = useState("Overview");
  const id = useId();

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetch("/api/dashboard-finance" + query, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (response.status === 403) { if (!controller.signal.aborted) setDenied(true); return; }
        const body = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) throw Error(body.error || "Financial summary is unavailable.");
        setDenied(false); setData(body);
      })
      .catch((cause) => { if (!controller.signal.aborted) setError(cause.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [query, refresh]);

  if (denied) return null;
  if (!data) return error ? <section className={panel} role="status">{error}</section> : <p role="status">Loading financial summary…</p>;

  const totals = data.totals;
  const position = data.position;
  const recordedAssetRows: Row[] = [
    ["Accounts receivable (student balances)", position.receivables],
    ["Cash at bank · HAZA book balance", data.cashBalances.bank],
    ["Cash on hand · HAZA book balance", data.cashBalances.cash],
    ["Employee advance receivable", position.employeeAdvanceReceivable],
    ["Employee loan & advance receivable (loans only)", position.employeeLoanReceivable],
    ["Fixed assets", null], ["Accumulated depreciation", null],
  ];
  const receipts = totals.feeCollections + totals.otherIncome;
  const outgoings = totals.expenses + totals.payrollPaid;
  const surplus = receipts - outgoings;
  const cash = data.closings.length ? data.closings.reduce((sum, closing) => sum + Number(closing.counted_amount), 0) : null;
  const equityConfigured = (data.allTimeTotals.retainedEarnings > 0 || data.allTimeTotals.startingBalanceEquity != null) && Boolean(data.allTimeTotals.equityCutoffDate);
  const equityDetail = `Capital Accounts ${money(data.allTimeTotals.capitalAccounts)} · Starting balance equity ${money(data.allTimeTotals.startingBalanceEquity ?? 0)} · Retained earnings ${money(data.allTimeTotals.retainedEarnings)}`;
  const metrics: [string, string, string, string][] = [
    ["💳", "Total Income", money(data.allTimeTotals.income), `Posted receipts + cutoff historical income (${money(data.allTimeTotals.historicalIncome)})`],
    ["🧾", "Total Expenses", money(data.allTimeTotals.expenses), `Posted expenses/payroll + cutoff adjustment (${money(data.allTimeTotals.expenseAdjustment)})`],
    ["🎓", "Fee Receivable", money(position.receivables), `${position.studentsOwing} students owing · current position`],
    ["🏦", "Cash at bank", money(data.cashBalances.bank), "Current HAZA book balance · verify against closing"],
    ["💵", "Cash in Hand", data.cashBalances.cash === null ? money(0) : money(data.cashBalances.cash), data.cashBalances.cash === null ? "No cash account or balance is recorded for this campus yet" : `${data.cashBalances.cashAccountName} · ${data.cashBalances.cashAccountCode} · current balance`],
    ["📉", "Liabilities", money(position.liabilities), "Recorded payroll, fee credits, student credits and security · partial"],
    ["⚖️", "Equity", equityConfigured ? money(data.allTimeTotals.equity) : "—", equityConfigured ? equityDetail : "Opening equity is not yet recorded in HAZA"],
  ];

  const monthly = new Map<string, { income: number; out: number }>();
  for (const flow of data.flows) {
    const value = monthly.get(flow.month) || { income: 0, out: 0 };
    if (flow.kind === "income") value.income += Number(flow.amount); else value.out += Number(flow.amount);
    monthly.set(flow.month, value);
  }
  const nativeMonths = [...monthly].sort(([a], [b]) => a.localeCompare(b));
  const chartImported = !data.flows.length && data.imported.feeMonths.length > 0;
  const months: [string, { income: number; out: number }][] = (chartImported
    ? data.imported.feeMonths.map((m) => [m.month, { income: Number(m.credit), out: Number(m.debit) }] as [string, { income: number; out: number }])
    : nativeMonths).slice(-24);
  const peak = Math.max(1, ...months.flatMap(([, v]) => [v.income, v.out]));
  const plot = (fn: (v: { income: number; out: number }) => number): FinancialPoint[] => nativeMonths.slice(-12).map(([label, value]) => ({ label, value: fn(value) }));
  const cardPoints: FinancialPoint[][] = [
    plot((v) => v.income), plot((v) => v.out), data.positionCharts.receivables.map((value, i) => ({ label: "Student balance " + (i + 1), value })),
    data.closings.filter((c) => c.account_type === "bank").map((c) => ({ label: c.name + " · " + c.closing_date, value: Number(c.counted_amount) })),
    data.closings.filter((c) => c.account_type === "cash").map((c) => ({ label: c.name + " · " + c.closing_date, value: Number(c.counted_amount) })),
    [{ label: "Payroll payable", value: position.payrollPayable }, { label: "Student fee credits", value: position.feeCredits }, { label: "Student credit balances", value: position.studentCreditBalances }, { label: "Student security held", value: position.security }, { label: "Employee security payable", value: position.employeeSecurity }].filter((point) => point.value > 0),
    equityConfigured ? [{ label: "Capital Accounts", value: data.allTimeTotals.capitalAccounts }, { label: "Starting balance equity", value: data.allTimeTotals.startingBalanceEquity ?? 0 }, { label: "Retained earnings", value: data.allTimeTotals.retainedEarnings }] : [],
  ];
  const chartLabels = ["Monthly posted receipts · selected period", "Monthly expenses + payroll · selected period", "Largest current student dues · up to 8", "Latest approved bank closing per account", "Latest approved cash closing per account", "Recorded liability components · partial", equityConfigured ? `Equity components at cutoff · ${data.allTimeTotals.equityCutoffDate}` : "Equity not configured"];
  const badges = ["All-time", "All-time", "Current dues", "Live book balance", "Live book balance", "Partial", equityConfigured ? `Cutoff · ${data.allTimeTotals.equityCutoffDate}` : "Not configured"];
  const categories = (kind: string): Row[] => {
    const result = new Map<string, number>();
    for (const flow of data.flows.filter((item) => item.kind === kind)) result.set(flow.category, (result.get(flow.category) || 0) + Number(flow.amount));
    return [...result];
  };
  const tabNames = ["Overview", "Financial position", "Income & expenses", "Imported history"];

  return <section className="home-dashboard space-y-4" aria-label="Financial summary" aria-busy={loading}>
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-xl font-semibold">Financial summary</h2><p className="mt-1 text-sm opacity-70">{data.campusName} · Activity {data.from} to {data.to} · Current position {data.today}</p></div>
      <div className="flex flex-wrap gap-2"><button className={input} onClick={() => onNavigate("Fees")}>Open fees</button><button className={input} onClick={() => onNavigate("Accounts")}>Open accounts</button></div>
    </header>

    <form key={data.from + data.to + data.campusId} className={`${panel} flex flex-wrap items-end gap-3`} onSubmit={(event) => {
      event.preventDefault(); const form = new FormData(event.currentTarget);
      setQuery("?" + new URLSearchParams({ from: String(form.get("from")), to: String(form.get("to")), campusId: String(form.get("campusId")) }).toString());
    }}>
      <label className="text-sm">Campus<select name="campusId" defaultValue={data.campusId} className={"ml-2 " + input}>{data.allowAllCampuses&&<option value="">All campuses</option>}{data.campuses.map((campus) => <option key={campus.id} value={campus.id}>{campus.name}</option>)}</select></label>
      <label className="text-sm">From<input name="from" aria-label="Financial period from" type="date" required defaultValue={data.from} max={data.today} className={"ml-2 " + input}/></label>
      <label className="text-sm">To<input name="to" aria-label="Financial period to" type="date" required defaultValue={data.to} max={data.today} className={"ml-2 " + input}/></label>
      <button disabled={loading} className="rounded-lg border border-violet-400/35 bg-violet-500/20 px-4 py-2 text-sm font-semibold">{loading ? "Updating…" : "Apply period"}</button>
    </form>
    {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}

    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {metrics.slice(0, 3).map(([, label, value, detail], index) => <FinancialKpiCard key={label} index={index} title={label} value={value} detail={detail} points={cardPoints[index]} chartLabel={chartLabels[index]} bars={false} badge={badges[index]}/>) }
    </div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {metrics.slice(3).map(([, label, value, detail], index) => <FinancialKpiCard key={label} index={index + 3} title={label} value={value} detail={detail} detailItems={label === "Equity" && equityConfigured ? [
        { label: "Capital Accounts", value: money(data.allTimeTotals.capitalAccounts) },
        ...(data.allTimeTotals.startingBalanceEquity == null ? [] : [{ label: "Starting balance equity", value: money(data.allTimeTotals.startingBalanceEquity) }]),
        { label: "Retained earnings", value: money(data.allTimeTotals.retainedEarnings) },
      ] : undefined} points={cardPoints[index + 3]} chartLabel={chartLabels[index + 3]} bars badge={badges[index + 3]}/>) }
    </div>

    <div className="grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,1fr)]">
      <Lines title={`Assets · ${data.campusName}`} rows={recordedAssetRows} total={position.recordedAssets}/>
      <ColorCard title="Balance notes" index={3}>
        <p className="mt-3 text-base leading-7 text-white/85">These are HAZA balances for the selected campus, calculated from current student receivables, cash and bank book balances, and active staff loans and advances in Payroll. Imported staff history is separate and is not added again. Fixed assets and depreciation are not included.</p>
        <p className="mt-3 rounded-xl border border-amber-200/20 bg-[#090d1d]/35 p-3 text-sm leading-6 text-amber-100/90">The GloSIMS snapshot is a comparison source; it is not copied into these live HAZA calculations.</p>
        {equityConfigured && Math.abs(position.recordedAssets - position.liabilities - data.allTimeTotals.equity) > .005 && <p className="mt-2 text-sm text-amber-100">Recorded assets minus liabilities and equity: {money(position.recordedAssets - position.liabilities - data.allTimeTotals.equity)}. The recorded balances are partial; this is not a balancing entry.</p>}
      </ColorCard>
    </div>

    {Object.values(data.cashCoverage).reduce((sum, value) => sum + (Number(value) || 0), 0) > 0 && <ColorCard title="Cash account mapping required" index={3}>
      <p role="status" className="mt-2 text-base leading-7 text-amber-100">Some posted historical cash activity has no cash/bank account assigned, so it is not included in account balances. Unlinked records: {Number(data.cashCoverage.fee_count || 0) + Number(data.cashCoverage.income_count || 0) + Number(data.cashCoverage.expense_count || 0) + Number(data.cashCoverage.payroll_count || 0)} items totaling {money(Number(data.cashCoverage.fee_amount || 0) + Number(data.cashCoverage.income_amount || 0) + Number(data.cashCoverage.expense_amount || 0) + Number(data.cashCoverage.payroll_amount || 0))}. Map each record to its correct account during reconciliation; no account is guessed automatically.</p>
    </ColorCard>}

    <div role="tablist" aria-label="Financial details" className="flex flex-wrap gap-2 rounded-2xl border border-white/10 bg-[#0d1425] p-2">
      {tabNames.map((name, index) => <button key={name} id={id + name.replaceAll(" ", "-")} role="tab" aria-selected={tab === name} tabIndex={tab === name ? 0 : -1}
        onKeyDown={(event) => { if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return; event.preventDefault(); const next = event.key === "Home" ? 0 : event.key === "End" ? 3 : (tabNames.indexOf(name) + (event.key === "ArrowRight" ? 1 : 3)) % 4; setTab(tabNames[next]); event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus(); }}
        aria-controls={id + "panel"} onClick={() => setTab(name)} className={`rounded-xl border px-4 py-2.5 text-sm font-semibold transition ${tab === name ? `${colors[index].border} bg-gradient-to-br ${colors[index].bg} ${colors[index].ink}` : "border-white/10 bg-white/5 text-white/75 hover:bg-white/10"}`}>{name}</button>)}
    </div>

    <div id={id + "panel"} role="tabpanel" aria-labelledby={id + tab.replaceAll(" ", "-")} className="space-y-3">
      {tab === "Overview" && <div className="grid gap-3 lg:grid-cols-2">
        <ColorCard title={chartImported ? "Imported fee activity" : "Monthly cash activity"} index={0}>
          <p className="mt-1 text-sm leading-6 text-white/75">{chartImported ? "Green: historical credits · Amber: historical debits. Separate from current cash totals." : "Green: receipts · Amber: expenses and salary payments."} Latest 24 recorded months.</p>
          {!months.length ? <p className="mt-4 rounded-xl border border-white/10 bg-[#090d1d]/35 p-4 text-sm text-white/70">No posted cash activity in this period.</p> : <div className="mt-3 grid max-h-[440px] gap-2 overflow-y-auto sm:grid-cols-2">
            {months.map(([month, value], index) => <article key={month} className={`rounded-xl border bg-[#090d1d]/45 p-3 ${colors[index % colors.length].border}`}>
              <div className="flex flex-wrap justify-between gap-2"><b className="text-sm text-white">{month}</b><span className="text-sm font-semibold text-emerald-200">{money(value.income)} {chartImported ? "credit" : "in"}</span></div>
              <div className="mt-2 h-2 rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-300" style={{ width: `${Math.min(100, 100 * value.income / peak)}%` }}/></div>
              <div className="mt-2 flex flex-wrap justify-between gap-2"><span className="text-xs text-white/60">{chartImported ? "Historical debit" : "Outgoings"}</span><b className="text-sm text-amber-200">{money(value.out)} {chartImported ? "debit" : "out"}</b></div>
              <div className="mt-1.5 h-2 rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-amber-400 to-orange-300" style={{ width: `${Math.min(100, 100 * value.out / peak)}%` }}/></div>
            </article>)}
          </div>}
        </ColorCard>
        <ColorCard title="Needs attention" index={2}>
          <div className="mt-3 grid gap-2">
            {[
              position.receivables > 0 ? `Review ${position.studentsOwing} students with ${money(position.receivables)} in current dues.` : "No positive student dues in the current register.",
              position.payrollPayable > 0 ? `${money(position.payrollPayable)} remains payable on approved payroll.` : "No unpaid approved payroll recorded.",
              cash === null ? "Complete a cash/bank reconciliation to show verified balances." : "Cash figures are dated snapshots; see Financial position for each closing date.",
              "Complete the migration and account classification before using a full balance sheet, profit margin or liquidity ratio.",
            ].map((item, index) => <div key={item} className={`rounded-xl border bg-[#090d1d]/40 p-3 text-sm leading-6 ${colors[index + 1].border} ${colors[index + 1].ink}`}><span className="mr-2 font-bold">{index + 1}.</span>{item}</div>)}
          </div>
        </ColorCard>
      </div>}

      {tab === "Financial position" && <div className="space-y-3">
        <ColorCard title="Current financial position" index={2}><p className="text-sm leading-6 text-white/80">Current recorded balances, independent of the activity period. This is a partial financial position, not a complete balance sheet.</p></ColorCard>
        <div className="grid gap-3 lg:grid-cols-2">
          <Lines title="Recorded assets / receivables" rows={recordedAssetRows} total={position.recordedAssets}/>
          <Lines title="Recorded obligations" rows={[["Approved payroll payable", position.payrollPayable], ["Unapplied student fee credits", position.feeCredits], ["Student credit opening / invoice balances", position.studentCreditBalances], ["Student security held", position.security], ["Employee security payable", position.employeeSecurity], ["Supplier payables", null]]}/>
        </div>
        {data.canSetOpeningIncome && data.allTimeTotals.equityCutoffDate && !loading && <EquityCutoffEditor key={data.campusId + ":" + refresh} data={data} onSaved={() => setRefresh(n => n + 1)}/>}
        {data.canSetOpeningIncome && data.cashBalances.cashCutoffAccountId && !loading && <CashCutoffEditor key={data.campusId + ":" + refresh} data={data} onSaved={() => setRefresh(n => n + 1)}/>}
        <ColorCard title="Cash & bank — latest approved reconciliations" index={1}>
          {!data.closings.length ? <p className="mt-3 rounded-xl border border-white/10 bg-[#090d1d]/40 p-4 text-sm leading-6 text-white/75">No approved cash/bank closings. Account openings alone do not establish current cash.</p> : <ul className="mt-3 grid gap-2 sm:grid-cols-2">{data.closings.map((closing, index) => <li key={closing.name + closing.closing_date} className={`flex min-h-[76px] flex-col justify-between gap-2 rounded-xl border bg-[#090d1d]/45 p-3 ${colors[index % colors.length].border}`}><span className="text-sm text-white/80">{closing.name} · {closing.account_type} · {closing.closing_date}</span><b className={`text-lg ${colors[index % colors.length].number}`}>{money(closing.counted_amount)}</b></li>)}</ul>}
        </ColorCard>
        <ColorCard title="Balance sheet coverage" index={4}><p className="text-sm leading-6 text-white/85">The Equity card shows partner capital, starting balance equity, and retained earnings at cutoff. The full balance sheet remains partial until all opening assets and liabilities, including fixed assets and supplier payables, are recorded. Imported staff balances remain separate.</p></ColorCard>
      </div>}

      {tab === "Income & expenses" && <div className="space-y-3">
        <Lines title="Cutoff reconciliation" rows={[
          ["Posted HAZA fee and other income", data.allTimeTotals.postedIncome], [`Historical income carried at cutoff${data.allTimeTotals.historicalIncomeCutoff ? ` · ${data.allTimeTotals.historicalIncomeCutoff}` : ""}`, data.allTimeTotals.historicalIncome],
          ["Total Income card", data.allTimeTotals.income], ["Posted expenses and payroll", data.allTimeTotals.postedExpenses], ["Cutoff expense reconciliation adjustment", data.allTimeTotals.expenseAdjustment],
          ["Total Expenses card", data.allTimeTotals.expenses], ["Partner capital accounts at cutoff", data.allTimeTotals.capitalAccounts], ["Retained earnings at cutoff", data.allTimeTotals.retainedEarnings], ["Total Equity at cutoff", data.allTimeTotals.equity],
        ]}/>
        {data.canSetOpeningIncome && !loading && <CutoffEditor key={data.campusId + ":" + refresh} data={data} onSaved={() => setRefresh(n => n + 1)}/>}
        <div className="grid gap-3 lg:grid-cols-2">
          <Lines title="Cash receipts by category" rows={categories("income").length ? categories("income") : [["No posted receipts", 0]]}/>
          <Lines title="Posted expenses by category" rows={[...(categories("expense").length ? categories("expense") : [["No posted expenses", 0] as Row]), ["Salary payments (payroll register)", totals.payrollPaid]]}/>
        </div>
        <Lines title="Recorded period result" rows={[["Total cash receipts", receipts], ["Total recorded outgoings", outgoings], ["Receipts less outgoings", surplus]]}/>
        <ColorCard title="Accounting note" index={3}><p className="text-sm leading-6 text-white/85">Cash activity only, not an accrual profit-and-loss statement. Loans, capital, asset purchases, advances, transfers and depreciation need their own accounting treatment. Payroll payments are added separately: avoid recording the same salary again as an expense.</p></ColorCard>
      </div>}

      {tab === "Imported history" && <div className="space-y-3">
        <ColorCard title="Imported transaction coverage" index={5}><p className="text-sm leading-6 text-white/85">Posted historical transactions within {data.from} to {data.to}. Partial migration; these figures do not represent the whole old school ledger.</p></ColorCard>
        <div className="grid gap-3 lg:grid-cols-2">
          <Lines title={`Student statements · ${data.imported.fees.entries} entries · ${data.imported.fees.people} students`} rows={[["Historical debits", data.imported.fees.debit], ["Historical credits", data.imported.fees.credit]]}/>
          <Lines title={`Staff statements · ${data.imported.staff.entries} entries`} rows={[["Historical debits", data.imported.staff.debit], ["Historical credits", data.imported.staff.credit]]}/>
        </div>
        <ColorCard title="Imported history note" index={4}><p className="text-sm leading-6 text-white/85">Staff statements include loans and salary entries; their debit/credit totals are not income or expenses. Use each person’s Imported history tab for salary and loan breakdowns. Unposted staging is excluded.</p></ColorCard>
      </div>}
    </div>
    <ColorCard title="Data coverage" index={5}><p className="text-sm leading-6 text-white/85">{data.coverage}</p></ColorCard>
  </section>;
}
