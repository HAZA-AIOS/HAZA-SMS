"use client";
import HistoricalRecordsPanel from "./HistoricalRecordsPanel";
import SearchFirstList from "./SearchFirstList";
import { useAppDialogs } from "./AppDialogs";
import "./styles/payroll-register-tabs.css";
import { Fragment, FormEvent, useEffect, useMemo, useState, type ReactNode } from "react";
import { cn, moduleSurface } from "./ui/TailwindPrimitives";
type R = Record<string, unknown>;
export type PayrollData = {
  components: R[];
  assignments: R[];
  periods: R[];
  items: R[];
  staff: R[];
  campuses: R[];
  selectedPeriodId: string;
  scopedCampusId?: string | null;
  canConfigure: boolean;
  canManageSalaryProfiles: boolean;
  canGenerate: boolean;
  canApprove: boolean;
};
const s = (v: unknown) => String(v ?? ""),
  money = (v: unknown) =>
    new Intl.NumberFormat("en-PK", {
      style: "currency",
      currency: "PKR",
      maximumFractionDigits: 0,
    }).format(Number(v) || 0);
function ActionGlyph({name}:{name:"view"|"add"|"repay"|"edit"|"delete"}){
 const paths:Record<typeof name,ReactNode>={
  view:<><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></>,
  add:<path d="M12 5v14M5 12h14"/>,
  repay:<><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M17 14h.01M10 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0Z"/></>,
  edit:<><path d="m4 16.5-.8 3.3 3.3-.8L19 6.5 16.5 4 4 16.5Z"/><path d="m14.5 6 3.5 3.5"/></>,
  delete:<><path d="M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3"/></>
 };
 return <svg aria-hidden="true" viewBox="0 0 24 24" focusable="false">{paths[name]}</svg>;
}
export default function PayrollPanel({ data: initial }: { data: PayrollData }) {
  const dialogs = useAppDialogs();
  const [data, setData] = useState(initial),
    [tab, setTab] = useState("balance"),
    [paymentMode, setPaymentMode] = useState("single"),
    [paymentCampusId, setPaymentCampusId] = useState(initial.scopedCampusId || ""),
    [paymentPeriodId, setPaymentPeriodId] = useState(s(initial.periods.find((v)=>s(v.status)==="approved")?.id) || initial.selectedPeriodId || s(initial.periods[0]?.id)),
    [paymentSelectedIds, setPaymentSelectedIds] = useState<string[]>([]),
    [paymentAllocations, setPaymentAllocations] = useState<Record<string, string>>({}),
    [createView, setCreateView] = useState("runs"),
    [balanceStaffId, setBalanceStaffId] = useState(""),
    [advanceView, setAdvanceView] = useState<"loan" | "advance">("loan"),
    [expandedAdvanceStaff, setExpandedAdvanceStaff] = useState(""),
    [editingAdvance, setEditingAdvance] = useState<R | null>(null),
    [payingAdvance, setPayingAdvance] = useState<R | null>(null),
    [collectiveCampusId, setCollectiveCampusId] = useState(initial.scopedCampusId || ""),
    [collectiveStaffId, setCollectiveStaffId] = useState(""),
    [paymentTargetId, setPaymentTargetId] = useState(""),
    [paymentReference, setPaymentReference] = useState(""),
    [ledger, setLedger] = useState<{
      balances: R[];
      payments: R[];
      advances: R[];
      recoveries: R[];
      deductions: R[];
      accounts: R[];
    }>({ balances: [], payments: [], advances: [], recoveries: [], deductions: [], accounts: [] }),
    [message, setMessage] = useState(""),
    [ledgerError, setLedgerError] = useState(""),
    [showLegacyImport, setShowLegacyImport] = useState(false),
    [busy, setBusy] = useState(false),
    [ledgerDialog, setLedgerDialog] = useState<"payment" | "advance" | "deduction" | null>(null),
    [editingPayment, setEditingPayment] = useState<R | null>(null),
    [editingPayslip, setEditingPayslip] = useState<R | null>(null),
    [editingComponent, setEditingComponent] = useState<R | null>(null),
    [periodFields, setPeriodFields] = useState({
      periodMonth: "",
      startsOn: "",
      endsOn: "",
      payDate: "",
    }),
    [salaryStaffId, setSalaryStaffId] = useState(""),
    [salaryBaseSalary, setSalaryBaseSalary] = useState<number | null>(null),
    [salaryPayBasis, setSalaryPayBasis] = useState("monthly"),
    [editingSalary, setEditingSalary] = useState<R | null>(null),
    [viewingSalaryId, setViewingSalaryId] = useState(""),
    [selected, setSelected] = useState(
      initial.selectedPeriodId || s(initial.periods[0]?.id),
    );
  async function loadLedgers() {
    try {
      const r = await fetch("/api/payroll/ledgers?refresh=" + Date.now(), { cache: "no-store" }),
        b = await r.json();
      if (!r.ok) {
        setLedgerError(b.error ?? "The payroll balance register could not be loaded.");
        return;
      }
      setLedger(b);
      setLedgerError("");
    } catch {
      setLedgerError("The payroll balance register could not be reached. Retry after refreshing the page.");
    }
  }
  useEffect(() => {
    void loadLedgers();
  }, []);
  function makePaymentReference(employeeNumber: unknown) {
    const now = new Date(),
      staffCode = s(employeeNumber)
        .replace(/[^a-z0-9]/gi, "")
        .toUpperCase(),
      month = now
        .toLocaleString("en-US", { month: "short", timeZone: "Asia/Karachi" })
        .toUpperCase(),
      year = now.toLocaleString("en-US", {
        year: "numeric",
        timeZone: "Asia/Karachi",
      }),
      time = now
        .toLocaleTimeString("en-GB", {
          hour12: false,
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          timeZone: "Asia/Karachi",
        })
        .replace(/:/g, "");
    return `TMSPR${staffCode}${month}${year}${time}`;
  }
  function openPayment(item: R) {
    setPaymentTargetId(s(item.payroll_item_id));
    setBalanceStaffId(s(item.staff_id));
    setPaymentReference(makePaymentReference(item.employee_number));
    setTab("payments");
    setPaymentMode("single");
    setLedgerDialog("payment");
  }
  async function setPublication(action: string, itemId?: string) {
    if (!selected) return;
    setBusy(true);
    const r = await fetch("/api/payroll", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, periodId: selected, ...(itemId ? { itemId } : {}) }) });
    const b = await r.json();
    setBusy(false);
    setMessage(b.error ?? (action.startsWith("publish_") ? "Payslip publication updated." : "Payslip publication withdrawn."));
    if (r.ok) await load(selected);
  }
  async function submitCollectivePayment(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formElement=e.currentTarget,form = new FormData(formElement), allocations = paymentSelectedIds.map((payrollItemId) => ({ payrollItemId, amount: Number(paymentAllocations[payrollItemId]) }));
    if (!allocations.length) { setMessage("Select at least one outstanding payslip."); return; }
    if (allocations.some((v) => !Number.isFinite(v.amount) || v.amount <= 0)) { setMessage("Enter a payment allocation for every selected payslip."); return; }
    setBusy(true);
    const r = await fetch("/api/payroll/ledgers", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "record_collective_payment", allocations, date: s(form.get("date")), method: s(form.get("method")), financialAccountId: s(form.get("financialAccountId")), reference: s(form.get("reference")), notes: s(form.get("notes")) }) });
    const b = await r.json();
    setBusy(false);
    setMessage(b.error ?? `Collective payment of ${money(b.total)} allocated across ${b.count} payslip(s).`);
    if (r.ok) { setPaymentSelectedIds([]); setPaymentAllocations({}); formElement.reset(); await Promise.all([loadLedgers(), load()]); }
  }
  const payrollMonthOptions = useMemo(() => {
    const currentYear = new Date().getUTCFullYear();
    return Array.from({ length: 60 }, (_, index) => {
      const date = new Date(Date.UTC(currentYear - 2, index, 1)),
        value = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
      return {
        value,
        label: date.toLocaleString("en-PK", {
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        }),
      };
    });
  }, []);
  function choosePayrollMonth(periodMonth: string) {
    if (!periodMonth) {
      setPeriodFields({
        periodMonth: "",
        startsOn: "",
        endsOn: "",
        payDate: "",
      });
      return;
    }
    const [year, monthNumber] = periodMonth.split("-").map(Number),
      endsOn = new Date(Date.UTC(year, monthNumber, 0))
        .toISOString()
        .slice(0, 10),
      payDate = new Date(Date.UTC(year, monthNumber, 9))
        .toISOString()
        .slice(0, 10);
    setPeriodFields({
      periodMonth,
      startsOn: `${periodMonth}-01`,
      endsOn,
      payDate,
    });
  }
  async function load(id = selected, staffId = "") {
    const query = new URLSearchParams({ periodId: id });
    if (staffId) query.set("salaryStaffId", staffId);
    query.set("refresh", String(Date.now()));
    const r = await fetch("/api/payroll?" + query, { cache: "no-store" }),
      b = await r.json();
    if (r.ok) {
      setData(b);
      if (staffId) setSalaryBaseSalary(Number(b.selectedStaffBaseSalary) || 0);
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    const f = new FormData(e.currentTarget),
      payload = Object.fromEntries(f.entries()) as Record<string, unknown>,
      action = s(f.get("action"));
    if (["assign_salary", "update_salary"].includes(action))
      payload.components = data.components
        .map((v) => ({
          componentId: v.id,
          value: Number(f.get("component_" + s(v.id))) || 0,
        }))
        .filter((v) => v.value > 0);
    payload.isTaxable = f.get("isTaxable") === "on";
    const r = await fetch("/api/payroll", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }),
      b = await r.json();
    setBusy(false);
    setMessage(
      b.error ??
        (action === "generate"
          ? "Payroll generated for " + b.count + " staff."
          : "Saved successfully."),
    );
    if (r.ok) {
      if (action === "update_component") setEditingComponent(null);
      if (["assign_salary", "update_salary"].includes(action)) {
        setEditingSalary(null);
        setSalaryStaffId("");
        setSalaryBaseSalary(null);
        setSalaryPayBasis("monthly");
      }
      if (action === "create_period") setSelected(b.id);
      await load(action === "create_period" ? b.id : selected);
    }
  }
  function salaryComponentValues(assignment: R) {
    return Object.fromEntries(
      s(assignment.component_values)
        .split("|")
        .filter(Boolean)
        .map((entry) => {
          const separator = entry.indexOf(":");
          return [entry.slice(0, separator), entry.slice(separator + 1)];
        }),
    );
  }
  function editSalaryProfile(assignment: R) {
    setEditingSalary(assignment);
    setSalaryStaffId(s(assignment.staff_id));
    setSalaryBaseSalary(Number(assignment.base_salary) || 0);
    setSalaryPayBasis(s(assignment.pay_basis) || "monthly");
    setViewingSalaryId("");
  }
  async function archiveSalaryProfile(assignment: R) {
    if (
      !await dialogs.confirm(
        `Archive the active salary profile for ${s(assignment.first_name)} ${s(assignment.last_name)}? Historical payslips will be preserved.`,
        {title:"Archive salary profile",confirmLabel:"Archive profile"},
      )
    )
      return;
    setBusy(true);
    const response = await fetch("/api/payroll", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "archive_salary",
          assignmentId: assignment.id,
        }),
      }),
      result = await response.json();
    setBusy(false);
    setMessage(result.error ?? "Salary profile archived successfully.");
    if (response.ok) {
      if (s(editingSalary?.id) === s(assignment.id)) setEditingSalary(null);
      await load();
    }
  }
  async function submitCollective(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    let periodId = selected;
    if (!periodId) {
      const createResponse = await fetch("/api/payroll", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "create_period",
            ...periodFields,
          }),
        }),
        created = await createResponse.json();
      if (!createResponse.ok) {
        setBusy(false);
        setMessage(created.error ?? "Unable to create the payroll month.");
        return;
      }
      periodId = s(created.id);
      setSelected(periodId);
    }
    const response = await fetch("/api/payroll", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "generate",
          periodId,
          campusId: collectiveCampusId,
          staffId: collectiveStaffId,
        }),
      }),
      result = await response.json();
    setBusy(false);
    setMessage(
      result.error ??
        `Payslips created collectively for ${result.count} staff.`,
    );
    if (response.ok) await load(periodId);
  }
  async function submitLedger(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    const form = e.currentTarget,
      payload = Object.fromEntries(new FormData(form).entries());
    const r = await fetch("/api/payroll/ledgers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }),
      b = await r.json();
    setBusy(false);
    setMessage(b.error ?? "Payroll ledger saved successfully.");
    if (r.ok) {
      form.reset();
      if (payload.action === "record_payment") {
        setPaymentTargetId("");
        setPaymentReference("");
        setLedgerDialog(null);
      }
      if (payload.action === "update_payment") setEditingPayment(null);
      if (["create_advance", "create_deduction"].includes(s(payload.action))) setLedgerDialog(null);
      if (payload.action === "update_advance") setEditingAdvance(null);
      if (payload.action === "recover_advance") setPayingAdvance(null);
      await Promise.all([loadLedgers(), load()]);
    }
  }
  async function importLegacyBalance(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      payload = Object.fromEntries(new FormData(form).entries()),
      sourceGross = Number(payload.sourceGross),
      sourcePaid = Number(payload.sourcePaid),
      payable = sourceGross - sourcePaid;
    if (!Number.isFinite(payable) || payable <= 0) {
      setMessage("The source gross amount must exceed the amount already paid.");
      return;
    }
    const confirmed = await dialogs.confirm(
      `Import ${money(payable)} as an unpaid GloSIMS salary balance? The source gross was ${money(sourceGross)} and ${money(sourcePaid)} was already paid. No payment will be recorded by this import.`,
      { title: "Import GloSIMS salary balance", confirmLabel: "Import balance" },
    );
    if (!confirmed) return;
    setBusy(true);
    setMessage("");
    const r = await fetch("/api/payroll/ledgers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...payload, action: "import_legacy_balance" }),
      }),
      b = await r.json();
    setBusy(false);
    setMessage(b.error ?? `Imported GloSIMS payable balance of ${money(b.payable)}.`);
    if (r.ok) {
      form.reset();
      setShowLegacyImport(false);
      setBalanceStaffId(s(payload.staffId));
      await Promise.all([loadLedgers(), load()]);
    }
  }
  async function deletePayment(payment: R) {
    if (!window.confirm("Delete this payment and recalculate the payslip balance?")) return;
    setBusy(true);
    const r = await fetch(`/api/payroll/ledgers?id=${encodeURIComponent(s(payment.id))}`, { method: "DELETE" }), b = await r.json();
    setBusy(false); setMessage(b.error ?? "Payment deleted and balance recalculated.");
    if (r.ok) await Promise.all([loadLedgers(), load()]);
  }
  async function deleteAdvance(advance: R) {
    const confirmed = await dialogs.confirm(
      `Delete ${s(advance.title)} for ${s(advance.first_name)} ${s(advance.last_name)}? Records with repayments cannot be deleted, so their history stays intact.`,
      { title: "Delete loan or advance", confirmLabel: "Delete record" },
    );
    if (!confirmed) return;
    setBusy(true);
    const r = await fetch(`/api/payroll/ledgers?id=${encodeURIComponent(s(advance.id))}&kind=advance`, { method: "DELETE" });
    const b = await r.json();
    setBusy(false);
    setMessage(b.error ?? "Loan or advance deleted.");
    if (r.ok) await loadLedgers();
  }
  async function savePayslip(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true);
    const payload = Object.fromEntries(new FormData(e.currentTarget).entries());
    const r = await fetch("/api/payroll", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) }), b = await r.json();
    setBusy(false); setMessage(b.error ?? "Payslip updated.");
    if (r.ok) { setEditingPayslip(null); await load(); }
  }
  async function deletePayslip(item: R) {
    const confirmed = await dialogs.confirm(
      `Delete the draft payslip for ${s(item.first_name)} ${s(item.last_name)} from ${s(period?.name)}?`,
      { title: "Delete draft payslip", confirmLabel: "Delete payslip" },
    );
    if (!confirmed) return;
    setBusy(true);
    const r = await fetch("/api/payroll", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "delete_payslip", id: item.id }) }), b = await r.json();
    setBusy(false); setMessage(b.error ?? "Draft payslip deleted.");
    if (r.ok) await load();
  }
  async function toggleComponent(id: unknown) {
    setBusy(true);
    const r = await fetch("/api/payroll", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "toggle_component", id }),
      }),
      b = await r.json();
    setBusy(false);
    setMessage(b.error ?? "Salary component status updated.");
    if (r.ok) await load();
  }
  async function decide(id: unknown, decision: string) {
    setBusy(true);
    const r = await fetch("/api/payroll", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, decision }),
      }),
      b = await r.json();
    setBusy(false);
    setMessage(b.error ?? "Payroll " + decision + ".");
    if (r.ok) await load();
  }
  const totals = useMemo(
      () =>
        data.items.reduce<{ gross: number; deductions: number; net: number }>(
          (a, v) => ({
            gross: a.gross + Number(v.base_salary) + Number(v.earnings),
            deductions:
              a.deductions + Number(v.deductions) + Number(v.absence_deduction),
            net: a.net + Number(v.net_salary),
          }),
          { gross: 0, deductions: 0, net: 0 },
        ),
      [data.items],
    ),
    period = data.periods.find((v) => s(v.id) === selected),
    salaryStaff = data.staff.find((v) => s(v.id) === salaryStaffId),
    salaryCampusName = data.campuses.find((v) => s(v.id) === s(salaryStaff?.campus_id))?.name,
    profileBaseSalary =
      salaryBaseSalary ?? (Number(salaryStaff?.base_salary) || 0),
    balanceStaff = ledger.balances.find(
      (v) => s(v.staff_id) === balanceStaffId,
    ),
    staffBalanceHistory = ledger.balances.filter(
      (v) => s(v.staff_id) === balanceStaffId,
    ),
    staffAdvanceTotal = ledger.advances
      .filter((v) => s(v.staff_id) === balanceStaffId)
      .reduce((sum, v) => sum + Number(v.outstanding_amount || 0), 0),
    staffDeductionTotal = ledger.deductions
      .filter((v) => s(v.staff_id) === balanceStaffId)
      .reduce((sum, v) => sum + Number(v.outstanding_amount || 0), 0),
    staffPayableTotal = staffBalanceHistory.reduce(
      (sum, v) => sum + Number(v.payable_amount || 0),
      0,
    ),
    paymentRows = ledger.balances.filter(
      (v) =>
        Number(v.payable_amount) > 0 &&
        (!balanceStaffId || s(v.staff_id) === balanceStaffId) &&
        (!paymentTargetId || s(v.payroll_item_id) === paymentTargetId),
    ),
    paymentItem = paymentRows.find((v) => s(v.payroll_item_id) === paymentTargetId) || paymentRows[0],
    collectivePaymentRows = ledger.balances.filter((v)=>Number(v.payable_amount)>0&&(!paymentCampusId||s(v.campus_id)===paymentCampusId)&&(!paymentPeriodId||s(v.payroll_period_id)===paymentPeriodId)),
    collectivePaymentTotal = paymentSelectedIds.reduce((sum,id)=>sum+Math.max(0,Number(paymentAllocations[id])||0),0);
  const collectiveStaff = data.assignments.filter(
      (v) => (!collectiveCampusId || s(v.campus_id) === collectiveCampusId) && (!collectiveStaffId || s(v.staff_id) === collectiveStaffId),
    ),
    collectiveTotals = collectiveStaff.reduce<{
      gross: number;
      deductions: number;
      net: number;
    }>(
      (total, v) => ({
        gross:
          total.gross + (s(v.pay_basis) === "hourly" ? 0 : Number(v.base_salary || 0) + Number(v.earnings || 0)),
        deductions: total.deductions + (s(v.pay_basis) === "hourly" ? 0 : Number(v.deductions || 0)),
        net:
          total.net +
          (s(v.pay_basis) === "hourly" ? 0 : Number(v.base_salary || 0) + Number(v.earnings || 0) - Number(v.deductions || 0)),
      }),
      { gross: 0, deductions: 0, net: 0 },
    );
  const viewedSalary = data.assignments.find(
    (assignment) => s(assignment.id) === viewingSalaryId,
  );

  useEffect(() => {
    if (!editingSalary && !viewingSalaryId) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setEditingSalary(null);
        setSalaryStaffId("");
        setSalaryBaseSalary(null);
        setSalaryPayBasis("monthly");
        setViewingSalaryId("");
      }
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [editingSalary, viewingSalaryId]);
  return (
    <div className={cn("payroll-page", moduleSurface)}>
      <div className="phase-heading">
        <div>
          <h1>Salary configuration & payroll</h1>
          <p>
            Configure compensation, calculate monthly payroll and approve
            protected salary records.
          </p>
        </div>
        <span className="phase-badge complete">PKR payroll</span>
      </div>
      <section className="payroll-stats">
        {[
          ["👥", data.assignments.length, "SALARY PROFILES"],
          ["💼", data.periods.length, "PAYROLL PERIODS"],
          ["➕", money(totals.gross), "CURRENT GROSS"],
          ["➖", money(totals.deductions), "DEDUCTIONS"],
          ["💰", money(totals.net), "NET PAYROLL"],
        ].map((v) => (
          <article key={s(v[2])}>
            <span>{v[0]}</span>
            <b>{v[1]}</b>
            <small>{v[2]}</small>
          </article>
        ))}
      </section>
      <section className="payroll-workspace">
        <header>
          <nav>
            {[
              ["balance", "Balance Register"],
              ["create", "Create Payslips"],
              ["publish", "Publish Payslips"],
              ["payments", "Payslip Payments"],
              ["advances", "Loans & Advances"],
              ["deductions", "Deduction Payables"],
            ].map((v) => (
              <button
                key={v[0]}
                className={`payroll-main-tab payroll-tab-${v[0]}${tab === v[0] ? " active" : ""}`}
                onClick={() => setTab(v[0])}
              >
                {v[1]}
              </button>
            ))}
          </nav>
          {data.periods.length > 0 && (
            <select
              value={selected}
              onChange={(e) => {
                setSelected(e.target.value);
                void load(e.target.value);
              }}
            >
              {data.periods.map((v) => (
                <option key={s(v.id)} value={s(v.id)}>
                  {s(v.name)} · {s(v.status)}
                </option>
              ))}
            </select>
          )}
        </header>
        {message && <p className="payroll-message">{message}</p>}
        {tab === "create" && (
          <nav className="payroll-subtabs">
            {[
              ["runs", "Create / Manage Payslips"],
              ["profiles", "Salary profiles"],
              ["components", "Earnings & deductions"],
            ].map((v) => (
              <button
                key={v[0]}
                className={createView === v[0] ? "active" : ""}
                onClick={() => setCreateView(v[0])}
              >
                {v[1]}
              </button>
            ))}
          </nav>
        )}
        {tab === "balance" && (
          <div className="payroll-ledger">
            <header>
              <div>
                <h3>Staff payroll balance register</h3>
                <p>
                  Search or select a staff member to review salary dues and payments.
                </p>
              </div>
              <strong>{ledger.balances.filter((v) => Number(v.payable_amount) > 0).length} outstanding payslip(s)</strong>
            </header>
            <SearchFirstList label="employee balances" browseOnFocus placeholder="Search employee, ID or designation…"><div className="ledger-table payroll-balance-register">
              <div className="ledger-row balance-history-head"><span>Employee</span><span>Designation / campus</span><span>Deductions</span><span>Receivables</span><span>Payables</span><span>Action</span></div>
              {data.staff.map((staff) => {
                const staffId=s(staff.id),items=ledger.balances.filter((v)=>s(v.staff_id)===staffId),due=items.reduce((sum,v)=>sum+Math.max(0,Number(v.payable_amount)||0),0),deduction=ledger.deductions.filter((v)=>s(v.staff_id)===staffId).reduce((sum,v)=>sum+Number(v.outstanding_amount||0),0),receivable=ledger.advances.filter((v)=>s(v.staff_id)===staffId).reduce((sum,v)=>sum+Number(v.outstanding_amount||0),0);
                return <div className="ledger-row balance-history-row" key={staffId}><span><b>{s(staff.first_name)} {s(staff.last_name)}</b><small>{s(staff.employee_number)}</small></span><span>{s(staff.designation)}<small>{s(data.campuses.find((c)=>s(c.id)===s(staff.campus_id))?.name)}</small></span><b>{money(deduction)}</b><b>{money(receivable)}</b><strong>{money(due)}</strong><button type="button" className="pay-history-action" aria-label={`View balance for ${s(staff.first_name)} ${s(staff.last_name)}`} title="View balance details" onClick={()=>setBalanceStaffId(staffId)}>◉</button></div>;
              })}
            </div></SearchFirstList>
            <section><label>Imported payroll history<select aria-label="Imported payroll history" value={balanceStaffId} onChange={e=>setBalanceStaffId(e.target.value)}><option value="">Select staff member</option>{data.staff.map(r=><option key={s(r.id)} value={s(r.id)}>{s(r.employee_number)} · {s(r.first_name)} {s(r.last_name)}</option>)}</select></label>{balanceStaffId&&<HistoricalRecordsPanel kind="staff" personId={balanceStaffId}/>}</section>
            {ledgerError && <p className="payroll-message" role="alert">{ledgerError}</p>}
            {data.canConfigure && <div className="legacy-payroll-import-toggle"><button type="button" onClick={() => setShowLegacyImport((v) => !v)}>{showLegacyImport ? "Close GloSIMS import" : "Import GloSIMS salary balance"}</button></div>}
            {showLegacyImport && data.canConfigure && <form className="legacy-payroll-import" onSubmit={importLegacyBalance}>
              <h3>Import an unpaid salary balance</h3>
              <p>Enter the source gross pay and the amount already paid. HAZA records only the remaining payable; this step does not record a payment.</p>
              <label>Employee<select name="staffId" required defaultValue=""><option value="" disabled>Select an active employee</option>{data.staff.map((v) => <option key={s(v.id)} value={s(v.id)}>{s(v.employee_number)} · {s(v.first_name)} {s(v.last_name)}</option>)}</select></label>
              <label>Source payroll month<input name="sourceMonth" type="month" required defaultValue="2026-10" /></label>
              <label>Source period description<input name="sourcePeriod" required maxLength={80} placeholder="October 2026" /></label>
              <label>Source gross pay<input name="sourceGross" type="number" min="0.01" step=".01" required placeholder="50000" /></label>
              <label>Amount already paid<input name="sourcePaid" type="number" min="0" step=".01" required defaultValue="0" /></label>
              <label>GloSIMS reference<input name="sourceReference" required maxLength={100} placeholder="GLO-PAY-2026-OCT-TMS-EMP-0001" /></label>
              <label>Import note<textarea name="notes" maxLength={500} placeholder="Include the source page or any allocation note." /></label>
              <footer><button disabled={busy}>Import payable balance</button><button type="button" onClick={() => setShowLegacyImport(false)}>Cancel</button></footer>
            </form>}
            <label className="balance-staff-picker">
              <span>Identification No | Employee Name | Designation</span>
              <select
                value={balanceStaffId}
                onChange={(e) => setBalanceStaffId(e.target.value)}
              >
                <option value="">Select staff member</option>
                {Array.from(
                  new Map(
                    ledger.balances.map((v) => [s(v.staff_id), v]),
                  ).values(),
                ).map((v) => (
                  <option key={s(v.staff_id)} value={s(v.staff_id)}>
                    {s(v.employee_number)} | {s(v.first_name)} {s(v.last_name)}{" "}
                    | {s(v.designation)}
                  </option>
                ))}
              </select>
            </label>
            {balanceStaff && (
              <>
                <div className="balance-staff-summary">
                  <div>
                    <b>
                      {s(balanceStaff.first_name)} {s(balanceStaff.last_name)}
                    </b>
                    <small>
                      {s(balanceStaff.employee_number)} ·{" "}
                      {s(balanceStaff.designation)}
                    </small>
                  </div>
                  <span>
                    <small>Deduction payables</small>
                    <b>{money(staffDeductionTotal)}</b>
                  </span>
                  <span>
                    <small>Advance receivables</small>
                    <b>{money(staffAdvanceTotal)}</b>
                  </span>
                  <span>
                    <small>Salary payables</small>
                    <strong>{money(staffPayableTotal)}</strong>
                  </span>
                </div>
                <div className="ledger-table">
                  <div className="ledger-row balance-history-head">
                    <span>Payslip title</span>
                    <span>Period</span>
                    <span>Net pay</span>
                    <span>Total paid</span>
                    <span>Payable</span>
                    <span>Status</span>
                    <span>Action</span>
                  </div>
                  {staffBalanceHistory.map((v) => (
                    <div
                      className="ledger-row balance-history-row"
                      key={s(v.payroll_item_id)}
                    >
                      <span>
                        <b>{s(v.payroll_name)}</b>
                        <small>#{s(v.payroll_item_id).slice(0, 8)}</small>
                      </span>
                      <span>{s(v.period_month)}</span>
                      <b>{money(v.net_salary)}</b>
                      <b className="good">{money(v.paid_amount)}</b>
                      <strong>{money(v.payable_amount)}</strong>
                      <i
                        className={`payroll-status ${Number(v.payable_amount) <= 0 ? "paid" : "approved"}`}
                      >
                        {Number(v.payable_amount) <= 0
                          ? "Paid in full"
                          : Number(v.paid_amount) > 0
                            ? "Paid in part"
                            : "Pending"}
                      </i>
                      <button
                        className="pay-history-action"
                        type="button"
                        disabled={Number(v.payable_amount) <= 0}
                        onClick={() => openPayment(v)}
                        title="Pay this payslip"
                        aria-label={`Pay ${s(v.payroll_name)}`}
                      >
                        💳 Pay
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
        {tab === "publish" && (
          <div className="payslip-workspace payroll-publish-workspace">
            <header><div><h3>Payslip Publish Control</h3><p>Publish approved payslips to mark them available, or withdraw publication. This does not record or change a salary payment.</p></div><div className="payroll-publish-actions"><button type="button" disabled={!data.canApprove||busy||!data.items.length||period?.status!=="approved"} onClick={()=>void setPublication("publish_period")}>Publish All</button><button type="button" disabled={!data.canApprove||busy||!data.items.some(v=>Number(v.published_at)>0)} onClick={()=>void setPublication("unpublish_period")}>Unpublish All</button></div></header>
            <div className="payroll-publish-period"><b>Selected payslip title</b><span>{s(period?.name)||"No payroll period selected"}</span><i className={`payroll-status ${s(period?.status)}`}>{s(period?.status)||"Not created"}</i></div>
            {period?.status!=="approved"&&<p className="payroll-message">Approve this payroll period before publishing its payslips. Drafts remain unpublished.</p>}
            {!data.items.length?<div className="payslip-empty"><span>🧾</span><h3>Select a payslip title and load payslips</h3><p>Create payroll for the selected period to manage publication.</p></div>:<SearchFirstList label="payslips to publish" browseOnFocus placeholder="Search employee, title or publication status…"><div className="payslip-table payroll-publication-table">
              <div className="payslip-row head"><span>Sr#</span><span>Employee Name</span><span>Designation / campus</span><span>Net Pay</span><span>Status</span><span>Published by / on</span><span>Action</span></div>
              {data.items.map((v,index)=>{const isPublished=Number(v.published_at)>0;return <div className="payslip-row" key={s(v.id)}><span>{index+1}</span><span><b>{s(v.first_name)} {s(v.last_name)}</b><small>{s(v.employee_number)}</small></span><span>{s(v.designation)}<small>{s(v.campus_name)}</small></span><strong>{money(v.net_salary)}</strong><i className={`payroll-status ${isPublished?"published":"draft"}`}>{isPublished?"Published":"Unpublished"}</i><span>{isPublished?<><b>{s(v.published_by_name)||"School administrator"}</b><small>{new Intl.DateTimeFormat("en-PK",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Karachi"}).format(new Date(Number(v.published_at)))}</small></>:"—"}</span><span className="payslip-crud-actions">{isPublished?<button type="button" disabled={!data.canApprove||busy} title="Unpublish payslip" aria-label={`Unpublish payslip for ${s(v.first_name)} ${s(v.last_name)}`} onClick={()=>void setPublication("unpublish_payslip",s(v.id))}>↩</button>:<button type="button" disabled={!data.canApprove||busy||period?.status!=="approved"} title="Publish payslip" aria-label={`Publish payslip for ${s(v.first_name)} ${s(v.last_name)}`} onClick={()=>void setPublication("publish_payslip",s(v.id))}>◉</button>}</span></div>})}
            </div></SearchFirstList>}
          </div>
        )}
        {tab === "create" && createView === "runs" && (
          <div className="payroll-overview">
            <main>
              <div className="payroll-run-head">
                <div>
                  <small>SELECTED PAYROLL</small>
                  <h3>{s(period?.name) || "No payroll period yet"}</h3>
                  <p>
                    {period
                      ? s(period.starts_on) + " → " + s(period.ends_on)
                      : "Select a new payroll month below to begin."}
                  </p>
                </div>
                {period && (
                  <div>
                    {data.canApprove && (
                      <button
                        className="approve"
                        disabled={
                          busy ||
                          (period.status !== "approved" &&
                            data.items.length === 0)
                        }
                        title={
                          period.status !== "approved" &&
                          data.items.length === 0
                            ? "Generate payroll before approval"
                            : ""
                        }
                        onClick={() =>
                          decide(
                            period.id,
                            period.status === "approved"
                              ? "reopened"
                              : "approved",
                          )
                        }
                      >
                        {period.status === "approved"
                          ? "Reopen payroll"
                          : "Approve payroll"}
                      </button>
                    )}
                  </div>
                )}
              </div>
              <section className="collective-payslip-builder">
                <div className="collective-payslip-filters">
                  <label>
                    Payroll month
                    {period ? (
                      <input value={s(period.period_month)} readOnly />
                    ) : (
                      <select
                        name="periodMonth"
                        required
                        value={periodFields.periodMonth}
                        onChange={(e) => choosePayrollMonth(e.target.value)}
                      >
                        <option value="">Select payroll month</option>
                        {payrollMonthOptions.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    )}
                  </label>
                  <label>
                    Payslip title
                    <select
                      value={selected || "__new__"}
                      onChange={(e) => {
                        if (e.target.value === "__new__") {
                          setSelected("");
                          choosePayrollMonth("");
                          return;
                        }
                        setSelected(e.target.value);
                        void load(e.target.value);
                      }}
                    >
                      <option value="__new__">+ New monthly payroll</option>
                      {data.periods.map((v) => (
                        <option key={s(v.id)} value={s(v.id)}>
                          {s(v.name)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Pay date
                    <input
                      type="date"
                      value={period ? s(period.pay_date) : periodFields.payDate}
                      readOnly={!!period}
                      onChange={(e) =>
                        setPeriodFields((current) => ({
                          ...current,
                          payDate: e.target.value,
                        }))
                      }
                      required
                    />
                  </label>
                  <label>
                    Campus / employees
                    <select
                      value={collectiveCampusId}
                      onChange={(e) => setCollectiveCampusId(e.target.value)}
                    >
                      {!data.scopedCampusId && <option value="">Collective · All payroll staff (all campuses)</option>}
                      {data.campuses.map((v) => (
                        <option key={s(v.id)} value={s(v.id)}>
                          {s(v.name)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Single staff (optional)
                    <select value={collectiveStaffId} onChange={(e) => setCollectiveStaffId(e.target.value)}>
                      <option value="">All payroll staff</option>
                      {data.assignments.filter((v) => !collectiveCampusId || s(v.campus_id) === collectiveCampusId).map((v) => (
                        <option key={s(v.staff_id)} value={s(v.staff_id)}>{s(v.employee_number)} · {s(v.first_name)} {s(v.last_name)}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="collective-payslip-summary">
                  <span>
                    <small>Payroll staff</small>
                    <b>{collectiveStaff.length}</b>
                  </span>
                  <span>
                    <small>Gross pay</small>
                    <b>{money(collectiveTotals.gross)}</b>
                  </span>
                  <span>
                    <small>Deductions</small>
                    <b>{money(collectiveTotals.deductions)}</b>
                  </span>
                  <span>
                    <small>Estimated net</small>
                    <strong>{money(collectiveTotals.net)}</strong>
                  </span>
                  {data.canGenerate &&
                    (!period || period.status === "draft") && (
                      <form onSubmit={submitCollective}>
                        <button
                          disabled={
                            busy ||
                            collectiveStaff.length === 0 ||
                            (!period &&
                              (!periodFields.periodMonth ||
                                !periodFields.payDate))
                          }
                        >
                          ⚡ {collectiveStaffId ? "Create single staff payslip" : "Create payslips collectively"}
                        </button>
                      </form>
                    )}
                </div>
                <div className="collective-staff-table">
                  <div className="collective-staff-row head">
                    <span>Sr#</span>
                    <span>Employee</span>
                    <span>Campus</span>
                    <span>Rate / base salary</span>
                    <span>Earnings</span>
                    <span>Deductions</span>
                    <span>Estimated net</span>
                  </div>
                  {collectiveStaff.map((v, index) => (
                    <div className="collective-staff-row" key={s(v.staff_id)}>
                      <span>{index + 1}</span>
                      <span>
                        <b>
                          {s(v.employee_number)} | {s(v.first_name)}{" "}
                          {s(v.last_name)}
                        </b>
                        <small>{s(v.designation)}</small>
                      </span>
                      <span>{s(v.campus_name)}</span>
                      <b>{money(v.base_salary)}{s(v.pay_basis) === "hourly" ? " / hr" : ""}</b>
                      <b className="good">+{money(v.earnings)}</b>
                      <b className="bad">−{money(v.deductions)}</b>
                      <strong>
                        {s(v.pay_basis) === "hourly" ? "Attendance based" : money(
                          Number(v.base_salary || 0) +
                            Number(v.earnings || 0) -
                            Number(v.deductions || 0),
                        )}
                      </strong>
                    </div>
                  ))}
                </div>
                <p className="collective-note">
                  Monthly salaries apply absence deductions during generation. Hourly salaries are calculated from completed attendance hours; their amounts are excluded from these fixed-salary estimates.
                </p>
              </section>
              {period && data.items.length > 0 && (
                <section className="created-payslips-register">
                  <header>
                    <div>
                      <h3>Created payslips</h3>
                      <p>Review this payroll run and manage draft payslips.</p>
                    </div>
                    <span>{s(period.name)} · {s(period.status)}</span>
                  </header>
                  <SearchFirstList label="created payslips" browseOnFocus placeholder="Search employee or admission number…">
                    <div className="created-payslips-list">
                      <div className="created-payslips-row head">
                        <span>Employee</span><span>Basic salary</span><span>Earnings</span><span>Deductions</span><span>Net pay</span><span>Status</span><span>Actions</span>
                      </div>
                      {data.items.map((item) => {
                        const hasPayment = ledger.payments.some((payment) => s(payment.payroll_item_id) === s(item.id));
                        const editable = data.canConfigure && period.status === "draft" && !hasPayment;
                        return <div className="created-payslips-row" key={s(item.id)}>
                          <span><b>{s(item.first_name)} {s(item.last_name)}</b><small>{s(item.employee_number)} · {s(item.campus_name)}</small></span>
                          <b>{money(item.base_salary)}</b><b className="good">+{money(item.earnings)}</b><b className="bad">−{money(item.deductions)}</b><strong>{money(item.net_salary)}</strong><i className={`payroll-status ${s(item.status)}`}>{s(item.status)}</i>
                          <span className="payslip-crud-actions">
                            <a href={`/api/payroll/payslips/${s(item.id)}`} target="_blank" rel="noreferrer" title="View or print payslip" aria-label={`View or print payslip for ${s(item.first_name)} ${s(item.last_name)}`}>👁</a>
                            {editable && <>
                              <button type="button" title="Edit draft payslip" aria-label={`Edit payslip for ${s(item.first_name)} ${s(item.last_name)}`} onClick={() => setEditingPayslip(item)}>✎</button>
                              <button type="button" className="danger" title="Delete draft payslip" aria-label={`Delete payslip for ${s(item.first_name)} ${s(item.last_name)}`} disabled={busy} onClick={() => void deletePayslip(item)}>🗑</button>
                            </>}
                          </span>
                        </div>;
                      })}
                    </div>
                  </SearchFirstList>
                </section>
              )}
              <SearchFirstList label="records"><div className="payroll-run-list">
                {data.periods.map((v) => (
                  <article
                    key={s(v.id)}
                    className={s(v.id) === selected ? "selected" : ""}
                    onClick={() => {
                      setSelected(s(v.id));
                      void load(s(v.id));
                    }}
                  >
                    <span>📅</span>
                    <div>
                      <b>{s(v.name)}</b>
                      <small>
                        {s(v.staff_count)} staff · Pay{" "}
                        {s(v.pay_date) || "not set"}
                      </small>
                    </div>
                    <strong>
                      {money(v.net_total)}
                      <small className={"payroll-status " + s(v.status)}>
                        {s(v.status)}
                      </small>
                    </strong>
                  </article>
                ))}
              </div></SearchFirstList>
            </main>
          </div>
        )}
        {tab === "create" && createView === "profiles" && (
          <div className="salary-layout">
            {data.canManageSalaryProfiles && (
              <div
                className={
                  editingSalary
                    ? "salary-profile-modal-backdrop"
                    : "salary-profile-form-shell"
                }
                onMouseDown={(event) => {
                  if (event.target === event.currentTarget && editingSalary) {
                    setEditingSalary(null);
                    setSalaryStaffId("");
                    setSalaryBaseSalary(null);
                    setSalaryPayBasis("monthly");
                  }
                }}
              >
              <form
                className={`salary-profile-form${editingSalary ? " salary-profile-modal-form" : ""}`}
                key={s(editingSalary?.id) || "new"}
                onSubmit={submit}
                role={editingSalary ? "dialog" : undefined}
                aria-modal={editingSalary ? true : undefined}
                aria-labelledby={editingSalary ? "salary-profile-form-title" : undefined}
              >
                <div className="salary-profile-form-heading">
                  <div>
                    <h3 id={editingSalary ? "salary-profile-form-title" : undefined}>
                      {editingSalary ? "Edit salary profile" : "Assign salary"}
                    </h3>
                    {editingSalary && (
                      <p>{s(editingSalary.first_name)} {s(editingSalary.last_name)} · {s(editingSalary.employee_number)}</p>
                    )}
                  </div>
                  {editingSalary && (
                    <button
                      type="button"
                      className="salary-profile-modal-close"
                      title="Close edit salary profile"
                      aria-label="Close edit salary profile"
                      onClick={() => {
                        setEditingSalary(null);
                        setSalaryStaffId("");
                        setSalaryBaseSalary(null);
                        setSalaryPayBasis("monthly");
                      }}
                    >×</button>
                  )}
                </div>
                <input
                  type="hidden"
                  name="action"
                  value={editingSalary ? "update_salary" : "assign_salary"}
                />
                {editingSalary && (
                  <input
                    type="hidden"
                    name="assignmentId"
                    value={s(editingSalary.id)}
                  />
                )}
                <label className="salary-staff-field">
                  Staff member
                  <select
                    name="staffId"
                    required
                    disabled={!!editingSalary}
                    value={salaryStaffId}
                    onChange={(event) => {
                      const staffId = event.target.value;
                      setSalaryStaffId(staffId);
                      const staff = data.staff.find(
                        (member) => s(member.id) === staffId,
                      );
                      setSalaryBaseSalary(
                        staffId ? Number(staff?.base_salary) || 0 : null,
                      );
                    }}
                  >
                    <option value="">Select staff</option>
                    {data.staff.map((v) => (
                      <option key={s(v.id)} value={s(v.id)}>
                        {s(v.first_name)} {s(v.last_name)} ·{" "}
                        {s(v.employee_number)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="salary-campus-field">
                  Campus
                  <input value={s(editingSalary?.campus_name || salaryCampusName || "Selected staff campus")} readOnly aria-label="Staff campus" />
                </label>
                <div className="salary-base-date">
                  <label className="salary-base-field">
                    {salaryPayBasis === "hourly" ? "Hourly rate" : "Monthly salary"}
                    <input
                      name="baseSalary"
                      type="number"
                      min="1"
                      step="0.01"
                      value={salaryStaff ? profileBaseSalary : ""}
                      readOnly={!editingSalary && salaryPayBasis !== "hourly"}
                      onChange={(event) =>
                        setSalaryBaseSalary(
                          event.target.value === "" ? null : Number(event.target.value),
                        )
                      }
                      required
                      aria-describedby="profile-base-salary-help"
                    />
                    <small id="profile-base-salary-help">
                      {salaryPayBasis === "hourly"
                        ? "This amount is paid for each recorded attendance hour. Staff base salary remains unchanged."
                        : editingSalary
                          ? "Editing this amount also updates Staff → Financial Data."
                          : salaryStaff && profileBaseSalary <= 0
                            ? "Enter the basic salary in Staff → Financial Data first."
                            : "Loaded from Staff → Financial Data and locked here."}
                    </small>
                  </label>
                  <label className="salary-effective-field">
                    Effective from
                    <input
                      name="effectiveFrom"
                      type="date"
                      defaultValue={s(editingSalary?.effective_from)}
                      required
                    />
                  </label>
                </div>
                <label className="salary-method-field">
                  Payment method
                  <select
                    name="paymentMethod"
                    defaultValue={
                      s(editingSalary?.payment_method) || "bank_transfer"
                    }
                  >
                    <option value="bank_transfer">Bank transfer</option>
                    <option value="cash">Cash</option>
                    <option value="cheque">Cheque</option>
                  </select>
                </label>
                <fieldset className="salary-pay-policy">
                  <legend>Pay calculation & policy</legend>
                  <div className="salary-pay-policy-grid">
                    <label>
                      Pay basis
                      <select
                        name="payBasis"
                        value={salaryPayBasis}
                        onChange={(event) => setSalaryPayBasis(event.target.value)}
                      >
                        <option value="monthly">Monthly fixed salary</option>
                        <option value="hourly">Hourly · based on attendance</option>
                      </select>
                    </label>
                    <label>
                      Scheduled hours per day
                      <input name="hoursPerDay" type="number" min="0.25" max="24" step="0.25" defaultValue={Number(editingSalary?.hours_per_day) || 8} required />
                    </label>
                    <label className="salary-policy-check">
                      <input name="taxExempt" type="checkbox" defaultChecked={Number(editingSalary?.tax_exempt) === 1} />
                      Tax exempt
                    </label>
                    <label className="salary-policy-check">
                      <input name="loanReturnPolicy" type="checkbox" defaultChecked={Number(editingSalary?.loan_return_policy) === 1} />
                      Apply loan return policy
                    </label>
                  </div>
                  <p>Hourly payroll uses completed staff attendance hours in the selected pay period. Incomplete check-in/check-out records must be corrected before payroll can be generated.</p>
                </fieldset>
                {(["earning", "deduction", "contribution"] as const).map(
                  (type) => {
                    const components = data.components.filter(
                      (component) =>
                        Number(component.is_active) === 1 &&
                        s(component.component_type) === type,
                    );
                    if (!components.length) return null;
                    return (
                      <fieldset className="salary-component-group" key={type}>
                        <legend>
                          {type === "earning"
                            ? "Earnings & allowances"
                            : type === "deduction"
                              ? "Deductions"
                              : "Contributions"}
                        </legend>
                        <div>
                          {components.map((component) => (
                            <label key={s(component.id)}>
                              {s(component.name)}
                              <input
                                name={"component_" + s(component.id)}
                                type="number"
                                min="0"
                                step=".01"
                                placeholder={s(component.default_value)}
                                defaultValue={
                                  editingSalary
                                    ? salaryComponentValues(editingSalary)[
                                        s(component.id)
                                      ] || ""
                                    : ""
                                }
                              />
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    );
                  },
                )}
                <label className="salary-notes-field">
                  Notes
                  <textarea
                    name="notes"
                    defaultValue={s(editingSalary?.notes)}
                  />
                </label>
                <div className="salary-profile-form-actions">
                  <button
                    disabled={busy || !salaryStaff || profileBaseSalary <= 0}
                  >
                    {editingSalary
                      ? "Update salary profile"
                      : "Save salary profile"}
                  </button>
                  {editingSalary && (
                    <button
                      type="button"
                      className="salary-cancel-button"
                      onClick={() => {
                        setEditingSalary(null);
                        setSalaryStaffId("");
                        setSalaryBaseSalary(null);
                        setSalaryPayBasis("monthly");
                      }}
                    >
                      Cancel editing
                    </button>
                  )}
                </div>
              </form>
              </div>
            )}
            <SearchFirstList label="records"><section className="salary-profile-register">
              <header>
                <div>
                  <h3>Salary profiles</h3>
                  <p>Active payroll salary settings for staff members.</p>
                </div>
                <strong>{data.assignments.length} profiles</strong>
              </header>
              <div className="salary-profile-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Staff member</th>
                      <th>Campus</th>
                      <th>Pay rate</th>
                      <th>Allowances</th>
                      <th>Deductions</th>
                      <th>Estimated net</th>
                      <th>Method</th>
                      <th>Effective</th>
                      <th className="salary-actions-heading">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.assignments.map((v) => (
                      <Fragment key={s(v.id)}>
                        <tr>
                          <td>
                            <span className="salary-staff-cell">
                              <i>
                                {s(v.first_name)[0]}
                                {s(v.last_name)[0]}
                              </i>
                              <span>
                                <b>
                                  {s(v.first_name)} {s(v.last_name)}
                                </b>
                                <small>
                                  {s(v.employee_number)} · {s(v.designation)}
                                </small>
                              </span>
                            </span>
                          </td>
                          <td>{s(v.campus_name)}</td>
                          <td>{money(v.base_salary)}{s(v.pay_basis) === "hourly" ? <small className="salary-rate-unit">/ hour · attendance</small> : <small className="salary-rate-unit">/ month</small>}</td>
                          <td className="good">+ {money(v.earnings)}</td>
                          <td className="bad">− {money(v.deductions)}</td>
                          <td>
                            <strong>
                              {s(v.pay_basis) === "hourly" ? "Varies by attendance" : money(
                                Number(v.base_salary) +
                                  Number(v.earnings) -
                                  Number(v.deductions),
                              )}
                            </strong>
                            {s(v.pay_basis) === "hourly" && <small className="salary-rate-unit">rate × recorded hours</small>}
                          </td>
                          <td className="salary-method">
                            {s(v.payment_method).replace("_", " ")}
                          </td>
                          <td>{s(v.effective_from)}</td>
                          <td>
                            <div className="salary-crud-actions">
                              <button
                                type="button"
                                title="View salary profile"
                                aria-label="View salary profile"
                                onClick={() => setViewingSalaryId(s(v.id))}
                              >
                                👁
                              </button>
                              {data.canManageSalaryProfiles && (
                                <button
                                  type="button"
                                  title="Edit salary profile"
                                  aria-label="Edit salary profile"
                                  onClick={() => editSalaryProfile(v)}
                                >
                                  ✎
                                </button>
                              )}
                              {data.canManageSalaryProfiles && (
                                <button
                                  type="button"
                                  className="danger"
                                  title="Archive salary profile"
                                  aria-label="Archive salary profile"
                                  disabled={busy}
                                  onClick={() => void archiveSalaryProfile(v)}
                                >
                                  🗑
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      </Fragment>
                    ))}
                    {!data.assignments.length && (
                      <tr>
                        <td colSpan={9} className="salary-empty">
                          No active salary profiles found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section></SearchFirstList>
            {viewedSalary && (
              <div
                className="salary-profile-modal-backdrop"
                role="presentation"
                onMouseDown={(event) => {
                  if (event.target === event.currentTarget)
                    setViewingSalaryId("");
                }}
              >
                <section
                  className="salary-profile-view-dialog"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="salary-profile-view-title"
                >
                  <header>
                    <div>
                      <small>PAYROLL PROFILE</small>
                      <h2 id="salary-profile-view-title">{s(viewedSalary.first_name)} {s(viewedSalary.last_name)}</h2>
                      <p>{s(viewedSalary.employee_number)} · {s(viewedSalary.designation)} · {s(viewedSalary.campus_name)}</p>
                    </div>
                    <button
                      type="button"
                      title="Close salary profile details"
                      aria-label="Close salary profile details"
                      onClick={() => setViewingSalaryId("")}
                    >×</button>
                  </header>
                  <div className="salary-profile-view-body">
                    <div className="salary-profile-net-summary">
                      <span>{s(viewedSalary.pay_basis) === "hourly" ? "HOURLY RATE" : "NET MONTHLY SALARY"}</span>
                      <strong>{money(s(viewedSalary.pay_basis) === "hourly" ? viewedSalary.base_salary : Number(viewedSalary.base_salary) + Number(viewedSalary.earnings) - Number(viewedSalary.deductions))}{s(viewedSalary.pay_basis) === "hourly" ? " / hour" : ""}</strong>
                    </div>
                    <dl className="salary-profile-detail-grid">
                      <div><dt>Campus</dt><dd>{s(viewedSalary.campus_name)}</dd></div>
                      <div><dt>Employee number</dt><dd>{s(viewedSalary.employee_number)}</dd></div>
                      <div><dt>{s(viewedSalary.pay_basis) === "hourly" ? "Hourly rate" : "Monthly base salary"}</dt><dd>{money(viewedSalary.base_salary)}{s(viewedSalary.pay_basis) === "hourly" ? " / hour" : ""}</dd></div>
                      <div><dt>Pay basis</dt><dd>{s(viewedSalary.pay_basis) === "hourly" ? "Hourly, attendance-based" : "Monthly fixed"}</dd></div>
                      <div><dt>Scheduled hours per day</dt><dd>{Number(viewedSalary.hours_per_day || 8)} hours</dd></div>
                      <div><dt>Allowances / earnings</dt><dd>{money(viewedSalary.earnings)}</dd></div>
                      <div><dt>Deductions</dt><dd>{money(viewedSalary.deductions)}</dd></div>
                      <div><dt>Employer contributions</dt><dd>{money(viewedSalary.contributions)}</dd></div>
                      <div><dt>Tax status</dt><dd>{Number(viewedSalary.tax_exempt) === 1 ? "Tax exempt" : "Standard"}</dd></div>
                      <div><dt>Loan return policy</dt><dd>{Number(viewedSalary.loan_return_policy) === 1 ? "Applied" : "Not applied"}</dd></div>
                      <div><dt>Payment method</dt><dd>{s(viewedSalary.payment_method).replaceAll("_", " ")}</dd></div>
                      <div><dt>Effective from</dt><dd>{s(viewedSalary.effective_from)}</dd></div>
                    </dl>
                    <section className="salary-profile-notes">
                      <h3>Notes</h3>
                      <p>{s(viewedSalary.notes) || "No notes recorded for this salary profile."}</p>
                    </section>
                  </div>
                  <footer>
                    {data.canManageSalaryProfiles && (
                      <button
                        type="button"
                        className="salary-profile-view-edit"
                        title="Edit salary profile"
                        aria-label="Edit salary profile"
                        onClick={() => editSalaryProfile(viewedSalary)}
                      >✎ Edit profile</button>
                    )}
                    <button type="button" onClick={() => setViewingSalaryId("")}>Close</button>
                  </footer>
                </section>
              </div>
            )}
          </div>
        )}
        {tab === "create" && createView === "components" && (
          <div className="component-layout">
            {data.canConfigure && (
              <form className="component-form" onSubmit={submit}>
                <header>
                  <span>🧩</span>
                  <div>
                    <h3>Create salary component</h3>
                    <p>
                      Add a reusable allowance or deduction for salary profiles.
                    </p>
                  </div>
                </header>
                <input type="hidden" name="action" value="create_component" />
                <div>
                  <label>
                    Name
                    <input name="name" required />
                  </label>
                  <label>
                    Code
                    <input name="code" required />
                  </label>
                </div>
                <div>
                  <label>
                    Type
                    <select name="componentType">
                      <option value="earning">Earning / allowance</option>
                      <option value="deduction">Deduction</option>
                    </select>
                  </label>
                  <label>
                    Calculation
                    <select name="calculationType">
                      <option value="fixed">Fixed amount</option>
                      <option value="percentage">Percentage of base</option>
                    </select>
                  </label>
                </div>
                <label>
                  Default value
                  <input
                    name="defaultValue"
                    type="number"
                    min="0"
                    step=".01"
                    required
                  />
                </label>
                <label className="payroll-check">
                  <input name="isTaxable" type="checkbox" /> Taxable component
                </label>
                <button disabled={busy}>Create component</button>
              </form>
            )}
            <SearchFirstList label="records"><section className="component-register">
              <header>
                <div>
                  <h3>Configured components</h3>
                  <p>
                    Manage the values available when creating staff salary
                    profiles.
                  </p>
                </div>
                <strong>{data.components.length} total</strong>
              </header>
              <div className="component-grid">
                {data.components.length === 0 && (
                  <div className="component-empty">
                    <span>🧩</span>
                    <b>No salary components yet</b>
                    <p>
                      Create the first allowance or deduction using the form.
                    </p>
                  </div>
                )}
                {data.components.map((v) => (
                  <article
                    key={s(v.id)}
                    className={`${s(v.component_type)} ${Number(v.is_active) === 1 ? "" : "inactive"}`}
                  >
                    <span>{v.component_type === "earning" ? "➕" : "➖"}</span>
                    <div>
                      <b>{s(v.name)}</b>
                      <small>
                        {s(v.code)} · {s(v.calculation_type)} ·{" "}
                        {Number(v.is_active) === 1 ? "Active" : "Disabled"}
                      </small>
                    </div>
                    <div className="component-value">
                      <strong>
                        {v.calculation_type === "percentage"
                          ? s(v.default_value) + "%"
                          : money(v.default_value)}
                      </strong>
                      {data.canConfigure && (
                        <span className="component-actions">
                          <button
                            type="button"
                            onClick={() => setEditingComponent(v)}
                            aria-label={`Edit ${s(v.name)}`}
                          >
                            ✏️
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => toggleComponent(v.id)}
                            aria-label={`${Number(v.is_active) === 1 ? "Disable" : "Enable"} ${s(v.name)}`}
                          >
                            {Number(v.is_active) === 1 ? "⏸" : "▶"}
                          </button>
                        </span>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </section></SearchFirstList>
            {editingComponent && (
              <div
                className="payroll-modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="component-edit-title"
              >
                <form key={s(editingComponent.id)} onSubmit={submit}>
                  <header>
                    <div>
                      <h3 id="component-edit-title">Edit salary component</h3>
                      <p>Changes apply to future payroll calculations.</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingComponent(null)}
                      aria-label="Close"
                    >
                      ×
                    </button>
                  </header>
                  <input type="hidden" name="action" value="update_component" />
                  <input
                    type="hidden"
                    name="id"
                    value={s(editingComponent.id)}
                  />
                  <div>
                    <label>
                      Name
                      <input
                        name="name"
                        required
                        defaultValue={s(editingComponent.name)}
                      />
                    </label>
                    <label>
                      Code
                      <input
                        name="code"
                        required
                        defaultValue={s(editingComponent.code)}
                      />
                    </label>
                  </div>
                  <div>
                    <label>
                      Type
                      <select
                        name="componentType"
                        defaultValue={s(editingComponent.component_type)}
                      >
                        <option value="earning">Earning / allowance</option>
                        <option value="deduction">Deduction</option>
                      </select>
                    </label>
                    <label>
                      Calculation
                      <select
                        name="calculationType"
                        defaultValue={s(editingComponent.calculation_type)}
                      >
                        <option value="fixed">Fixed amount</option>
                        <option value="percentage">Percentage of base</option>
                      </select>
                    </label>
                  </div>
                  <label>
                    Default value
                    <input
                      name="defaultValue"
                      type="number"
                      min="0"
                      step=".01"
                      required
                      defaultValue={s(editingComponent.default_value)}
                    />
                  </label>
                  <label className="payroll-check">
                    <input
                      name="isTaxable"
                      type="checkbox"
                      defaultChecked={Number(editingComponent.is_taxable) === 1}
                    />{" "}
                    Taxable component
                  </label>
                  <footer>
                    <button
                      type="button"
                      onClick={() => setEditingComponent(null)}
                    >
                      Cancel
                    </button>
                    <button disabled={busy}>Save changes</button>
                  </footer>
                </form>
              </div>
            )}
          </div>
        )}
        {tab === "payments" && (
          <div className="payslip-workspace">
            <header>
              <div>
                <h3>Payslips Payment</h3>
                <p>
                  Record full or partial payments against generated payslips.
                </p>
              </div>
              {period && (
                <span className={`payroll-status ${s(period.status)}`}>
                  {s(period.status)}
                </span>
              )}
            </header>
            <nav className="payroll-subtabs payroll-payment-modes">
              <button type="button" className={paymentMode==="single"?"active":""} onClick={()=>setPaymentMode("single")}>Single Payslip Payment</button>
              <button type="button" className={paymentMode==="collective"?"active":""} onClick={()=>setPaymentMode("collective")}>Collective Payslips Payment</button>
            </nav>
            {paymentMode === "single" && (<>
            {data.items.length === 0 ? (
              <div className="payslip-empty">
                <span>🧾</span>
                <h3>No payslips generated</h3>
                <p>
                  {period?.status === "approved"
                    ? "This period was approved before payroll was generated. Reopen it, generate payroll from active salary profiles, review the results, then approve it again."
                    : "Create active staff salary profiles, then use Generate / recalculate on the Payroll runs tab."}
                </p>
                <div>
                  {period?.status === "approved" && data.canApprove && (
                    <button
                      disabled={busy}
                      onClick={async () => {
                        await decide(period.id, "reopened");
                        setTab("create");
                        setCreateView("runs");
                      }}
                    >
                      Reopen payroll and generate
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setTab("create");
                      setCreateView("runs");
                    }}
                  >
                    Go to payroll runs
                  </button>
                </div>
              </div>
            ) : (
              <SearchFirstList label="payslips" browseOnFocus placeholder="Search employee or payslip status…"><div className="payslip-table">
                <div className="payslip-row head">
                  <span>Staff member</span>
                  <span>Base</span>
                  <span>Earnings</span>
                  <span>Deductions</span>
                  <span>Absence</span>
                  <span>Net salary</span>
                  <span>Payable</span>
                  <span>Status</span>
                  <span>Actions</span>
                </div>
                {data.items.map((v) => (
                  (() => {
                    const due = ledger.balances.find((row) => s(row.payroll_item_id) === s(v.id));
                    const hasPayment = ledger.payments.some((payment) => s(payment.payroll_item_id) === s(v.id));
                    const editable = data.canConfigure && period?.status === "draft" && !hasPayment;
                    return (
                  <div className="payslip-row" key={s(v.id)}>
                    <span>
                      <b>
                        {s(v.first_name)} {s(v.last_name)}
                      </b>
                      <small>
                        {s(v.employee_number)} · {s(v.campus_name)}
                      </small>
                    </span>
                    <b>{money(v.base_salary)}</b>
                    <b className="good">+{money(v.earnings)}</b>
                    <b className="bad">−{money(v.deductions)}</b>
                    <b className="bad">−{money(v.absence_deduction)}</b>
                    <strong>{money(v.net_salary)}</strong>
                    <strong>{money(due?.payable_amount ?? 0)}</strong>
                    <i className={"payroll-status " + s(v.status)}>
                      {s(v.status)}
                    </i>
                    <span className="payslip-crud-actions">
                      <a href={`/api/payroll/payslips/${s(v.id)}`} target="_blank" rel="noreferrer" title="View or print payslip" aria-label={`View or print payslip for ${s(v.first_name)} ${s(v.last_name)}`}>👁</a>
                      {editable && <>
                        <button type="button" title="Edit draft payslip" aria-label={`Edit payslip for ${s(v.first_name)} ${s(v.last_name)}`} onClick={() => setEditingPayslip(v)}>✎</button>
                        <button type="button" className="danger" title="Delete draft payslip" aria-label={`Delete payslip for ${s(v.first_name)} ${s(v.last_name)}`} onClick={() => void deletePayslip(v)}>🗑</button>
                      </>}
                      {Number(due?.payable_amount) > 0 && <button type="button" title={`Pay ${money(due?.payable_amount)}`} aria-label={`Pay ${money(due?.payable_amount)} for ${s(v.first_name)} ${s(v.last_name)}`} onClick={() => openPayment(due!)}>💳</button>}
                    </span>
                  </div>
                    );
                  })()
                ))}
              </div></SearchFirstList>
            )}
            <section className="payment-register">
              <header>
                <h3>
                  Outstanding payments
                </h3>
                <strong>{money(ledger.balances.reduce((sum, row) => sum + Math.max(0, Number(row.payable_amount) || 0), 0))} due across {ledger.balances.filter((row) => Number(row.payable_amount) > 0).length} payslip(s)</strong>
              </header>
              {ledgerError && <p className="payroll-message" role="alert">{ledgerError}</p>}
              <SearchFirstList label="outstanding payslips" browseOnFocus placeholder="Search employee, period or reference…"><div className="outstanding-payslip-list">
                {ledger.balances.filter((v) => Number(v.payable_amount) > 0).map((v) => <article key={s(v.payroll_item_id)}>
                  <span><b>{s(v.first_name)} {s(v.last_name)}</b><small>{s(v.employee_number)} · {s(v.payroll_name)}{s(v.source_period) ? ` · GloSIMS period: ${s(v.source_period)}` : ""}{s(v.source_reference) ? ` · Ref: ${s(v.source_reference)}` : ""}</small></span>
                  <span className="payroll-due-breakdown"><small>{s(v.source_period) ? `GloSIMS gross ${money(v.source_gross_amount)}` : `Payslip net ${money(v.net_salary)}`}</small><small>{s(v.source_period) ? `Paid in GloSIMS ${money(v.source_paid_amount)}` : `Paid in HAZA ${money(v.paid_amount)}`}</small><small>Outstanding now</small></span>
                  <strong>{money(v.payable_amount)}</strong>
                  <button type="button" disabled={!data.canConfigure} aria-label={`Pay ${s(v.first_name)} ${s(v.last_name)} payslip`} title="Pay this payslip" onClick={() => openPayment(v)}>💳</button>
                </article>)}
                {ledger.balances.every((v) => Number(v.payable_amount) <= 0) && <p>No outstanding salary payments are recorded.</p>}
              </div></SearchFirstList>
              <div className="payment-history-register">
                <h3>Recorded payments</h3>
                <label className="payment-history-staff">Filter payment history by employee<select value={balanceStaffId} onChange={(e) => setBalanceStaffId(e.target.value)}><option value="">All staff</option>{data.staff.map((v) => <option key={s(v.id)} value={s(v.id)}>{s(v.employee_number)} · {s(v.first_name)} {s(v.last_name)}</option>)}</select></label>
                {ledger.payments.filter((v) => !balanceStaffId || s(v.staff_id) === balanceStaffId).map((v) => <article key={s(v.id)}>
                  <span><b>{s(v.payroll_name)}</b><small>{s(v.payment_date)} · {s(v.reference_no) || "No reference"}</small></span>
                  <strong>{money(v.amount)}</strong>
                  <button type="button" aria-label="Edit payment" title="Edit payment" onClick={() => setEditingPayment(v)}>✎</button>
                  <button type="button" className="danger" aria-label="Delete payment" title="Delete payment" onClick={() => void deletePayment(v)}>🗑</button>
                </article>)}
              </div>
            </section>
            </>)}
            {paymentMode === "collective" && <section className="collective-payroll-payment">
              <header><div><h3>Collective payslips payment</h3><p>Select multiple staff payslips and distribute a partial or full payment across the selected rows.</p></div><strong>{paymentSelectedIds.length} selected · {money(collectivePaymentTotal)}</strong></header>
              <div className="collective-payment-filters"><label>Campus<select value={paymentCampusId} onChange={(e)=>{setPaymentCampusId(e.target.value);setPaymentSelectedIds([])}}>{!data.scopedCampusId && <option value="">All campuses</option>}{data.campuses.map((v)=><option key={s(v.id)} value={s(v.id)}>{s(v.name)}</option>)}</select></label><label>Payslip title<select value={paymentPeriodId} onChange={(e)=>{setPaymentPeriodId(e.target.value);setPaymentSelectedIds([])}}><option value="">All approved payslips</option>{data.periods.filter((v)=>s(v.status)==="approved").map((v)=><option key={s(v.id)} value={s(v.id)}>{s(v.name)}</option>)}</select></label></div>
              {ledgerError&&<p className="payroll-message" role="alert">{ledgerError}</p>}
              <SearchFirstList label="outstanding payslips for collective payment" browseOnFocus placeholder="Search employee, payslip or campus…"><div className="collective-payment-table">
              <div className="collective-payment-row head"><span><input aria-label="Select all matching outstanding payslips" type="checkbox" checked={collectivePaymentRows.length>0&&collectivePaymentRows.every((v)=>paymentSelectedIds.includes(s(v.payroll_item_id)))} onChange={(e)=>{if(e.target.checked){setPaymentSelectedIds((ids)=>Array.from(new Set([...ids,...collectivePaymentRows.map(v=>s(v.payroll_item_id))])));setPaymentAllocations((values)=>({...values,...Object.fromEntries(collectivePaymentRows.map(v=>[s(v.payroll_item_id),String(v.payable_amount)]))}))}else{const remove=new Set(collectivePaymentRows.map(v=>s(v.payroll_item_id)));setPaymentSelectedIds((ids)=>ids.filter(id=>!remove.has(id)))}}}/></span><span>Employee / ID</span><span>Designation</span><span>Payslip title</span><span>Gross pay</span><span>Deduction</span><span>Net pay</span><span>Payable</span><span>Payment amount</span></div>
                {collectivePaymentRows.map((v)=>{const id=s(v.payroll_item_id),isSelected=paymentSelectedIds.includes(id),deduction=Number(v.deductions||0)+Number(v.absence_deduction||0);return <div className="collective-payment-row" key={id}><span><input type="checkbox" aria-label={`Select ${s(v.first_name)} ${s(v.last_name)} payslip`} checked={isSelected} onChange={(e)=>{setPaymentSelectedIds((ids)=>e.target.checked?[...ids,id]:ids.filter(x=>x!==id));setPaymentAllocations((values)=>({...values,[id]:values[id]||String(v.payable_amount)}))}}/></span><span><b>{s(v.first_name)} {s(v.last_name)}</b><small>{s(v.employee_number)}</small></span><span>{s(v.designation)}</span><span>{s(v.payroll_name)}<small>{s(v.period_month)}</small></span><b>{money(Number(v.base_salary)+Number(v.earnings))}</b><b>{money(deduction)}</b><b>{money(v.net_salary)}</b><strong>{money(v.payable_amount)}</strong><input aria-label={`Payment amount for ${s(v.first_name)} ${s(v.last_name)}`} type="number" min=".01" max={Number(v.payable_amount)} step=".01" value={paymentAllocations[id]??String(v.payable_amount)} disabled={!isSelected} onChange={(e)=>setPaymentAllocations((values)=>({...values,[id]:e.target.value}))}/></div>})}
                {!collectivePaymentRows.length&&<p className="collective-payment-empty">No outstanding approved payslips match these filters.</p>}
              </div></SearchFirstList>
              <form className="collective-payment-form" onSubmit={submitCollectivePayment}><label>Payment date<input name="date" type="date" defaultValue={new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Karachi"}).format(new Date())} required/></label><label>Cash / bank account<select name="financialAccountId" required defaultValue=""><option value="" disabled>Select account</option>{ledger.accounts.map((account)=><option key={s(account.id)} value={s(account.id)}>{s(account.name)} · {s(account.account_type)}</option>)}</select></label><label>Payment method<select name="method"><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="cheque">Cheque</option></select></label><label>Reference number<input name="reference" placeholder="Optional bank or receipt reference"/></label><label>Description<textarea name="notes" placeholder="Optional collective payment note"/></label><div className="collective-payment-total"><span>Selected amount</span><strong>{money(collectivePaymentTotal)}</strong></div><button type="submit" disabled={busy||!data.canConfigure||!paymentSelectedIds.length||collectivePaymentTotal<=0||!ledger.accounts.length}>Record collective payment</button></form>
            </section>}
          </div>
        )}
        {tab === "advances" && (
          <div className="loan-advance-workspace">
            <header className="loan-advance-heading"><div><h2>Loans &amp; Advances</h2><p>Track employee balances and record recoveries.</p></div><button type="button" disabled={!data.canConfigure} onClick={() => setLedgerDialog("advance")}>＋ New {advanceView === "loan" ? "Loan" : "Advance"}</button></header>
            <nav className="loan-advance-tabs" aria-label="Loan or advance register">
              <button type="button" className={advanceView === "loan" ? "active" : ""} onClick={() => {setAdvanceView("loan");setExpandedAdvanceStaff("");}}>♟ Loan</button>
              <button type="button" className={advanceView === "advance" ? "active" : ""} onClick={() => {setAdvanceView("advance");setExpandedAdvanceStaff("");}}>▣ Advance</button>
            </nav>
            {ledgerDialog === "advance" && <div className="payroll-modal loan-advance-modal" role="dialog" aria-modal="true" aria-labelledby="loan-advance-title"><form onSubmit={submitLedger}>
              <header><div><h2 id="loan-advance-title">New {advanceView === "loan" ? "Loan" : "Salary Advance"}</h2><p>Enter the employee and amount details.</p></div><button type="button" aria-label="Close dialog" title="Close" onClick={() => setLedgerDialog(null)}>×</button></header>
              <div className="loan-advance-modal-body">
                <input type="hidden" name="action" value="create_advance" />
                <input type="hidden" name="instrumentType" value={advanceView} />
                <label>Staff member<select name="staffId" required defaultValue={balanceStaffId}><option value="" disabled>Select an active employee</option>{data.staff.map((v) => <option key={s(v.id)} value={s(v.id)}>{s(v.first_name)} {s(v.last_name)} · {s(v.employee_number)}</option>)}</select></label>
                <label>Title<input name="title" defaultValue={advanceView === "loan" ? "Staff loan" : "Salary advance"} required /></label>
                <div className="loan-advance-form-grid"><label>Amount (PKR)<input name="amount" type="number" min="1" step=".01" required /></label><label>Monthly installment (PKR)<input name="installment" type="number" min="0" step=".01" /></label></div>
                <label>Issue date<input name="date" type="date" required /></label>
                <label>Notes<textarea name="notes" /></label>
              </div>
              <footer><button type="button" className="secondary" onClick={() => setLedgerDialog(null)}>Cancel</button><button type="submit" disabled={busy||!data.canConfigure}>Save {advanceView === "loan" ? "Loan" : "Advance"}</button></footer>
            </form></div>}
            {editingAdvance && <div className="payroll-modal loan-advance-modal" role="dialog" aria-modal="true" aria-labelledby="edit-loan-advance-title"><form onSubmit={submitLedger}>
              <header><div><h2 id="edit-loan-advance-title">Edit {s(editingAdvance.instrument_type)==="loan"?"Loan":"Advance"}</h2><p>Update the record. Prior repayments remain in its history.</p></div><button type="button" aria-label="Close dialog" title="Close" onClick={()=>setEditingAdvance(null)}>×</button></header>
              <div className="loan-advance-modal-body"><input type="hidden" name="action" value="update_advance"/><input type="hidden" name="id" value={s(editingAdvance.id)}/><label>Employee<input value={`${s(editingAdvance.first_name)} ${s(editingAdvance.last_name)} · ${s(editingAdvance.employee_number)}`} readOnly/></label><label>Title<input name="title" defaultValue={s(editingAdvance.title)} required/></label><div className="loan-advance-form-grid"><label>Principal amount (PKR)<input name="amount" type="number" min="1" step=".01" defaultValue={Number(editingAdvance.principal_amount)} required/></label><label>Monthly installment (PKR)<input name="installment" type="number" min="0" step=".01" defaultValue={Number(editingAdvance.installment_amount)} /></label></div><label>Issue date<input name="date" type="date" defaultValue={s(editingAdvance.issued_on)} required/></label><label>Notes<textarea name="notes" defaultValue={s(editingAdvance.notes)}/></label></div>
              <footer><button type="button" className="secondary" onClick={()=>setEditingAdvance(null)}>Cancel</button><button type="submit" disabled={busy||!data.canConfigure}>Save changes</button></footer>
            </form></div>}
            {payingAdvance && <div className="payroll-modal loan-advance-modal" role="dialog" aria-modal="true" aria-labelledby="pay-loan-advance-title"><form onSubmit={submitLedger}>
              <header><div><h2 id="pay-loan-advance-title">Record repayment</h2><p>{s(payingAdvance.first_name)} {s(payingAdvance.last_name)} · Outstanding {money(payingAdvance.outstanding_amount)}</p></div><button type="button" aria-label="Close dialog" title="Close" onClick={()=>setPayingAdvance(null)}>×</button></header>
              <div className="loan-advance-modal-body"><input type="hidden" name="action" value="recover_advance"/><input type="hidden" name="id" value={s(payingAdvance.id)}/><label>Payment date<input name="date" type="date" defaultValue={new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Karachi"}).format(new Date())} required/></label><label>Amount received (PKR)<input name="amount" type="number" min=".01" max={Number(payingAdvance.outstanding_amount)} step=".01" required/></label><label>Cash / bank account<select name="financialAccountId" required defaultValue=""><option value="" disabled>Select account</option>{ledger.accounts.map(account=><option key={s(account.id)} value={s(account.id)}>{s(account.name)} · {s(account.account_type)}</option>)}</select></label><label>Notes<input name="notes" placeholder="Optional receipt or payment note"/></label></div>
              <footer><button type="button" className="secondary" onClick={()=>setPayingAdvance(null)}>Cancel</button><button type="submit" disabled={busy||!data.canConfigure}>Record repayment</button></footer>
            </form></div>}
            {ledgerError&&<p className="payroll-message" role="alert">{ledgerError}</p>}
            <SearchFirstList label={`${advanceView} register`} initialBrowse placeholder="Search by employee name, ID, department or designation…">
              <section className="loan-advance-register">
                <div className="loan-advance-table-scroll"><div className="loan-advance-table-row head"><span></span><span>Sr No</span><span>Identification No</span><span>Employee Name</span><span>Father Name</span><span>Department</span><span>Designation</span><span>Total Receivables</span><span>Action</span></div>
                  {data.staff.map((staff,index)=>{const rows=ledger.advances.filter((v)=>s(v.staff_id)===s(staff.id)&&s(v.instrument_type||"advance")===advanceView),total=rows.reduce((sum,v)=>sum+Number(v.outstanding_amount||0),0),opened=expandedAdvanceStaff===s(staff.id);return <Fragment key={s(staff.id)}><div className={`loan-advance-table-row${opened?" expanded":""}`}><button type="button" className="loan-advance-expand" aria-label={`${opened?"Collapse":"Expand"} ${s(staff.first_name)} ${s(staff.last_name)}`} aria-expanded={opened} onClick={()=>setExpandedAdvanceStaff(opened?"":s(staff.id))}>{opened?"−":"＋"}</button><span>{index+1}</span><span>{s(staff.employee_number)}</span><b>{s(staff.first_name)} {s(staff.last_name)}</b><span>{s(staff.father_name)||"—"}</span><span>{s(staff.department)||"—"}</span><span>{s(staff.designation)||"—"}</span><strong>{money(total)}</strong><div className="loan-advance-row-actions"><button type="button" className="view" title="View loan or advance details" aria-label={`View loans and advances for ${s(staff.first_name)} ${s(staff.last_name)}`} aria-expanded={opened} onClick={()=>setExpandedAdvanceStaff(opened?"":s(staff.id))}><ActionGlyph name="view"/></button><button type="button" className="add" title={`Add ${advanceView}`} aria-label={`Add ${advanceView} for ${s(staff.first_name)} ${s(staff.last_name)}`} disabled={!data.canConfigure} onClick={()=>{setBalanceStaffId(s(staff.id));setLedgerDialog("advance");}}><ActionGlyph name="add"/></button>{rows.map((v,recordIndex)=><Fragment key={s(v.id)}>{Number(v.outstanding_amount)>0&&<button type="button" className="repay" disabled={!data.canConfigure} title={`Record repayment for ${s(v.title)}`} aria-label={`Repay ${s(v.title)} for ${s(staff.first_name)} ${s(staff.last_name)}`} onClick={()=>setPayingAdvance(v)}><ActionGlyph name="repay"/></button>}<button type="button" className="edit" disabled={!data.canConfigure} title={`Edit ${s(v.title)}`} aria-label={`Edit ${s(v.title)} for ${s(staff.first_name)} ${s(staff.last_name)}`} onClick={()=>setEditingAdvance(v)}><ActionGlyph name="edit"/></button><button type="button" className="delete" disabled={!data.canConfigure} title={`Delete ${s(v.title)}`} aria-label={`Delete ${s(v.title)} for ${s(staff.first_name)} ${s(staff.last_name)}`} onClick={()=>void deleteAdvance(v)}><ActionGlyph name="delete"/></button></Fragment>)}</div></div>
                    {opened&&<div className="loan-advance-details">{rows.length?rows.map((v)=>{const payments=ledger.recoveries.filter((r)=>s(r.advance_id)===s(v.id));return <article key={s(v.id)}><div><b>{s(v.title)}</b><small>{s(v.issued_on)} · {s(v.status)}</small></div><span><small>Original amount</small><b>{money(v.principal_amount)}</b></span><span><small>Outstanding</small><strong>{money(v.outstanding_amount)}</strong></span><span><small>Monthly installment</small><b>{money(v.installment_amount)}</b></span>{payments.length>0&&<div className="loan-advance-payment-history"><b>Repayment history</b>{payments.map(p=><div key={s(p.id)}><span>{s(p.recovered_on)}</span><strong>{money(p.amount)}</strong><small>{s(p.financial_account_name)||"Account not assigned"}</small></div>)}</div>}</article>}):<p>No {advanceView} records for this employee.</p>}</div>}
                  </Fragment>})}
                </div>
              </section>
            </SearchFirstList>
          </div>
        )}
        {tab === "deductions" && (
          <div className="ledger-layout">
            <section className="payroll-staff-gate"><label>Select or search staff<select value={balanceStaffId} onChange={(e) => setBalanceStaffId(e.target.value)}><option value="">Select staff</option>{data.staff.map((v) => <option key={s(v.id)} value={s(v.id)}>{s(v.employee_number)} · {s(v.first_name)} {s(v.last_name)}</option>)}</select></label><button type="button" disabled={!balanceStaffId} onClick={() => setLedgerDialog("deduction")}>+ New deduction payable</button></section>
            {!balanceStaffId && <div className="payroll-selection-empty"><b>No staff selected</b><span>Choose a staff member to view or manage deduction payables.</span></div>}
            {ledgerDialog === "deduction" && <div className="payroll-modal" role="dialog" aria-modal="true"><form onSubmit={submitLedger}>
              <h3>New deduction payable</h3>
              <input type="hidden" name="action" value="create_deduction" />
              <input type="hidden" name="staffId" value={balanceStaffId} />
              <label>
                Staff member
                <select value={balanceStaffId} disabled>
                  <option value="">Select staff</option>
                  {data.staff.map((v) => (
                    <option key={s(v.id)} value={s(v.id)}>
                      {s(v.first_name)} {s(v.last_name)} ·{" "}
                      {s(v.employee_number)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Deduction title
                <input
                  name="title"
                  placeholder="e.g. Opening balance or damage recovery"
                  required
                />
              </label>
              <div>
                <label>
                  Amount
                  <input
                    name="amount"
                    type="number"
                    min="1"
                    step=".01"
                    required
                  />
                </label>
                <label>
                  Opening date
                  <input name="date" type="date" required />
                </label>
              </div>
              <label>
                Notes
                <textarea name="notes" />
              </label>
              <button disabled={busy}>Save deduction payable</button>
              <button type="button" onClick={() => setLedgerDialog(null)}>Cancel</button>
            </form></div>}
            <SearchFirstList label="records"><section className="ledger-cards">
              <header>
                <h3>Deduction payable register</h3>
                <strong>{ledger.deductions.length}</strong>
              </header>
              {ledger.deductions.filter((v) => !!balanceStaffId && s(v.staff_id) === balanceStaffId).map((v) => (
                <article key={s(v.id)}>
                  <div>
                    <b>
                      {s(v.first_name)} {s(v.last_name)}
                    </b>
                    <small>
                      {s(v.employee_number)} · {s(v.title)}
                    </small>
                  </div>
                  <span>
                    <small>Original</small>
                    <b>{money(v.original_amount)}</b>
                  </span>
                  <span>
                    <small>Payable</small>
                    <strong>{money(v.outstanding_amount)}</strong>
                  </span>
                  <i className={`payroll-status ${s(v.status)}`}>
                    {s(v.status)}
                  </i>
                  {Number(v.outstanding_amount) > 0 && (
                    <form className="ledger-action" onSubmit={submitLedger}>
                      <input
                        type="hidden"
                        name="action"
                        value="pay_deduction"
                      />
                      <input type="hidden" name="id" value={s(v.id)} />
                      <input name="date" type="date" required />
                      <input
                        name="amount"
                        type="number"
                        min="1"
                        max={Number(v.outstanding_amount)}
                        step=".01"
                        placeholder="Payment"
                        required
                      />
                      <button disabled={busy}>Record</button>
                    </form>
                  )}
                </article>
              ))}
            </section></SearchFirstList>
          </div>
        )}
        {ledgerDialog === "payment" && paymentItem && <div className="payroll-modal" role="dialog" aria-modal="true"><form onSubmit={submitLedger}>
          <header><div><h3>Create single staff payment</h3><p>{s(paymentItem.first_name)} {s(paymentItem.last_name)} · {s(paymentItem.payroll_name)}</p></div><button type="button" aria-label="Close" onClick={() => { setLedgerDialog(null); setPaymentTargetId(""); }}>×</button></header>
          <input type="hidden" name="action" value="record_payment"/><input type="hidden" name="payrollItemId" value={s(paymentItem.payroll_item_id)}/>
          <label>Payslip<select value={s(paymentItem.payroll_item_id)} disabled><option>{s(paymentItem.payroll_name)} · Due {money(paymentItem.payable_amount)}</option></select></label>
          <label>Payment date<input name="date" type="date" defaultValue={new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Karachi"}).format(new Date())} required/></label>
          <label>Cash / bank account<select name="financialAccountId" required defaultValue=""><option value="" disabled>Select account</option>{ledger.accounts.map((account)=><option key={s(account.id)} value={s(account.id)}>{s(account.name)} · {s(account.account_type)}</option>)}</select></label>
          <label>Payment method<select name="method"><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="cheque">Cheque</option></select></label>
          <label>Auto-generated reference<input name="reference" value={paymentReference || makePaymentReference(paymentItem.employee_number)} readOnly title="Reference is generated automatically"/></label>
          <label>Amount<input name="amount" type="number" min="1" max={Number(paymentItem.payable_amount)} step=".01" defaultValue={Number(paymentItem.payable_amount)} required/></label>
          <label>Notes<textarea name="notes"/></label>
          <footer><button disabled={busy}>Record payment</button><button type="button" onClick={() => { setLedgerDialog(null); setPaymentTargetId(""); }}>Cancel</button></footer>
        </form></div>}
        {editingPayment && <div className="payroll-modal" role="dialog" aria-modal="true"><form onSubmit={submitLedger}>
          <h3>Edit recorded payment</h3><input type="hidden" name="action" value="update_payment"/><input type="hidden" name="id" value={s(editingPayment.id)}/>
          <label>Payment date<input name="date" type="date" defaultValue={s(editingPayment.payment_date)} required/></label>
          <label>Cash / bank account<select name="financialAccountId" required defaultValue={s(editingPayment.financial_account_id)}><option value="" disabled>Select account</option>{ledger.accounts.map((account)=><option key={s(account.id)} value={s(account.id)}>{s(account.name)} · {s(account.account_type)}</option>)}</select></label>
          <label>Method<select name="method" defaultValue={s(editingPayment.payment_method)}><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="cheque">Cheque</option></select></label>
          <label>Reference<input name="reference" defaultValue={s(editingPayment.reference_no)}/></label>
          <label>Amount<input name="amount" type="number" min="1" step=".01" defaultValue={Number(editingPayment.amount)} required/></label>
          <label>Notes<textarea name="notes" defaultValue={s(editingPayment.notes)}/></label>
          <button disabled={busy}>Save changes</button><button type="button" onClick={() => setEditingPayment(null)}>Cancel</button>
        </form></div>}
        {editingPayslip && <div className="payroll-modal" role="dialog" aria-modal="true"><form onSubmit={savePayslip}>
          <h3>Edit draft payslip</h3><input type="hidden" name="action" value="update_payslip"/><input type="hidden" name="id" value={s(editingPayslip.id)}/>
          <label>Basic salary<input name="baseSalary" type="number" min="0" step=".01" defaultValue={Number(editingPayslip.base_salary)} required/></label>
          <label>Earnings<input name="earnings" type="number" min="0" step=".01" defaultValue={Number(editingPayslip.earnings)} required/></label>
          <label>Deductions<input name="deductions" type="number" min="0" step=".01" defaultValue={Number(editingPayslip.deductions)} required/></label>
          <label>Absence deduction<input name="absenceDeduction" type="number" min="0" step=".01" defaultValue={Number(editingPayslip.absence_deduction)} required/></label>
          <button disabled={busy}>Save changes</button><button type="button" onClick={() => setEditingPayslip(null)}>Cancel</button>
        </form></div>}
      </section>
    </div>
  );
}
