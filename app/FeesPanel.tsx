"use client";
import SearchFirstList from "./SearchFirstList";
import StandardFeeStructures from "./StandardFeeStructures";
import {useAppDialogs} from "./AppDialogs";
import { FormEvent, useEffect, useState } from "react";
import { cn, moduleSurface } from "./ui/TailwindPrimitives";
import VoucherStudentSearch from "./VoucherStudentSearch";
import FeeEnhancementsPanel from "./FeeEnhancementsPanel";
import FeeCollectionSearchPanel from "./FeeCollectionSearchPanel";
import FeeCorrectionsPanel from "./FeeCorrectionsPanel";
import FeeReconciliationPanel from "./FeeReconciliationPanel";
import PartnershipAccountsPanel from "./PartnershipAccountsPanel";
import ImportedLedgerManager from "./ImportedLedgerManager";
const BALANCE_PAGE_SIZE = 50;

type Row = Record<string, unknown> & { id: string; name?: string };
type FeeEntity =
  | "category"
  | "structure"
  | "item"
  | "assignment"
  | "late_rule"
  | "expense_category"
  | "income_category"
  | "expense"
  | "income"
  | "account"
  | "invoice";
type Editing = { entity: FeeEntity; row: Row };
type LedgerData = {
  student: Row;
  summary: {
    billed: number;
    paid: number;
    discount: number;
    fine: number;
    balance: number;
  } | null;
  invoices: Row[];
  payments: Row[];
  historicalEntries: Row[];
};
type Data = {
  campusId: string;
  campuses: Row[];
  categories: Row[];
  structures: Row[];
  items: Row[];
  assignments: Row[];
  students: Row[];
  academicYears: Row[];
  classes: Row[];
  invoices: Row[];
  payments: Row[];
  lateFeeRules: Row[];
  lateFeeApplications: Row[];
  expenseCategories: Row[];
  incomeCategories: Row[];
  expenses: Row[];
  incomeEntries: Row[];
  financialTotals: {
    fee_collected: number;
    other_income: number;
    total_expenses: number;
    outstanding_balance: number;
    unallocated_expense_count: number;
    unallocated_expense_amount: number;
    unallocated_payroll_count: number;
    unallocated_payroll_amount: number;
  } | null;
  report: Row[];
  financialAccounts: Row[];
  approvalRequests: Row[];
  accountSummaries: Row[];
  balanceRegister: Row[];
  reportFrom: string;
  reportTo: string;
  canManage: boolean;
  canCopyMainStructures?: boolean;
  canAssign: boolean;
  canInvoice: boolean;
  canCollect: boolean;
  canLateFees: boolean;
  canManageExpenses: boolean;
  canViewReports: boolean;
  canManageAccounts: boolean;
  canApproveFinance: boolean;
  canExportFinance: boolean;
  canViewFinancial: boolean;
  canPrint: boolean;
};
const empty: Data = {
  campusId: "",
  campuses: [],
  categories: [],
  structures: [],
  items: [],
  assignments: [],
  students: [],
  academicYears: [],
  classes: [],
  invoices: [],
  payments: [],
  lateFeeRules: [],
  lateFeeApplications: [],
  expenseCategories: [],
  incomeCategories: [],
  expenses: [],
  incomeEntries: [],
  financialTotals: null,
  report: [],
  financialAccounts: [],
  approvalRequests: [],
  accountSummaries: [],
  balanceRegister: [],
  reportFrom: "",
  reportTo: "",
  canManage: false,
  canAssign: false,
  canInvoice: false,
  canCollect: false,
  canLateFees: false,
  canManageExpenses: false,
  canViewReports: false,
  canManageAccounts: false,
  canApproveFinance: false,
  canExportFinance: false,
  canViewFinancial: false,
  canPrint: false,
};
const money = (v: unknown) => `PKR ${Number(v || 0).toLocaleString()}`;
const billingMonthLabel = (value: unknown) => {
  const raw = String(value || "");
  if (!/^\d{4}-\d{2}$/.test(raw)) return raw;
  return new Intl.DateTimeFormat("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${raw}-01T00:00:00Z`));
};
const billingMonthOptions = (
  startValue: unknown,
  endValue: unknown,
  fallback: string,
) => {
  const start = /^\d{4}-\d{2}/.test(String(startValue || ""))
    ? String(startValue).slice(0, 7)
    : fallback;
  const end = /^\d{4}-\d{2}/.test(String(endValue || ""))
    ? String(endValue).slice(0, 7)
    : fallback;
  const cursor = new Date(`${start}-01T00:00:00Z`),
    last = new Date(`${end}-01T00:00:00Z`),
    options: { value: string; label: string }[] = [];
  while (cursor <= last && options.length < 36) {
    const value = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, "0")}`;
    options.push({ value, label: billingMonthLabel(value) });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  if (!options.some((option) => option.value === fallback))
    options.push({ value: fallback, label: billingMonthLabel(fallback) });
  return options.sort((a, b) => a.value.localeCompare(b.value));
};
const localDateValue = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
async function readJson<T>(response: Response): Promise<T> {
  const body = await response.text();
  if (!body)
    throw new Error(
      "The fees service returned an empty response. Please refresh and try again.",
    );
  try {
    return JSON.parse(body) as T;
  } catch {
    throw new Error(
      "The fees service returned an invalid response. Please refresh and try again.",
    );
  }
}
const value = (row: Row, key: string) => String(row[key] ?? "");
const financeDateTime = (input: unknown) => {
  const timestamp = Number(input);
  return Number.isFinite(timestamp) && timestamp > 0
    ? new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeStyle: "short" }).format(new Date(timestamp))
    : "—";
};

function CrudActions({
  onView,
  onEdit,
  onToggle,
  onDelete,
  active,
  deleteLabel = "Delete or archive",
}: {
  onView?: () => void;
  onEdit?: () => void;
  onToggle?: () => void;
  onDelete?: () => void;
  active?: boolean;
  deleteLabel?: string;
}) {
  return (
    <div className="fee-crud-actions">
      {onView && (
        <button type="button" title="View details" aria-label="View details" onClick={onView}>
          👁️
        </button>
      )}
      {onEdit && (
        <button type="button" title="Edit" aria-label="Edit" onClick={onEdit}>
          ✏️
        </button>
      )}
      {onToggle && (
        <button
          type="button"
          title={active ? "Disable" : "Enable"}
          aria-label={active ? "Disable" : "Enable"}
          onClick={onToggle}
        >
          {active ? "⏸" : "▶"}
        </button>
      )}
      {onDelete && (
        <button
          type="button"
          className="danger"
          title={deleteLabel}
          aria-label={deleteLabel}
          onClick={onDelete}
        >
          🗑️
        </button>
      )}
    </div>
  );
}

type FinancialEntryView = { kind: "expense" | "income"; row: Row };

function FinancialEntryViewModal({
  entry,
  canViewFinancial,
  onClose,
}: {
  entry: FinancialEntryView;
  canViewFinancial: boolean;
  onClose: () => void;
}) {
  const { kind, row } = entry;
  const isExpense = kind === "expense";
  const title = String(
    (isExpense ? row.payee : row.received_from) ||
      row.category_name || row.income_category_name || row.category_code || row.income_type ||
      (isExpense ? "Expense entry" : "Income entry"),
  );
  const date = isExpense ? row.expense_date : row.income_date;
  const category = isExpense
    ? row.category_name || row.category_code
    : row.income_category_name || row.income_type;
  const details: { title: string; fields: Array<[string, unknown]> }[] = [
    {
      title: "Transaction details",
      fields: [
        ["Date", date],
        ["Category", category],
        ["Category code", isExpense ? row.category_code : row.income_type],
        ["Reference", row.reference_number],
        ["Status", row.status],
        ["Amount", canViewFinancial ? money(row.amount) : "Protected"],
      ],
    },
    {
      title: "Payment details",
      fields: [
        [isExpense ? "Payee" : "Received from", isExpense ? row.payee : row.received_from],
        ["Cash / bank account", row.account_name],
        ["Payment method", row.payment_method],
      ],
    },
    {
      title: "Description",
      fields: [["Notes", row.description]],
    },
    {
      title: "Record history",
      fields: [
        ["Created by", row.created_by_name],
        ["Created date and time", financeDateTime(row.created_at)],
        ["Updated by", row.updated_by_name || row.updated_by],
        ["Updated date and time", financeDateTime(row.updated_at)],
      ],
    },
  ];
  const display = (field: unknown) => {
    const text = String(field ?? "").trim();
    return text ? text.replaceAll("_", " ") : "—";
  };

  return (
    <div className="fee-modal-overlay financial-entry-view-overlay" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="fee-edit-modal financial-entry-view-modal" role="dialog" aria-modal="true" aria-labelledby="financial-entry-view-title">
        <header>
          <div>
            <small>{isExpense ? "Expense record" : "Income record"}</small>
            <h2 id="financial-entry-view-title">{title}</h2>
            <p>Read-only transaction details</p>
          </div>
          <button type="button" aria-label="Close details" onClick={onClose}>×</button>
        </header>
        <div className="financial-entry-view-content">
          {details.map((section) => (
            <section className="financial-entry-detail-section" key={section.title}>
              <h3>{section.title}</h3>
              <div className="financial-entry-detail-grid">
                {section.fields.map(([label, field]) => (
                  <div className={label === "Notes" ? "wide" : ""} key={label}>
                    <small>{label}</small>
                    <b>{display(field)}</b>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
        <footer><button type="button" onClick={onClose}>Close</button></footer>
      </section>
    </div>
  );
}

function FeeEditor({
  editing,
  data,
  saving,
  onClose,
  onSave,
}: {
  editing: Editing;
  data: Data;
  saving: boolean;
  onClose: () => void;
  onSave: (payload: Record<string, unknown>) => void;
}) {
  const { entity, row } = editing;
  const labels: Record<FeeEntity, string> = {
    category: "fee category",
    structure: "fee structure",
    item: "fee item",
    assignment: "student fee assignment",
    late_rule: "late-fee rule",
    expense_category: "expense category",
    income_category: "income category",
    expense: "expense",
    income: "income entry",
    account: "financial account",
    invoice: "invoice",
  };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const payload: Record<string, unknown> = Object.fromEntries(
      new FormData(form),
    );
    for (const checkbox of ["refundable", "mandatory"])
      if (form.elements.namedItem(checkbox))
        payload[checkbox] = new FormData(form).has(checkbox);
    onSave(payload);
  };
  return (
    <div
      className="fee-modal-overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        className="fee-edit-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Edit ${labels[entity]}`}
      >
        <header>
          <div>
            <small>Fees management</small>
            <h2>Edit {labels[entity]}</h2>
            <p>Save changes without leaving the current page.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        <form onSubmit={submit}>
          <div className="fee-edit-scroll">
            {entity === "category" && (
              <>
                <label>
                  Name
                  <input
                    name="name"
                    defaultValue={value(row, "name")}
                    required
                  />
                </label>
                <label>
                  Category code
                  <input
                    name="code"
                    defaultValue={value(row, "code")}
                    pattern="[A-Za-z][A-Za-z0-9-]*"
                    title="Start with a letter; use letters, numbers or hyphens"
                    required
                  />
                  <small>
                    Unique identifier such as TUITION-2027 — not the fee amount.
                  </small>
                </label>
                <label>
                  Frequency
                  <select
                    name="frequency"
                    defaultValue={value(row, "frequency")}
                  >
                    <option value="monthly">Monthly</option>
                    <option value="quarterly">Quarterly</option>
                    <option value="annual">Annual</option>
                    <option value="once">One time</option>
                  </select>
                </label>
                <label className="check-line">
                  <input
                    type="checkbox"
                    name="refundable"
                    defaultChecked={Boolean(row.refundable)}
                  />{" "}
                  Refundable
                </label>
                <StatusField row={row} />
              </>
            )}
            {entity === "structure" && (
              <>
                <label>
                  Name
                  <input
                    name="name"
                    defaultValue={value(row, "name")}
                    required
                  />
                </label>
                <label>
                  Code
                  <input
                    name="code"
                    defaultValue={value(row, "code")}
                    required
                  />
                </label>
                <label>
                  Academic year
                  <select
                    name="academicYearId"
                    defaultValue={value(row, "academic_year_id")}
                    required
                  >
                    {data.academicYears.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Class scope
                  <select name="classId" defaultValue={value(row, "class_id")}>
                    <option value="">All classes</option>
                    {data.classes.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Effective from
                  <input
                    type="date"
                    name="effectiveFrom"
                    defaultValue={value(row, "effective_from")}
                    required
                  />
                </label>
                <label>
                  Due day
                  <input
                    type="number"
                    min="1"
                    max="28"
                    name="dueDay"
                    defaultValue={value(row, "due_day")}
                    required
                  />
                </label>
                <StatusField row={row} />
              </>
            )}
            {entity === "item" && (
              <>
                <label>
                  Amount
                  <input
                    type="number"
                    min="0"
                    name="amount"
                    defaultValue={value(row, "amount")}
                    required
                  />
                </label>
                <p className="fee-category-guidance">
                  Billing behavior comes from the category frequency: monthly
                  charges repeat automatically; other charges are selected when
                  vouchers are generated.
                </p>
              </>
            )}
            {entity === "assignment" && (
              <>
                <label>
                  Fee structure
                  <select
                    name="structureId"
                    defaultValue={value(row, "fee_structure_id")}
                    required
                  >
                    {data.structures
                      .filter(
                        (v) =>
                          v.status === "active" ||
                          v.id === row.fee_structure_id,
                      )
                      .map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} · {String(v.class_name || "All classes")}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Discount type
                  <select
                    name="discountType"
                    defaultValue={value(row, "discount_type")}
                  >
                    <option value="none">No discount</option>
                    <option value="fixed">Fixed amount</option>
                    <option value="percentage">Percentage</option>
                  </select>
                </label>
                <label>
                  Discount value
                  <input
                    type="number"
                    min="0"
                    name="discountValue"
                    defaultValue={value(row, "discount_value")}
                  />
                </label>
                <label>
                  Discount reason
                  <input
                    name="discountReason"
                    defaultValue={value(row, "discount_reason")}
                  />
                </label>
                <label>
                  Starts on
                  <input
                    type="date"
                    name="startsOn"
                    defaultValue={value(row, "starts_on")}
                    required
                  />
                </label>
                <label>
                  Ends on
                  <input
                    type="date"
                    name="endsOn"
                    defaultValue={value(row, "ends_on")}
                  />
                </label>
                <StatusField row={row} />
              </>
            )}
            {entity === "late_rule" && (
              <>
                <label>
                  Name
                  <input
                    name="name"
                    defaultValue={value(row, "name")}
                    required
                  />
                </label>
                <label>
                  Academic year
                  <select
                    name="academicYearId"
                    defaultValue={value(row, "academic_year_id")}
                  >
                    <option value="">All years</option>
                    {data.academicYears.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Calculation
                  <select
                    name="calculationType"
                    defaultValue={value(row, "calculation_type")}
                  >
                    <option value="fixed">Fixed amount</option>
                    <option value="percentage">Percentage</option>
                  </select>
                </label>
                <label>
                  Value
                  <input
                    type="number"
                    min="1"
                    name="value"
                    defaultValue={value(row, "value")}
                    required
                  />
                </label>
                <label>
                  Grace days
                  <input
                    type="number"
                    min="0"
                    max="90"
                    name="graceDays"
                    defaultValue={value(row, "grace_days")}
                  />
                </label>
                <label>
                  Maximum amount
                  <input
                    type="number"
                    min="0"
                    name="maximumAmount"
                    defaultValue={value(row, "maximum_amount")}
                  />
                </label>
                <StatusField row={row} />
              </>
            )}
            {entity === "expense_category" && (
              <>
                <label>
                  Name
                  <input
                    name="name"
                    defaultValue={value(row, "name")}
                    required
                  />
                </label>
                <label>
                  Code
                  <input
                    name="code"
                    defaultValue={value(row, "code")}
                    required
                  />
                </label>
                <StatusField row={row} />
              </>
            )}
            {entity === "income_category" && (
              <>
                <label>
                  Name
                  <input name="name" defaultValue={value(row, "name")} required />
                </label>
                <label>
                  Code
                  <input name="code" defaultValue={value(row, "code")} required />
                </label>
                <StatusField row={row} />
              </>
            )}
            {entity === "expense" && (
              <>
                <label>
                  Category
                  <select
                    name="categoryId"
                    defaultValue={value(row, "category_id")}
                    required
                  >
                    {data.expenseCategories
                      .filter(
                        (v) =>
                          v.status === "active" || v.id === row.category_id,
                      )
                      .map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Pay from account
                  <select
                    name="financialAccountId"
                    defaultValue={value(row, "financial_account_id")}
                    required
                  >
                    {data.financialAccounts
                      .filter(
                        (v) =>
                          v.status === "active" ||
                          v.id === row.financial_account_id,
                      )
                      .map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Date
                  <input
                    type="date"
                    name="expenseDate"
                    defaultValue={value(row, "expense_date")}
                    required
                  />
                </label>
                <label>
                  Amount
                  <input
                    type="number"
                    min="1"
                    name="amount"
                    defaultValue={value(row, "amount")}
                    required
                  />
                </label>
                <label>
                  Paid to
                  <input
                    name="payee"
                    defaultValue={value(row, "payee")}
                    required
                  />
                </label>
                <label>
                  Description
                  <input
                    name="description"
                    defaultValue={value(row, "description")}
                    required
                  />
                </label>
                <label>
                  Method
                  <select
                    name="paymentMethod"
                    defaultValue={value(row, "payment_method")}
                  >
                    <option value="cash">Cash</option>
                    <option value="bank">Bank transfer</option>
                    <option value="card">Card</option>
                    <option value="online">Online</option>
                    <option value="cheque">Cheque</option>
                  </select>
                </label>
                <label>
                  Reference
                  <input
                    name="referenceNumber"
                    defaultValue={value(row, "reference_number")}
                  />
                </label>
              </>
            )}
            {entity === "income" && (
              <>
                <label>
                  Income type
                  <select
                    name="incomeType"
                    defaultValue={value(row, "income_type")}
                    required
                  >
                    {data.incomeCategories
                      .filter((v) => v.status === "active" || v.code === row.income_type)
                      .map((v) => (
                        <option key={v.id} value={String(v.code)}>{v.name}</option>
                      ))}
                  </select>
                </label>
                <label>
                  Receive into account
                  <select
                    name="financialAccountId"
                    defaultValue={value(row, "financial_account_id")}
                    required
                  >
                    {data.financialAccounts
                      .filter(
                        (v) =>
                          v.status === "active" ||
                          v.id === row.financial_account_id,
                      )
                      .map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Date
                  <input
                    type="date"
                    name="incomeDate"
                    defaultValue={value(row, "income_date")}
                    required
                  />
                </label>
                <label>
                  Amount
                  <input
                    type="number"
                    min="1"
                    name="amount"
                    defaultValue={value(row, "amount")}
                    required
                  />
                </label>
                <label>
                  Received from
                  <input
                    name="receivedFrom"
                    defaultValue={value(row, "received_from")}
                    required
                  />
                </label>
                <label>
                  Description
                  <input
                    name="description"
                    defaultValue={value(row, "description")}
                    required
                  />
                </label>
                <label>
                  Method
                  <select
                    name="paymentMethod"
                    defaultValue={value(row, "payment_method")}
                  >
                    <option value="cash">Cash</option>
                    <option value="bank">Bank transfer</option>
                    <option value="card">Card</option>
                    <option value="online">Online</option>
                    <option value="cheque">Cheque</option>
                  </select>
                </label>
                <label>
                  Reference
                  <input
                    name="referenceNumber"
                    defaultValue={value(row, "reference_number")}
                  />
                </label>
              </>
            )}
            {entity === "account" && (
              <>
                <label>
                  Name
                  <input
                    name="name"
                    defaultValue={value(row, "name")}
                    required
                  />
                </label>
                <label>
                  Code
                  <input
                    name="code"
                    defaultValue={value(row, "code")}
                    required
                  />
                </label>
                <label>
                  Type
                  <select
                    name="accountType"
                    defaultValue={value(row, "account_type")}
                  >
                    <option value="cash">Cash</option>
                    <option value="bank">Bank</option>
                  </select>
                </label>
                <label>
                  Bank name
                  <input
                    name="bankName"
                    defaultValue={value(row, "bank_name")}
                  />
                </label>
                <label>
                  Masked account number
                  <input
                    name="accountNumberMasked"
                    defaultValue={value(row, "account_number_masked")}
                  />
                </label>
                <StatusField row={row} />
              </>
            )}
            {entity === "invoice" && (
              <>
                <label>
                  Invoice
                  <input value={value(row, "invoice_number")} disabled />
                </label>
                <label>
                  Due date
                  <input
                    type="date"
                    name="dueOn"
                    defaultValue={value(row, "due_on")}
                    required
                  />
                </label>
                <label className="span-2">
                  Notes
                  <textarea
                    name="notes"
                    defaultValue={value(row, "notes")}
                    rows={4}
                  />
                </label>
              </>
            )}
          </div>
          <footer>
            <button type="button" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save changes"}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}

function StatusField({ row }: { row: Row }) {
  return (
    <label>
      Status
      <select name="status" defaultValue={value(row, "status") || "active"}>
        <option value="active">Active</option>
        <option value="inactive">Inactive</option>
      </select>
    </label>
  );
}

function StudentLedgerModal({
  ledger,
  loading,
  canPrint,
  onClose,
}: {
  ledger: LedgerData | null;
  loading: boolean;
  canPrint: boolean;
  onClose: () => void;
}) {
  const student = ledger?.student;
  return (
    <div
      className="fee-modal-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="fee-ledger-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Student fee ledger"
      >
        <header>
          <div>
            <small>Student financial account</small>
            <h2>
              {student
                ? `${student.student_name} · Fee ledger`
                : "Loading fee ledger"}
            </h2>
            <p>
              {student
                ? `${student.admission_number} · ${student.placement}`
                : "Retrieving invoices and payments…"}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        <div className="fee-ledger-scroll">
          {loading && (
            <div className="finance-empty">
              Loading the complete fee history…
            </div>
          )}
          {!loading && ledger && (
            <>
              <div className="fee-ledger-identity">
                <span>
                  <small>Guardian / family</small>
                  <b>
                    {String(student?.guardian_name || "Not linked")}
                    {student?.family_name ? ` · ${student.family_name}` : ""}
                  </b>
                </span>
                <span>
                  <small>Contact</small>
                  <b>{String(student?.guardian_phone || "Not recorded")}</b>
                </span>
                <span>
                  <small>Academic year</small>
                  <b>{String(student?.academic_year_name || "—")}</b>
                </span>
              </div>
              {ledger.summary && (
                <div className="fee-ledger-summary">
                  <span>
                    <small>Billed</small>
                    <b>{money(ledger.summary.billed)}</b>
                  </span>
                  <span>
                    <small>Discount</small>
                    <b>{money(ledger.summary.discount)}</b>
                  </span>
                  <span>
                    <small>Fine</small>
                    <b>{money(ledger.summary.fine)}</b>
                  </span>
                  <span>
                    <small>Paid</small>
                    <b>{money(ledger.summary.paid)}</b>
                  </span>
                  <span>
                    <small>Balance</small>
                    <b>{money(ledger.summary.balance)}</b>
                  </span>
                </div>
              )}
              <h3>Invoice history</h3>
              <div className="fee-ledger-table">
                <div className="head">
                  <span>Invoice / description</span>
                  <span>Issued / due</span>
                  <span>Total</span>
                  <span>Discount</span>
                  <span>Fine</span>
                  <span>Paid</span>
                  <span>Balance</span>
                  <span>Status</span>
                </div>
                {ledger.invoices.map((row) => (
                  <div key={row.id}>
                    <span>
                      <b>{String(row.invoice_number)}</b>
                      <small>
                        {String(
                          row.descriptions ||
                            billingMonthLabel(row.billing_month),
                        )}
                      </small>
                    </span>
                    <span>
                      {String(row.issued_on)}
                      <small>Due {String(row.due_on)}</small>
                    </span>
                    <span>{money(row.total_amount)}</span>
                    <span>{money(row.discount_amount)}</span>
                    <span>{money(row.late_fee)}</span>
                    <span>{money(row.paid_amount)}</span>
                    <span>{money(row.balance_amount)}</span>
                    <span>
                      <i className={String(row.status)}>{String(row.status)}</i>
                    </span>
                  </div>
                ))}
                {!ledger.invoices.length && (
                  <p className="finance-empty">
                    No invoices have been generated for this student.
                  </p>
                )}
              </div>
              {ledger.historicalEntries.length > 0 && (
                <>
                  <h3>Imported historical ledger</h3>
                  <div className="fee-ledger-table fee-historical-ledger-table">
                    <div className="head"><span>Date / reference</span><span>Description</span><span>Debit</span><span>Credit</span><span>Running balance</span></div>
                    {ledger.historicalEntries.map((row) => (
                      <div key={String(row.id)}>
                        <span><b>{String(row.transaction_date)}</b><small>{String(row.source_reference)}</small></span>
                        <span>{String(row.description)}</span>
                        <span>{money(row.debit)}</span>
                        <span>{money(row.credit)}</span>
                        <span>{money(row.running_balance)}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
              <h3>Payment and receipt history</h3>
              <div className="fee-ledger-payments">
                {ledger.payments.map((row) => (
                  <article key={row.id}>
                    <div>
                      <b>{String(row.receipt_number)}</b>
                      <small>
                        {String(row.payment_date)} ·{" "}
                        {String(row.payment_method).toUpperCase()} ·{" "}
                        {String(row.invoice_number)}
                      </small>
                    </div>
                    <strong>{money(row.amount)}</strong>
                    <i className={`fee-record-status ${String(row.status)}`}>
                      {String(row.status)}
                    </i>
                    {row.status === "posted" && (
                      <a
                        href={`/api/fees/receipts/${row.id}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Print receipt
                      </a>
                    )}
                  </article>
                ))}
                {!ledger.payments.length && (
                  <p className="finance-empty">
                    No payments have been recorded.
                  </p>
                )}
              </div>
            </>
          )}
        </div>
        {student && (
          <footer>
            {canPrint && (
              <a
                href={`/api/fees/students/${student.id}/statement?campusId=${encodeURIComponent(String(student.statement_campus_id||""))}`}
                target="_blank"
                rel="noreferrer"
              >
                Print complete statement
              </a>
            )}
            <button type="button" onClick={onClose}>
              Close
            </button>
          </footer>
        )}
      </section>
    </div>
  );
}

export default function FeesPanel({
  initialTab = "invoices",
}: {
  initialTab?: string;
}) {
  const dialogs=useAppDialogs();
  type CopyPreview={source:string;target:string;token:string;rows:{sourceId:string;name:string;className:string;year:string;status:string;items:{categoryId:string;name:string;frequency:string;amount:number}[]}[]};
  const [copyPreview,setCopyPreview]=useState<CopyPreview|null>(null);
  const [copyBusy,setCopyBusy]=useState(false);
  const [data, setData] = useState<Data>(empty),
    [tab, setTab] = useState(initialTab),
    [busy, setBusy] = useState(true),
    [message, setMessage] = useState(""),
    [editing, setEditing] = useState<Editing | null>(null),
    [viewingEntry, setViewingEntry] = useState<FinancialEntryView | null>(null),
    [expenseView, setExpenseView] = useState<
      "expenses" | "income" | "expense_categories" | "income_categories"
    >("expenses"),
    [expenseTransactionType, setExpenseTransactionType] = useState<"cash" | "bank">("cash"),
    [expenseFilter, setExpenseFilter] = useState<"all" | "cash" | "bank">("all"),
    [expenseAccountId, setExpenseAccountId] = useState(""),
    [createMode, setCreateMode] = useState<
      "expense" | "income" | "expense_category" | "income_category" | null
    >(null),
    [saving, setSaving] = useState(false),
    [balanceSearch, setBalanceSearch] = useState(""),
    [balanceSearchActive, setBalanceSearchActive] = useState(false),
    [balancePage, setBalancePage] = useState(1),
    [balancePlacement, setBalancePlacement] = useState(""),
    [balanceStatus, setBalanceStatus] = useState("all"),
    [ledger, setLedger] = useState<LedgerData | null>(null),
    [ledgerLoading, setLedgerLoading] = useState(false),
    [managingImportedStudent, setManagingImportedStudent] = useState<Row | null>(null),
    [historicalVoucherBatchBusy, setHistoricalVoucherBatchBusy] = useState(false),
    [ledgerOpen, setLedgerOpen] = useState(false),
    [paymentVoucherNumber, setPaymentVoucherNumber] = useState(""),
    [paymentInvoiceId, setPaymentInvoiceId] = useState(""),
    [voucherScope, setVoucherScope] = useState<"campus" | "class" | "student">(
      "campus",
    ),
    [voucherCampusId, setVoucherCampusId] = useState(""),
    [voucherStudentId, setVoucherStudentId] = useState(""),
    [voucherClassIds, setVoucherClassIds] = useState<string[]>([]),
    [reportFrom, setReportFrom] = useState(""),
    [reportTo, setReportTo] = useState("");
  const load = async (from = reportFrom, to = reportTo) => {
    setBusy(true);
    try {
      const query = from && to ? `?from=${from}&to=${to}` : "",
        r = await fetch(`/api/fees${query}`, { cache: "no-store" }),
        j = await readJson<Data & { error?: string }>(r);
      if (!r.ok) throw new Error(j.error || "Unable to load fees.");
      setData(j);
      setVoucherCampusId((current) => current || j.campusId);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Unable to load fees.");
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void load();
  }, []);
  const previewMainFees=async()=>{
    setCopyBusy(true);
    try{
      const r=await fetch("/api/fees/structure-copy",{cache:"no-store"});
      const j=await readJson<CopyPreview & {error?:string}>(r);
      if(!r.ok)throw new Error(j.error||"Could not compare campus fee structures.");
      setCopyPreview(j);setMessage("");
    }catch(error){setMessage(error instanceof Error?error.message:"Could not compare campus fee structures.");}
    finally{setCopyBusy(false);}
  };
  const copyMainFees=async()=>{
    if(!copyPreview)return;
    const count=copyPreview.rows.filter(row=>row.status==="copy").length;
    if(!count||!await dialogs.confirm(`Copy ${count} fee structures from ${copyPreview.source} to ${copyPreview.target}? This copies rates only. It will not assign students, generate vouchers, or change existing structures.`,{title:"Copy campus fee structures",confirmLabel:"Copy fee structures"}))return;
    setCopyBusy(true);
    try {
      const r=await fetch("/api/fees/structure-copy",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({token:copyPreview.token})});
      const j=await readJson<Omit<CopyPreview,"token"> & {copied:number;verified?:boolean;error?:string}>(r);
      if(!r.ok)throw new Error(j.error||"Could not complete the copy.");
      if(j.rows)setCopyPreview({...j,token:""});else setCopyPreview(null);
      setMessage(j.verified?`Copied and verified ${j.copied} fee structures in Hadi Campus.`:`Copied ${j.copied} fee structures. Refresh the preview to verify them.`);
      await load();
    }catch(error){setMessage(error instanceof Error?error.message:"Could not complete the copy.");}
    finally{setCopyBusy(false);}
  };
  const openLedger = async (studentId: string, campusId = "") => {
    setLedger(null);
    setLedgerOpen(true);
    setLedgerLoading(true);
    try {
      const response = await fetch(
          `/api/fees?studentId=${encodeURIComponent(studentId)}&campusId=${encodeURIComponent(campusId)}`,
          { cache: "no-store" },
        ),
        result = await readJson<LedgerData & { error?: string }>(response);
      if (!response.ok)
        throw new Error(result.error || "Unable to load this fee ledger.");
      setLedger(result);
    } catch (error) {
      setLedgerOpen(false);
      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to load this fee ledger.",
      );
    } finally {
      setLedgerLoading(false);
    }
  };
  const collectForStudent = async (
    studentId: string,
    preferredInvoiceId?: string,
  ) => {
    const invoice =
      data.invoices
        .filter(
          (row) =>
            row.student_id === studentId &&
            Number(row.balance_amount) > 0 &&
            ["unpaid", "partial"].includes(String(row.status)),
        )
        .sort((a, b) => String(a.due_on).localeCompare(String(b.due_on)))
        .find((row) => !preferredInvoiceId || row.id === preferredInvoiceId) ||
      data.invoices
        .filter(
          (row) =>
            row.student_id === studentId &&
            Number(row.balance_amount) > 0 &&
            ["unpaid", "partial"].includes(String(row.status)),
        )
        .sort((a, b) => String(a.due_on).localeCompare(String(b.due_on)))[0];
    if (!invoice) {
      const student = data.balanceRegister.find((row) => row.id === studentId);
      if (Number(student?.legacy_balance_due || 0) <= 0) {
        setMessage("This student has no outstanding payable balance.");
        return;
      }
      setMessage("Preparing the imported balance as a payable voucher…");
      try {
        const response = await fetch("/api/fees", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "carry_legacy_balance",
            campusId: data.campusId,
            studentId,
            issuedOn: localDateValue(new Date()),
          }),
        });
        const result = await readJson<{ error?: string; studentName?: string; invoiceNumber?: string; invoiceId?: string }>(response);
        if (!response.ok) throw new Error(result.error || "The historical balance could not be prepared for collection.");
        setPaymentVoucherNumber(String(result.invoiceNumber || ""));
        setPaymentInvoiceId(String(result.invoiceId || ""));
        setTab("collect");
        setMessage(`Payable voucher ${result.invoiceNumber || "created"} is ready for ${result.studentName || String(student?.student_name || "the student")}.`);
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "The historical balance could not be prepared for collection.");
      }
      return;
    }
    setPaymentVoucherNumber(String(invoice.invoice_number || ""));
    setPaymentInvoiceId(String(invoice.id || ""));
    setTab("collect");
    setMessage(
      `Collecting against ${String(invoice.invoice_number)} for ${String(invoice.student_name)}.`,
    );
  };
  const prepareAllHistoricalVouchers = async () => {
    if (historicalVoucherBatchBusy || !legacyVoucherRows.length) return;
    if (!(await dialogs.confirm(`Prepare payable vouchers for ${legacyVoucherRows.length} students with imported balances totaling ${money(legacyVoucherTotal)}? This creates unpaid historical vouchers only; it does not record any payment or add recurring fees.`))) return;
    setHistoricalVoucherBatchBusy(true);
    setMessage("Preparing missing historical balance vouchers…");
    let cursor="",created=0,total=0,pages=0;const skipped:{admissionNumber?:string;error?:string}[]=[];
    try {
      while(pages<20){
        const response=await fetch("/api/fees",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"carry_legacy_balances_batch",campusId:data.campusId,issuedOn:localDateValue(new Date()),cursor,limit:25})});
        const result=await readJson<{error?:string;created?:number;createdTotal?:number;cursor?:string|null;results?:{ok:boolean;existing?:boolean;balance?:number;admissionNumber?:string;error?:string}[]}>(response);
        if(!response.ok)throw new Error(result.error||"The historical balance batch could not be completed.");
        created+=Number(result.created||0);total+=Number(result.createdTotal||0);
        skipped.push(...(result.results||[]).filter(row=>!row.ok).map(row=>({admissionNumber:row.admissionNumber,error:row.error})));
        pages++;if(!result.cursor)break;cursor=result.cursor;
      }
      if(pages>=20)throw new Error("The campus has more historical balance records than one review run can process. Run the action again to continue.");
      await load();
      setMessage(`Prepared ${created} historical payable vouchers totaling ${money(total)}.${skipped.length?` ${skipped.length} record(s) were left for review: ${skipped.slice(0,5).map(row=>`${row.admissionNumber||"student"} — ${row.error||"review required"}`).join("; ")}${skipped.length>5?"; and more":""}.`:" No payments were posted."}`);
    } catch(error) {
      setMessage(error instanceof Error?error.message:"The historical balance batch could not be completed.");
    } finally {
      setHistoricalVoucherBatchBusy(false);
    }
  };
  const send = async (e: FormEvent<HTMLFormElement>, action: string) => {
    e.preventDefault();
    const form = e.currentTarget;
    setMessage("");
    const formData = new FormData(form);
    const values: Record<string, unknown> = Object.fromEntries(formData);
    if (action === "generate_invoices") {
      values.optionalCategoryIds = formData
        .getAll("optionalCategoryIds")
        .map(String);
      values.classIds = formData.getAll("classIds").map(String);
      values.confirmCampus = formData.has("confirmCampus");
      values.applyAdvanceCredit = formData.has("applyAdvanceCredit");
      const target =
        voucherScope === "student"
          ? "the selected student"
          : voucherScope === "class"
            ? `${formData.getAll("classIds").length} selected grade/class(es)`
            : `all eligible students in ${data.campuses.find((campus) => campus.id === String(values.campusId))?.name || "the selected campus"}`;
      if (
        !await dialogs.confirm(
          `Create vouchers for ${target}? Please confirm the recipients, dates and charges before continuing.`,
        )
      )
        return;
    }
    if ("refundable" in values) values.refundable = true;
    if ("mandatory" in values) values.mandatory = true;
    if ("schoolWide" in values) values.schoolWide = true;
    const r = await fetch("/api/fees", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, campusId: data.campusId, ...values }),
      }),
      j = await readJson<{ error?: string; message?: string }>(r);
    if (!r.ok) {
      setMessage(j.error || "Unable to save.");
      return;
    }
    form.reset();
    if (createMode) setCreateMode(null);
    if (action === "collect_payment") {
      setPaymentVoucherNumber("");
      setPaymentInvoiceId("");
    }
    if (j.message) setMessage(j.message);
    await load();
  };
  const decide = async (
    approvalId: string,
    action: "approve_expense" | "reject_expense",
  ) => {
    const decisionNotes = await dialogs.prompt("Decision notes (optional)");
    if(decisionNotes===null)return;
    const r = await fetch("/api/fees", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action,
          campusId: data.campusId,
          approvalId,
          decisionNotes,
        }),
      }),
      j = await readJson<{ error?: string; message?: string }>(r);
    if (!r.ok) return setMessage(j.error || "Unable to save decision.");
    await load();
    setMessage(j.message || "Expense decision saved.");
  };
  const mutate = async (
    method: "PATCH" | "DELETE",
    entity: string,
    row: Row,
    payload: Record<string, unknown> = {},
  ) => {
    setMessage("");
    setSaving(true);
    try {
      const r = await fetch("/api/fees", {
          method,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            entity,
            id: row.id,
            campusId: data.campusId,
            ...payload,
          }),
        }),
        j = await readJson<{ error?: string; outcome?: string }>(r);
      if (!r.ok) throw new Error(j.error || "Unable to update this record.");
      setEditing(null);
      setMessage(
        method === "DELETE"
          ? `Record ${j.outcome || "removed"} successfully.`
          : "Changes saved successfully.",
      );
      await load();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to update this record.",
      );
    } finally {
      setSaving(false);
    }
  };
  const remove = async (entity: string, row: Row, label: string) => {
    if (
      await dialogs.confirm(
        `${label}? Used financial records will be archived or voided so the audit history remains intact.`,
      )
    )
      void mutate("DELETE", entity, row);
  };
  const restoreVoids = async (entity: "expense" | "income") => {
    const label = entity === "expense" ? "expense" : "income";
    if (
      !(await dialogs.confirm(
        `Restore eligible void ${label} entries for ${data.campuses.find((campus) => campus.id === data.campusId)?.name || "the selected campus"}? Restored entries will be included in the live finance totals. HAZA will keep entries void when a posted entry already exists on the same date, when another void entry for that date has already been restored, or when the source reference already exists. Only one entry per date will be restored.`,
      ))
    )
      return;
    setSaving(true);
    setMessage(`Checking void ${label} entries for duplicates…`);
    let cursor = "";
    let restoredCount = 0;
    let restoredAmount = 0;
    let skippedDuplicateCount = 0;
    let skippedLockedCount = 0;
    let skippedCount = 0;
    let pages = 0;
    try {
      while (pages < 80) {
        const response = await fetch("/api/fees", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "restore_financial_voids_batch",
            campusId: data.campusId,
            entity,
            cursor,
            limit: 50,
          }),
        });
        const result = await readJson<{
          error?: string;
          restoredCount?: number;
          restoredAmount?: number;
          skippedDuplicateCount?: number;
          skippedLockedCount?: number;
          skippedCount?: number;
          cursor?: string | null;
        }>(response);
        if (!response.ok)
          throw new Error(result.error || `Unable to restore void ${label} entries.`);
        pages++;
        restoredCount += Number(result.restoredCount || 0);
        restoredAmount += Number(result.restoredAmount || 0);
        skippedDuplicateCount += Number(result.skippedDuplicateCount || 0);
        skippedLockedCount += Number(result.skippedLockedCount || 0);
        skippedCount += Number(result.skippedCount || 0);
        if (!result.cursor) break;
        if (result.cursor === cursor)
          throw new Error("The restore cursor did not advance; processing stopped safely.");
        cursor = result.cursor;
      }
      if (pages >= 80 && cursor)
        throw new Error("The campus has more than 4,000 void entries. The completed batches were saved; run the remaining batch again to continue.");
      await load();
      setMessage(
        `Restored ${restoredCount} nonduplicate ${label} entr${restoredCount === 1 ? "y" : "ies"} totaling ${money(restoredAmount)}. Kept ${skippedDuplicateCount} duplicate entr${skippedDuplicateCount === 1 ? "y" : "ies"} void${skippedLockedCount ? `; ${skippedLockedCount} in locked periods` : ""}${skippedCount ? `; ${skippedCount} also need review` : ""}.`,
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : `Unable to restore void ${label} entries.`);
    } finally {
      setSaving(false);
    }
  };
  const toggle = (entity: FeeEntity, row: Row) => {
    const payload: Record<string, unknown> = {
      ...row,
      status: row.status === "active" ? "inactive" : "active",
    };
    if (entity === "structure") {
      payload.academicYearId = row.academic_year_id;
      payload.classId = row.class_id;
      payload.effectiveFrom = row.effective_from;
      payload.dueDay = row.due_day;
    } else if (entity === "category") {
      payload.refundable = Boolean(row.refundable);
    } else if (entity === "late_rule") {
      payload.academicYearId = row.academic_year_id;
      payload.calculationType = row.calculation_type;
      payload.graceDays = row.grace_days;
      payload.maximumAmount = row.maximum_amount;
    } else if (entity === "assignment") {
      payload.structureId = row.fee_structure_id;
      payload.discountType = row.discount_type;
      payload.discountValue = row.discount_value;
      payload.discountReason = row.discount_reason;
      payload.startsOn = row.starts_on;
      payload.endsOn = row.ends_on;
    } else if (entity === "account") {
      payload.accountType = row.account_type;
      payload.bankName = row.bank_name;
      payload.accountNumberMasked = row.account_number_masked;
    }
    void mutate("PATCH", entity, row, payload);
  };
  const currentYear =
      data.academicYears.find((v) => v.is_current) || data.academicYears[0],
    currentCampus = data.campuses.find((v) => v.id === data.campusId),
    assignedStudents = new Set(data.assignments.map((v) => v.student_id)),
    unassigned = data.students.filter((v) => !assignedStudents.has(v.id)),
    isHistoricalStatement=(row:Row)=>['archived','withdrawn'].includes(String(row.enrollment_status)),
    legacyVoucherRows=data.balanceRegister.filter(row=>!isHistoricalStatement(row)&&Number(row.legacy_balance_due||0)>0),
    legacyVoucherTotal=legacyVoucherRows.reduce((sum,row)=>sum+Number(row.legacy_balance_due||0),0),
    normalizedBalanceSearch = balanceSearch.trim().toLowerCase(),
    balancePlacements = [
      ...new Set(
        data.balanceRegister.map((row) =>
          String(row.placement || "Unassigned"),
        ),
      ),
    ].sort(),
    filteredBalances = data.balanceRegister.filter((row) => {
      if (tab !== "statements" && isHistoricalStatement(row)) return false;
      const balance = Number(row.balance_due || 0),
        status =
          Number(row.overdue_count || 0) > 0
            ? "overdue"
            : balance > 0
              ? "outstanding"
              : "clear",
        haystack = [
          row.admission_number,
          row.student_name,
          row.guardian_name,
          row.guardian_phone,
          row.guardian_national_id,
          row.family_name,
          row.city,
          row.placement,
        ]
          .map((item) => String(item || "").toLowerCase())
          .join(" ");
      return (
        (!normalizedBalanceSearch ||
          haystack.includes(normalizedBalanceSearch)) &&
        (!balancePlacement ||
          String(row.placement || "Unassigned") === balancePlacement) &&
        (balanceStatus === "all" || balanceStatus === status)
      );
    }),
    balancePageCount = Math.max(1, Math.ceil(filteredBalances.length / BALANCE_PAGE_SIZE)),
    currentBalancePage = Math.min(balancePage, balancePageCount),
    balanceStart = (currentBalancePage - 1) * BALANCE_PAGE_SIZE,
    invoiceIssueDate = new Date(),
    invoiceDueDate = new Date(
      invoiceIssueDate.getFullYear(),
      invoiceIssueDate.getMonth(),
      invoiceIssueDate.getDate() + 7,
    ),
    defaultIssueDate = localDateValue(invoiceIssueDate),
    defaultDueDate = localDateValue(invoiceDueDate),
    defaultBillingMonth = defaultIssueDate.slice(0, 7),
    availableBillingMonths = billingMonthOptions(
      currentYear?.starts_on,
      currentYear?.ends_on,
      defaultBillingMonth,
    );
  const cashAndBankBookBalance = data.accountSummaries.reduce((total, account) =>
    account.status === "active" && ["cash", "bank"].includes(String(account.account_type))
      ? total + Number(account.current_balance || 0)
      : total, 0);
  if (busy)
    return (
      <div className="foundation-page">
        <div className="timetable-loading">Loading fee foundation…</div>
      </div>
    );
  return (
    <div
      className={cn(
        "foundation-page fees-page dashboard-module-page",
        moduleSurface,
      )}
    >
      <div className="phase-heading">
        <div>
          <h1>Cash, bank and financial governance</h1>
          <p>
            All-time posted totals for {currentCampus?.name || "all campuses"}.
            Use expense reports for date-filtered reporting.
          </p>
        </div>
        <span className="phase-badge complete">
          {`All-time · ${currentCampus?.name || "All campuses"}`}
        </span>
      </div>
      <section className="fee-summary">
        <article>
          <span>💳</span>
          <b>
            {data.canViewFinancial
              ? money(
                  Number(data.financialTotals?.fee_collected || 0) +
                    Number(data.financialTotals?.other_income || 0),
                )
              : "Protected"}
          </b>
          <small>Collected receipts</small>
        </article>
        <article>
          <span>🧾</span>
          <b>
            {data.canViewFinancial
              ? money(data.financialTotals?.total_expenses || 0)
              : "Protected"}
          </b>
          <small>Recorded expenses</small>
        </article>
        <article>
          <span>📈</span>
          <b>
            {data.canViewFinancial
              ? money(cashAndBankBookBalance)
              : "Protected"}
          </b>
          <small>Cash & bank book balance</small>
          {data.canViewFinancial &&
            Number(data.financialTotals?.unallocated_expense_count || 0) > 0 && (
              <small className="block text-amber-300">
                {Number(data.financialTotals?.unallocated_expense_count || 0)} expenses ({money(data.financialTotals?.unallocated_expense_amount)}) lack an account link
              </small>
            )}
          {data.canViewFinancial && Number(data.financialTotals?.unallocated_payroll_count || 0) > 0 && (
            <small className="block text-amber-300">
              {Number(data.financialTotals?.unallocated_payroll_count || 0)} salary payments ({money(data.financialTotals?.unallocated_payroll_amount)}) lack a cash or bank account link
            </small>
          )}
        </article>
        <article>
          <span>💰</span>
          <b>
            {data.canViewFinancial
              ? money(
                  data.financialTotals?.outstanding_balance || 0,
                )
              : "Protected"}
          </b>
          <small>Student Receivables</small>
        </article>
      </section>
      {message && <p className="timetable-message">{message}</p>}
      <section className="fee-workspace">
        <nav className="finance-navigation" aria-label="Finance tasks">
          {(initialTab === "accounts"
            ? [
                [
                  "Accounts",
                  [
                    ["accounts", "Cash & bank accounts"],
                      ["partnership", "Partnership accounts"],
                    ["reports", "Financial reports"],
                    ["approvals", "Payment approvals"],
                  ],
                ],
              ]
            : initialTab === "expenses"
              ? [
                  [
                    "Expenses",
                    [
                      ["expenses", "Expense register & new expense"],
                      ["approvals", "Pending approvals"],
                      ["reports", "Expense reports"],
                    ],
                  ],
                ]
              : [
                  [
                    "Collection",
                    [
                      ["balances", "Student balances"],
                    ["statements", "Student statements"],
                      ["invoices", "Monthly invoices"],
                      ["collect", "Collect payment"],
                      ["payments", "Receipts"],
                      ["generate", "Generate invoices"],
                      ["advance-fees", "Advance fees"],
                    ],
                  ],
                  [
                    "Fee setup",
                    [
                      ["structures", "Structures"],
                      ["setup", "Create structure"],
                      ["categories", "Categories"],
                      ["late-fees", "Late fees"],
                    ],
                  ],
                  [
                    "Students",
                    [
                      ["assignments", "Assigned fees"],
                      ["assign", "Assign fee package"],
                    ],
                  ],
                  [
                    "Fee support",
                    [
                      ["enhancements", "Concessions, installments & credit"],
                      ["corrections", "Corrections & recovery"],
                      ["reconciliation", "Reconciliation & closing"],
                    ],
                  ],
                ]
          ).map(([group, items]) => (
            <div key={String(group)}>
              <strong>{String(group)}</strong>
              {(items as string[][]).map(([id, label]) => (
                <button
                  key={id}
                  className={tab === id ? "active" : ""}
                  aria-current={tab === id ? "page" : undefined}
                  onClick={() => {
                    if (id === "balances" || id === "statements") {
                      setBalanceSearch("");
                      setBalancePlacement("");
                      setBalanceStatus("all");
                      setBalanceSearchActive(false);
                      setBalancePage(1);
                    }
                    setTab(id);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          ))}
        </nav>
        {(tab === "enhancements" || tab === "advance-fees") && (
          <FeeEnhancementsPanel
            onMessage={setMessage}
            initialView={tab === "advance-fees" ? "credits" : "concessions"}
          />
        )}
        {tab === "multi-collect" && (
          <FeeCollectionSearchPanel initialMode="multiple" onCollected={()=>void load()} onMessage={setMessage} />
        )}
        {tab === "corrections" && (
          <FeeCorrectionsPanel onMessage={setMessage} />
        )}
        {tab === "reconciliation" && (
          <FeeReconciliationPanel onMessage={setMessage} />
        )}
        {(tab === "balances" || tab === "statements") && (
          <div className="student-balance-register">
            <header>
              <div>
                <h2>
                  {tab === "statements"
                    ? "Student Statements"
                    : "Student Balance Register"}
                </h2>
                <p>
                  {tab === "statements"
                    ? "Search by student or admission number, then open the complete imported and current financial statement."
                    : "Search students and families, review complete receivables and act without leaving the register."}
                </p>
              </div>
              <b>
                {balanceSearchActive
                  ? `${filteredBalances.length} of ${data.balanceRegister.length} students`
                  : "Search to display students"}
              </b>
              {tab === "balances" && data.canCollect && legacyVoucherRows.length > 0 && (
                <button type="button" disabled={historicalVoucherBatchBusy || busy} onClick={() => void prepareAllHistoricalVouchers()}>
                  {historicalVoucherBatchBusy
                    ? "Preparing historical vouchers…"
                    : `Prepare ${legacyVoucherRows.length} missing vouchers · ${money(legacyVoucherTotal)}`}
                </button>
              )}
            </header>
            <div className="student-balance-tools">
              <label>
                <span>Search student or family</span>
                <input
                  value={balanceSearch}
                  onFocus={() => setBalanceSearchActive(true)}
                  onClick={() => setBalanceSearchActive(true)}
                  onChange={(event) => {
                    setBalanceSearchActive(true);
                    setBalancePage(1);
                    setBalanceSearch(event.target.value);
                  }}
                  placeholder="Admission no., student, guardian, CNIC, phone, family…"
                />
              </label>
              <label>
                <span>Grade · class · section</span>
                <select
                  value={balancePlacement}
                  onChange={(event) => {
                    setBalanceSearchActive(true);
                    setBalancePage(1);
                    setBalancePlacement(event.target.value);
                  }}
                >
                  <option value="">All placements</option>
                  {balancePlacements.map((placement) => (
                    <option key={placement} value={placement}>
                      {placement}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Balance status</span>
                <select
                  value={balanceStatus}
                  onChange={(event) => {
                    setBalanceSearchActive(true);
                    setBalancePage(1);
                    setBalanceStatus(event.target.value);
                  }}
                >
                  <option value="all">All students</option>
                  <option value="overdue">Overdue</option>
                  <option value="outstanding">Outstanding</option>
                  <option value="clear">Clear</option>
                </select>
              </label>
              {(balanceSearch ||
                balancePlacement ||
                balanceStatus !== "all") && (
                <button
                  type="button"
                  onClick={() => {
                    setBalanceSearch("");
                    setBalancePlacement("");
                    setBalanceStatus("all");
                    setBalanceSearchActive(true);
                    setBalancePage(1);
                  }}
                >
                  Clear filters
                </button>
              )}
            </div>
            {balanceSearchActive && balancePageCount > 1 && (
              <nav className="balance-register-pages" aria-label="Student register pages">
                <button type="button" disabled={currentBalancePage === 1} onClick={() => setBalancePage(currentBalancePage - 1)}>Previous</button>
                <span aria-live="polite">Page {currentBalancePage} of {balancePageCount}</span>
                <button type="button" disabled={currentBalancePage === balancePageCount} onClick={() => setBalancePage(currentBalancePage + 1)}>Next</button>
              </nav>
            )}
            <div className={tab === "statements" ? "student-balance-table student-statements-table" : "student-balance-table"}>
              <div className="head">
                <span>Student</span>
                <span>Guardian / family</span>
                <span>Grade · class · section</span>
                <span>Billed / discount</span>
                <span>Paid / fine</span>
                <span>Balance / status</span>
                <span>Actions</span>
              </div>
              {balanceSearchActive && filteredBalances.slice(balanceStart, balanceStart + BALANCE_PAGE_SIZE).map((row) => {
                const balance = Number(row.balance_due || 0),
                  status =
                    Number(row.overdue_count || 0) > 0
                      ? "overdue"
                      : balance > 0
                        ? "outstanding"
                        : "clear";
                return (
                  <div key={row.id}>
                    <span>
                      <b>{String(row.student_name)}</b>
                      <small>
                        {String(row.admission_number)}
                        {row.city ? ` · ${row.city}` : ""}
                      </small>
                    </span>
                    <span>
                      <b>{String(row.guardian_name || "No guardian linked")}</b>
                      <small>
                        {String(
                          row.family_name ||
                            row.guardian_phone ||
                            "No family account",
                        )}
                      </small>
                    </span>
                    <span>
                      <b>{String(row.placement || "Unassigned")}</b>
                      <small>
                        {isHistoricalStatement(row) ? "Archived / withdrawn" : String(row.academic_year_name || "No academic year")}
                      </small>
                    </span>
                    <span>
                      <b>
                        {data.canViewFinancial
                          ? money(row.total_billed)
                          : "Protected"}
                      </b>
                      <small>
                        Discount{" "}
                        {data.canViewFinancial
                          ? money(row.total_discount)
                          : "—"}
                      </small>
                    </span>
                    <span>
                      <b>
                        {data.canViewFinancial
                          ? money(row.total_paid)
                          : "Protected"}
                      </b>
                      <small>
                        Fine{" "}
                        {data.canViewFinancial ? money(row.total_fine) : "—"}
                        {row.last_payment_date
                          ? ` · Last ${row.last_payment_date}`
                          : ""}
                      </small>
                    </span>
                    <span>
                      <b>
                        {data.canViewFinancial
                          ? money(row.balance_due)
                          : "Protected"}
                      </b>
                      <i className={`fee-balance-status ${status}`}>{isHistoricalStatement(row) ? "Historical" : status}</i>
                      {data.canViewFinancial && Number(row.legacy_balance_due || 0) > 0 && (
                        <small className="fee-legacy-balance-note">Includes imported balance</small>
                      )}
                    </span>
                    <span className="student-balance-actions">
                      {tab === "statements" && data.canPrint ? (
                        <a
                          className="fee-icon-action"
                          href={`/api/fees/students/${row.id}/statement?campusId=${encodeURIComponent(String(row.statement_campus_id || data.campusId))}`}
                          target="_blank"
                          rel="noreferrer"
                          title="View statement"
                          aria-label={`View statement for ${String(row.student_name)}`}
                        >
                          <span aria-hidden="true">👁️</span>
                        </a>
                      ) : (
                        <button
                          type="button"
                          className="fee-icon-action"
                          onClick={() => void openLedger(row.id,String(row.statement_campus_id || data.campusId))}
                          title="View complete fee ledger"
                          aria-label="View complete fee ledger"
                        >
                          👁
                        </button>
                      )}
                      {(tab === "statements" || tab === "balances") && data.canManage && (
                        <button
                          type="button"
                          className="fee-icon-action"
                          onClick={() => setManagingImportedStudent(row)}
                          title="Manage imported ledger rows"
                          aria-label={`Manage imported ledger for ${String(row.student_name)}`}
                        >
                          🗂️
                        </button>
                      )}
                      {tab === "balances" && data.canCollect && balance > 0 && (
                        <button
                          type="button"
                          className="fee-icon-action"
                          onClick={() =>
                            collectForStudent(
                              row.id,
                              String(row.next_invoice_id || ""),
                            )
                          }
                          title="Collect payment"
                          aria-label="Collect payment"
                        >
                          💳
                        </button>
                      )}
                      {tab === "balances" && data.canPrint && (
                        <a
                          className="fee-icon-action"
                          href={`/api/fees/students/${row.id}/statement?campusId=${encodeURIComponent(String(row.statement_campus_id || data.campusId))}`}
                          target="_blank"
                          rel="noreferrer"
                          title="Print fee statement"
                          aria-label="Print fee statement"
                        >
                          🖨
                        </a>
                      )}
                    </span>
                  </div>
                );
              })}
              {!balanceSearchActive && (
                <div className="student-balance-empty">
                  <b>Search to display student records</b>
                  <small>Click the search box to show students, then type to filter.</small>
                </div>
              )}
              {balanceSearchActive && !filteredBalances.length && (
                <div className="student-balance-empty">
                  <b>No matching students</b>
                  <small>Clear or change the search and filters.</small>
                </div>
              )}
            </div>
          </div>
        )}
        {tab === "invoices" &&
          (data.invoices.length ? (
            <SearchFirstList label="records"><div className="invoice-table">
              <div className="head">
                <span>Invoice</span>
                <span>Student</span>
                <span>Month / due</span>
                <span>Total</span>
                <span>Paid</span>
                <span>Balance</span>
                <span>Status</span>
                <span>Actions</span>
              </div>
              {data.invoices.map((v) => (
                <div key={v.id}>
                  <span>
                    <b>{v.invoice_number as string}</b>
                    <small>
                      {String(v.placement || v.class_name || "Unassigned")}
                    </small>
                  </span>
                  <span>
                    <b>{v.student_name as string}</b>
                    <small>{v.admission_number as string}</small>
                  </span>
                  <span>
                    {billingMonthLabel(v.billing_month)}
                    <small>Due {v.due_on as string}</small>
                  </span>
                  <span>
                    {data.canViewFinancial
                      ? money(v.total_amount)
                      : "Protected"}
                  </span>
                  <span>
                    {data.canViewFinancial ? money(v.paid_amount) : "—"}
                  </span>
                  <span>
                    {data.canViewFinancial ? money(v.balance_amount) : "—"}
                  </span>
                  <span>
                    <i className={String(v.status)}>{String(v.status)}</i>
                  </span>
                  <span>
                    <div className="invoice-quick-actions">
                      <button
                        type="button"
                        title="View student ledger"
                        onClick={() => void openLedger(String(v.student_id),String(v.campus_id||data.campusId))}
                      >
                        👁
                      </button>
                      {data.canCollect && Number(v.balance_amount) > 0 && (
                        <button
                          type="button"
                          title="Collect payment"
                          onClick={() =>
                            collectForStudent(String(v.student_id), v.id)
                          }
                        >
                          💳
                        </button>
                      )}
                    </div>
                    {data.canInvoice && (
                      <CrudActions
                        onEdit={
                          ["unpaid", "partial"].includes(String(v.status))
                            ? () => setEditing({ entity: "invoice", row: v })
                            : undefined
                        }
                        onDelete={
                          v.status !== "void"
                            ? () => remove("invoice", v, "Void this invoice")
                            : undefined
                        }
                        deleteLabel="Void invoice"
                      />
                    )}
                  </span>
                </div>
              ))}
            </div></SearchFirstList>
          ) : (
            <div className="academic-empty">
              <span>🧾</span>
              <h3>No monthly invoices yet</h3>
              <p>Generate invoices from active student fee assignments.</p>
              {data.canInvoice && (
                <button onClick={() => setTab("generate")}>
                  ＋ Generate invoices
                </button>
              )}
            </div>
          ))}
        {tab === "payments" &&
          (data.payments.length ? (
            <div className="payment-grid">
              {data.payments.map((v) => (
                <article key={v.id}>
                  <span>✅</span>
                  <div>
                    <small>{v.receipt_number as string}</small>
                    <h3>{v.student_name as string}</h3>
                    <p>
                      {v.invoice_number as string} ·{" "}
                      {String(v.payment_method).toUpperCase()} ·{" "}
                      {v.payment_date as string}
                    </p>
                  </div>
                  <b>{data.canViewFinancial ? money(v.amount) : "Protected"}</b>
                  <i className={`fee-record-status ${String(v.status)}`}>
                    {String(v.status)}
                  </i>
                  <a
                    href={`/api/fees/receipts/${v.id}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    🖨 Print receipt
                  </a>
                  {data.canCollect && v.status === "posted" && (
                    <button
                      className="fee-reverse-button"
                      onClick={() =>
                        remove("payment", v, "Reverse this payment")
                      }
                    >
                      ↩ Reverse
                    </button>
                  )}
                </article>
              ))}
            </div>
          ) : (
            <div className="academic-empty">
              <span>💳</span>
              <h3>No payments collected</h3>
              <p>
                Collected payments and their printable receipts will appear
                here.
              </p>
              {data.canCollect && (
                <button onClick={() => setTab("collect")}>
                  ＋ Collect payment
                </button>
              )}
            </div>
          ))}
        {tab === "generate" && (
          <div className="fee-forms">
            <form onSubmit={(e) => send(e, "generate_invoices")}>
              <header>
                <span>🧾</span>
                <div>
                  <h2>Create fee vouchers</h2>
                  <p>
                    Choose exactly who should receive the voucher, then review
                    its dates and charges before confirming.
                  </p>
                </div>
              </header>
              <input type="hidden" name="voucherScope" value={voucherScope} />
              <div
                className="voucher-scope-tabs"
                role="tablist"
                aria-label="Voucher recipients"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={voucherScope === "campus"}
                  className={voucherScope === "campus" ? "active" : ""}
                  onClick={() => setVoucherScope("campus")}
                >
                  <span data-module-tab-icon="" aria-hidden="true">🏫</span> By campus
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={voucherScope === "class"}
                  className={voucherScope === "class" ? "active" : ""}
                  onClick={() => setVoucherScope("class")}
                >
                  <span data-module-tab-icon="" aria-hidden="true">🎓</span> By grade / class
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={voucherScope === "student"}
                  className={voucherScope === "student" ? "active" : ""}
                  onClick={() => setVoucherScope("student")}
                >
                  <span data-module-tab-icon="" aria-hidden="true">👤</span> By student
                </button>
              </div>
              {voucherScope === "campus" && (
                <div className="voucher-campus-selector">
                  <label>
                    Select campus
                    <select name="campusId" value={voucherCampusId} onChange={(event) => setVoucherCampusId(event.target.value)} required>
                      <option value="">Choose a campus</option>
                      {!data.campusId&&<option value="">Select campus</option>}
                      {data.campuses.map((campus) => <option key={campus.id} value={campus.id}>{String(campus.name)}</option>)}
                    </select>
                  </label>
                  <label className="voucher-all-confirm">
                    <input type="checkbox" name="confirmCampus" required />
                    <span><b>Confirm campus-wide voucher creation</b><small>Create one voucher for every active student in this campus who has an active fee assignment.</small></span>
                  </label>
                </div>
              )}
              {voucherScope === "student" && (
                <VoucherStudentSearch
                  assignments={data.assignments}
                  students={data.students}
                  value={voucherStudentId}
                  onChange={setVoucherStudentId}
                />
              )}
              {voucherScope === "class" && (
                <fieldset className="voucher-class-selector">
                  <legend>Select classes / batches</legend>
                  {data.classes.map((classRow) => (
                    <label key={classRow.id}>
                      <input
                        type="checkbox"
                        name="classIds"
                        value={classRow.id}
                        checked={voucherClassIds.includes(classRow.id)}
                        onChange={(event) => setVoucherClassIds((current) => event.target.checked ? [...current, classRow.id] : current.filter((id) => id !== classRow.id))}
                      />
                      <span>{String(classRow.name)}</span>
                    </label>
                  ))}
                  {!data.classes.length && (
                    <p>No active classes are available.</p>
                  )}
                </fieldset>
              )}
              <label>
                Billing month
                <select
                  name="billingMonth"
                  defaultValue={defaultBillingMonth}
                  required
                >
                  {availableBillingMonths.map((month) => (
                    <option key={month.value} value={month.value}>
                      {month.label}
                    </option>
                  ))}
                </select>
              </label>
              <div>
                <label>
                  Issue date
                  <input
                    type="date"
                    name="issuedOn"
                    defaultValue={defaultIssueDate}
                    required
                  />
                </label>
                <label>
                  Due date
                  <input
                    type="date"
                    name="dueOn"
                    defaultValue={defaultDueDate}
                    min={defaultIssueDate}
                    required
                  />
                </label>
              </div>
              <label className="voucher-all-confirm">
                <input type="checkbox" name="applyAdvanceCredit" />
                <span>
                  <b>Apply available advance fee credit</b>
                  <small>
                    Use each selected student’s existing advance credit toward this voucher, up to its total. Any applied credit reduces the student’s credit balance and marks the voucher partly or fully paid; no new cash income is recorded.
                  </small>
                </span>
              </label>
              <fieldset className="fee-optional-charges">
                <legend>Additional charges for this voucher run</legend>
                {data.categories
                  .filter(
                    (category) =>
                      category.status === "active" &&
                      category.frequency !== "monthly" &&
                      data.items.some(
                        (item) => item.fee_category_id === category.id,
                      ),
                  )
                  .map((category) => (
                    <label key={category.id}>
                      <input
                        type="checkbox"
                        name="optionalCategoryIds"
                        value={category.id}
                      />
                      <span>
                        <b>{String(category.name)}</b>
                        <small>
                          {category.frequency === "annual"
                            ? "Charge once per academic year"
                            : category.frequency === "once"
                              ? "Charge once for the student"
                              : "Charge once in this quarter"}
                        </small>
                      </span>
                    </label>
                  ))}
                {!data.categories.some(
                  (category) =>
                    category.status === "active" &&
                    category.frequency !== "monthly" &&
                    data.items.some(
                      (item) => item.fee_category_id === category.id,
                    ),
                ) && (
                  <p>
                    No optional charges are configured in active fee structures.
                  </p>
                )}
              </fieldset>
              <section className="voucher-recipient-review" aria-label="Voucher recipient review">
                <header><span>👥</span><div><h3>Recipient review</h3><p>Verify the target group before creating vouchers.</p></div></header>
                {voucherScope === "campus" && <p><b>{String(data.campuses.find((campus) => campus.id === voucherCampusId)?.name || "Select a campus")}</b><small>{voucherCampusId === data.campusId ? `${data.assignments.filter((row) => row.status === "active").length} active fee assignments currently loaded` : "Eligible students will be securely loaded from the selected campus when you confirm."}</small></p>}
                {voucherScope === "class" && <p><b>{voucherClassIds.length} grade/class selection{voucherClassIds.length === 1 ? "" : "s"}</b><small>{data.assignments.filter((row) => row.status === "active" && voucherClassIds.includes(String(data.students.find((student) => student.id === row.student_id)?.class_id))).length} eligible students currently match.</small></p>}
                {voucherScope === "student" && <p><b>{String(data.assignments.find((row) => row.student_id === voucherStudentId)?.student_name || "Select a student")}</b><small>{String(data.assignments.find((row) => row.student_id === voucherStudentId)?.admission_number || "The selected student's fee package will be used.")}</small></p>}
              </section>
              <button disabled={!data.canInvoice}>
                Review and create vouchers
              </button>
            </form>
          </div>
        )}
        {tab === "collect" && <FeeCollectionSearchPanel onCollected={()=>void load()} onMessage={setMessage} initialVoucherNumber={paymentVoucherNumber} initialInvoiceId={paymentInvoiceId}/>}
        {tab === "late-fees" && (
          <div className="finance-split">
            <section>
              <h2>Late-fee rules</h2>
              {data.lateFeeRules.map((v) => (
                <article className="finance-list-card" key={v.id}>
                  <span>⏱️</span>
                  <div>
                    <b>{v.name as string}</b>
                    <small>
                      {v.grace_days as number} grace days ·{" "}
                      {v.calculation_type === "percentage"
                        ? `${v.value}%`
                        : money(v.value)}
                    </small>
                  </div>
                  <i className={`fee-record-status ${String(v.status)}`}>
                    {String(v.status)}
                  </i>
                  {data.canLateFees && (
                    <CrudActions
                      onEdit={() => setEditing({ entity: "late_rule", row: v })}
                      onToggle={() => toggle("late_rule", v)}
                      active={v.status === "active"}
                      onDelete={() =>
                        remove(
                          "late_rule",
                          v,
                          "Delete or archive this late-fee rule",
                        )
                      }
                    />
                  )}
                </article>
              ))}
              {!data.lateFeeRules.length && (
                <p className="finance-empty">No late-fee rules created.</p>
              )}
            </section>
            <div className="fee-forms compact">
              <form onSubmit={(e) => send(e, "create_late_fee_rule")}>
                <h2>Create late-fee rule</h2>
                <label>
                  Rule name
                  <input
                    name="name"
                    placeholder="Monthly overdue charge"
                    required
                  />
                </label>
                <div>
                  <label>
                    Calculation
                    <select name="calculationType">
                      <option value="fixed">Fixed amount</option>
                      <option value="percentage">Percentage</option>
                    </select>
                  </label>
                  <label>
                    Value
                    <input name="value" type="number" min="1" required />
                  </label>
                </div>
                <div>
                  <label>
                    Grace days
                    <input
                      name="graceDays"
                      type="number"
                      min="0"
                      max="90"
                      defaultValue="5"
                    />
                  </label>
                  <label>
                    Maximum amount
                    <input name="maximumAmount" type="number" min="0" />
                  </label>
                </div>
                <label>
                  Academic year
                  <select name="academicYearId">
                    <option value="">All years</option>
                    {data.academicYears.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button disabled={!data.canLateFees}>Save rule</button>
              </form>
              <form onSubmit={(e) => send(e, "apply_late_fees")}>
                <h2>Apply late fees</h2>
                <label>
                  Rule
                  <select name="ruleId" required>
                    <option value="">Select rule</option>
                    {data.lateFeeRules
                      .filter((v) => v.status === "active")
                      .map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Apply as of
                  <input name="appliedOn" type="date" required />
                </label>
                <button disabled={!data.canLateFees}>
                  Apply to eligible invoices
                </button>
              </form>
            </div>
          </div>
        )}
        {tab === "expenses" && (
          <div className="expense-workspace">
            <nav className="expense-tabs" aria-label="Expense and income registers">
              {[
                ["expenses", "Expense entries"],
                ["income", "Income entries"],
                ["expense_categories", "Expense categories"],
                ["income_categories", "Income categories"],
              ].map(([key, label]) => (
                <button key={key} type="button" className={expenseView === key ? "active" : ""} onClick={() => setExpenseView(key as typeof expenseView)}>
                  {label}
                </button>
              ))}
            </nav>
            <SearchFirstList key={`${expenseView}-${expenseFilter}`} label={expenseView === "expenses" ? "expenses" : "records"} initialBrowse={expenseView === "expenses" || expenseView === "income"} placeholder="Search date, code, reference, description, account or creator…"><section className="expense-register-panel">
              <header>
                <div>
                  <h2>{expenseView === "expenses" ? "Expense register" : expenseView === "income" ? "Income register" : expenseView === "expense_categories" ? "Expense categories" : "Income categories"}</h2>
                  <p>{expenseView === "expenses" || expenseView === "income" ? "View and manage posted register entries." : "Manage the categories available when recording transactions."}</p>
                </div>
                {data.canManageExpenses && (
                  <div className="flex flex-wrap gap-2">
                    {(expenseView === "expenses" || expenseView === "income") && (
                      <button type="button" className="expense-add-button" disabled={saving} onClick={() => void restoreVoids(expenseView === "expenses" ? "expense" : "income")}>
                        ↶ Restore nonduplicate void {expenseView === "expenses" ? "expenses" : "income"}
                      </button>
                    )}
                    <button type="button" className="expense-add-button" onClick={() => { if (expenseView === "expenses") { setExpenseTransactionType("cash"); setExpenseAccountId(""); } setCreateMode(expenseView === "expenses" ? "expense" : expenseView === "income" ? "income" : expenseView === "expense_categories" ? "expense_category" : "income_category"); }}>
                      ＋ {expenseView === "expenses" ? "New transaction" : expenseView === "income" ? "Record income" : "Add category"}
                    </button>
                  </div>
                )}
              </header>
              {expenseView === "expenses" && <>
              <nav className="expense-transaction-tabs" aria-label="Filter expense transactions">
                {([["all", "Recent expenses"], ["cash", "Cash transactions"], ["bank", "Bank transactions"]] as const).map(([key, label]) => <button key={key} type="button" className={expenseFilter === key ? "active" : ""} onClick={() => setExpenseFilter(key)}>{label}</button>)}
              </nav>
              <div className="expense-register-cards">
                {data.expenses.filter((v) => {
                  if (expenseFilter === "all") return true;
                  const account = data.financialAccounts.find((a) => a.id === v.financial_account_id);
                  const kind = String(account?.account_type || v.payment_method || "").toLowerCase();
                  return kind.includes(expenseFilter);
                }).map((v) => (
                  <article
                    className="finance-list-card expense"
                    key={v.id}
                    data-search-text={`${v.expense_date || ""} ${v.category_code || ""} ${v.reference_number || ""} ${v.description || ""} ${v.account_name || ""} ${v.payee || ""} ${v.created_by_name || ""} ${v.payment_method || ""} ${v.status || ""}`}
                  >
                    <span aria-hidden="true">🧾</span>
                    <div className="expense-register-card-copy">
                      <b>{String(v.payee || v.category_name || "Expense")}</b>
                      <small>{String(v.expense_date || "—")} · {String(v.category_name || v.category_code || "Uncategorised")} · Code: {String(v.category_code || "—")} · Ref: {String(v.reference_number || "—")}</small>
                      <small>{String(v.description || "No description recorded")}</small>
                      <small>Account: {String(v.account_name || "Unallocated")} · {String(v.payment_method || "—").replaceAll("_", " ")} · Created by {String(v.created_by_name || "—")} · {financeDateTime(v.created_at)} · Updated {financeDateTime(v.updated_at)}</small>
                    </div>
                    <strong>{data.canViewFinancial ? money(v.amount) : "Protected"}</strong>
                    <i className={`fee-record-status ${String(v.status)}`}>{String(v.status)}</i>
                    <CrudActions
                      onView={() => setViewingEntry({ kind: "expense", row: v })}
                      onEdit={data.canManageExpenses && v.status !== "void" ? () => setEditing({ entity: "expense", row: v }) : undefined}
                      onDelete={data.canManageExpenses && v.status !== "void" ? () => remove("expense", v, "Void this expense") : undefined}
                      deleteLabel="Void expense"
                    />
                  </article>
                ))}
              </div>
              {!data.expenses.length && (
                <p className="finance-empty">
                  No expenses recorded for this campus.
                </p>
              )}
              </>}
              {expenseView === "income" && <>
              {data.incomeEntries.map((v) => (
                <article className="finance-list-card income" key={v.id}>
                  <span>💰</span>
                  <div>
                    <b>{v.received_from as string}</b>
                    <small>
                      {v.income_date as string} ·{" "}
                      {String(v.income_type).replaceAll("_", " ")} ·{" "}
                      {v.description as string}
                    </small>
                  </div>
                  <strong>
                    {data.canViewFinancial ? money(v.amount) : "Protected"}
                  </strong>
                  <i className={`fee-record-status ${String(v.status)}`}>
                    {String(v.status)}
                  </i>
                  <CrudActions
                    onView={() => setViewingEntry({
                      kind: "income",
                      row: {
                        ...v,
                        account_name: data.financialAccounts.find((account) => account.id === v.financial_account_id)?.name,
                        income_category_name: data.incomeCategories.find((category) => category.code === v.income_type)?.name,
                      },
                    })}
                    onEdit={data.canManageExpenses && v.status !== "void" ? () => setEditing({ entity: "income", row: v }) : undefined}
                    onDelete={data.canManageExpenses && v.status !== "void" ? () => remove("income", v, "Void this income entry") : undefined}
                    deleteLabel="Void income entry"
                  />
                </article>
              ))}
              {!data.incomeEntries.length && (
                <p className="finance-empty">
                  No additional income recorded for this campus.
                </p>
              )}
              </>}
              {(expenseView === "expense_categories" || expenseView === "income_categories") && (
                <div className="expense-category-register">
                {(expenseView === "expense_categories" ? data.expenseCategories : data.incomeCategories).map((v) => (
                  <article key={v.id}>
                    <div>
                      <b>{v.name as string}</b>
                      <small>{v.code as string}</small>
                    </div>
                    <i className={`fee-record-status ${String(v.status)}`}>
                      {String(v.status)}
                    </i>
                    {data.canManageExpenses && (
                      <CrudActions
                        onEdit={() =>
                          setEditing({ entity: expenseView === "expense_categories" ? "expense_category" : "income_category", row: v })
                        }
                        onToggle={() => toggle(expenseView === "expense_categories" ? "expense_category" : "income_category", v)}
                        active={v.status === "active"}
                        onDelete={() =>
                          remove(
                            expenseView === "expense_categories" ? "expense_category" : "income_category",
                            v,
                            `Delete or archive this ${expenseView === "expense_categories" ? "expense" : "income"} category`,
                          )
                        }
                      />
                    )}
                  </article>
                ))}
                {!(expenseView === "expense_categories" ? data.expenseCategories : data.incomeCategories).length && <p className="finance-empty">No categories created yet.</p>}
                </div>
              )}
            </section></SearchFirstList>
          </div>
        )}
        {tab === "reports" && (
          <div className="financial-report">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void load(reportFrom, reportTo);
              }}
            >
              <label>
                From
                <input
                  type="date"
                  value={reportFrom}
                  onChange={(e) => setReportFrom(e.target.value)}
                  required
                />
              </label>
              <label>
                To
                <input
                  type="date"
                  value={reportTo}
                  onChange={(e) => setReportTo(e.target.value)}
                  required
                />
              </label>
              <button disabled={!data.canViewReports}>Run report</button>
            </form>
            <SearchFirstList label="records"><div className="invoice-table finance-report-table">
              <div className="head">
                <span>Month</span>
                <span>Billed</span>
                <span>Collected</span>
                <span>Other income</span>
                <span>Expenses</span>
                <span>Outstanding</span>
                <span>Net cash</span>
              </div>
              {data.report.map((v) => (
                <div key={v.period as string}>
                  <span>
                    <b>{v.period as string}</b>
                  </span>
                  <span>{money(v.billed)}</span>
                  <span>{money(v.collected)}</span>
                  <span>{money(v.other_income)}</span>
                  <span>{money(v.expenses)}</span>
                  <span>{money(v.outstanding)}</span>
                  <span>
                    <b>{money(v.net)}</b>
                  </span>
                </div>
              ))}
            </div></SearchFirstList>
            <div className="report-actions">
              <a
                className={!data.canExportFinance ? "disabled" : ""}
                href={`/api/fees/reports/export?format=csv&from=${reportFrom || data.reportFrom}&to=${reportTo || data.reportTo}`}
              >
                ⬇ Export CSV
              </a>
              <a
                className={!data.canExportFinance ? "disabled" : ""}
                target="_blank"
                rel="noreferrer"
                href={`/api/fees/reports/export?format=print&from=${reportFrom || data.reportFrom}&to=${reportTo || data.reportTo}`}
              >
                🖨 Printable report
              </a>
            </div>
            {!data.report.length && (
              <p className="finance-empty">
                No financial activity in the selected period.
              </p>
            )}
          </div>
        )}
        {tab === "accounts" && (
          <div className="finance-split accounts-overview">
            <section>
              <h2>Cash and bank summary</h2>
              <div className="account-balance-grid">{data.accountSummaries.map((v) => (
                <article className={`account-summary-card account-balance-card ${v.account_type === 'cash'?'account-cash':'account-bank'}`} key={v.id}>
                  <header className="account-balance-heading"><div className="account-balance-identity"><small>{v.account_type==='cash'?'CASH ACCOUNT':'BANK ACCOUNT'}</small><h3>{v.name as string}</h3><p>{String(v.code)} · {String(v.bank_name || (v.account_type==='cash'?'School cash account':'School bank account'))}</p></div><AccountArtwork cash={v.account_type==='cash'}/></header>
                  <div className="account-balance-hero"><span>Current balance</span><strong>{data.canViewFinancial?money(v.current_balance):'Protected'}</strong></div>
                  <dl className="account-balance-movement"><div><dt><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 4v16M5 11l7-7 7 7"/></svg> Inflow</dt><dd>{data.canViewFinancial?money(v.period_inflow):'Protected'}</dd></div><div><dt><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 20V4M5 13l7 7 7-7"/></svg> Outflow</dt><dd>{data.canViewFinancial?money(v.period_outflow):'Protected'}</dd></div></dl>
                  <footer className="account-balance-footer"><i className={`fee-record-status ${String(v.status)}`}>{String(v.status)}</i>{data.canManageAccounts&&<CrudActions onEdit={()=>setEditing({entity:'account',row:v})} onToggle={()=>toggle('account',v)} active={v.status==='active'} onDelete={()=>remove('account',v,'Delete or archive this financial account')}/>}</footer>
                </article>
              ))}</div>
              {!data.accountSummaries.length && (
                <p className="finance-empty">
                  Create the first cash or bank account.
                </p>
              )}
            </section>
            <div className="fee-forms compact">
              <form onSubmit={(e) => send(e, "create_financial_account")}>
                <h2>Create financial account</h2>
                <label>
                  Account name
                  <input name="name" placeholder="Main cash counter" required />
                </label>
                <div>
                  <label>
                    Code
                    <input name="code" placeholder="CASH-MAIN" required />
                  </label>
                  <label>
                    Type
                    <select name="accountType">
                      <option value="cash">Cash</option>
                      <option value="bank">Bank</option>
                    </select>
                  </label>
                </div>
                <label>
                  Bank name
                  <input
                    name="bankName"
                    placeholder="Required only for bank accounts"
                  />
                </label>
                <label>
                  Masked account number
                  <input name="accountNumberMasked" placeholder="•••• 1234" />
                </label>
                <label>
                  Opening balance
                  <input name="openingBalance" type="number" defaultValue="0" />
                </label>
                <label className="check-line">
                  <input type="checkbox" name="schoolWide" /> Available to all
                  campuses
                </label>
                <button disabled={!data.canManageAccounts}>
                  Create account
                </button>
              </form>
            </div>
          </div>
        )}
        {tab === "partnership" && (
          <PartnershipAccountsPanel campusId={data.campusId} canManage={data.canManageAccounts} />
        )}
        {tab === "approvals" && (
          <SearchFirstList label="records"><div className="approval-list">
            <header>
              <div>
                <h2>Financial approvals</h2>
                <p>
                  Another finance approver must review the request when one is
                  available. A sole approver can proceed with an audited
                  override.
                </p>
              </div>
              <span>
                {
                  data.approvalRequests.filter((v) => v.status === "pending")
                    .length
                }{" "}
                pending
              </span>
            </header>
            {data.approvalRequests.map((v) => (
              <article key={v.id}>
                <span>
                  {v.status === "pending"
                    ? "⏳"
                    : v.status === "approved"
                      ? "✅"
                      : "⛔"}
                </span>
                <div>
                  <b>{v.payee as string}</b>
                  <small>
                    {v.expense_date as string} · {v.category_name as string} ·
                    Requested by {v.requested_by_name as string}
                  </small>
                  <p>{v.description as string}</p>
                </div>
                <strong>
                  {data.canViewFinancial ? money(v.amount) : "Protected"}
                </strong>
                {v.status === "pending" && data.canApproveFinance && (
                  <div className="approval-actions">
                    <button
                      onClick={() => void decide(v.id, "approve_expense")}
                    >
                      Approve
                    </button>
                    <button
                      className="reject"
                      onClick={() => void decide(v.id, "reject_expense")}
                    >
                      Reject
                    </button>
                  </div>
                )}
                {v.status !== "pending" && (
                  <i className={String(v.status)}>{String(v.status)}</i>
                )}
              </article>
            ))}
            {!data.approvalRequests.length && (
              <p className="finance-empty">No financial approval requests.</p>
            )}
          </div></SearchFirstList>
        )}
        {tab === "structures" && data.canCopyMainStructures && <StandardFeeStructures onSaved={()=>void load()}/>}
        {tab === "structures" && data.canCopyMainStructures && <section aria-label="Copy Main Campus fee structures" className="finance-form">
          <div><h3>Copy Main Campus fee structures</h3><p>Compare configured fee plans across non-archived academic years. Existing Hadi plans, student assignments and vouchers are not changed.</p></div>
          <button type="button" onClick={()=>void previewMainFees()} disabled={copyBusy}>{copyPreview?"Refresh fee comparison":"Preview Main Campus fee structures"}</button>
          {copyPreview && <div>
            <h4>{copyPreview.source} to {copyPreview.target}</h4>
            {!copyPreview.rows.length && <p>No active Main Campus fee structures with fee items were found.</p>}
            <ol>{copyPreview.rows.map(row=><li key={row.sourceId}><b>{row.year} · {row.className} · {row.name}</b> — {({copy:"Ready to copy",shared:"Already shared",matched:"Matches Hadi",conflict:"Existing Hadi plan differs; left unchanged",unmapped:"No matching Hadi class"} as Record<string,string>)[row.status]}
              <br/><small>{row.items.map(item=>`${item.name}: ${money(item.amount)}`).join(" · ")}</small></li>)}</ol>
            {copyPreview.token && copyPreview.rows.some(row=>row.status==="copy") && <button type="button" disabled={copyBusy} onClick={()=>void copyMainFees()}>Copy missing fee structures</button>}
          </div>}
        </section>}
        {tab === "structures" &&
          (data.structures.length ? (
            <SearchFirstList label="records"><div className="fee-structure-grid">
              {data.structures.map((v) => (
                <article key={v.id}>
                  <header>
                    <span>📋</span>
                    <div>
                      <small>{v.code as string}</small>
                      <h3>{v.name as string}</h3>
                    </div>
                    <b>
                      {data.canViewFinancial
                        ? `${money(v.monthly_amount)} / month`
                        : "Protected"}
                    </b>
                    {data.canManage && (
                      <CrudActions
                        onEdit={() =>
                          setEditing({ entity: "structure", row: v })
                        }
                        onToggle={() => toggle("structure", v)}
                        active={v.status === "active"}
                        onDelete={() =>
                          remove(
                            "structure",
                            v,
                            "Delete or archive this fee structure",
                          )
                        }
                      />
                    )}
                  </header>
                  <p>
                    {String(v.class_name || "All classes")} ·{" "}
                    {String(v.campus_name || "School-wide")}
                  </p>
                  <small>
                    {v.academic_year_name as string} · Due by day{" "}
                    {v.due_day as number}
                  </small>
                  <div>
                    {data.items
                      .filter((i) => i.fee_structure_id === v.id)
                      .map((i) => (
                        <span key={i.id}>
                          <span>
                            {i.category_name as string}
                            <small>
                              {i.frequency === "monthly"
                                ? "Added automatically every month"
                                : i.frequency === "annual"
                                  ? "Optional · once per academic year"
                                  : i.frequency === "once"
                                    ? "Optional · once per student"
                                    : "Optional · once per quarter"}
                            </small>
                          </span>
                          <b>{data.canViewFinancial ? money(i.amount) : "—"}</b>
                          {data.canManage && (
                            <CrudActions
                              onEdit={() =>
                                setEditing({ entity: "item", row: i })
                              }
                              onDelete={() =>
                                remove("item", i, "Delete this fee item")
                              }
                            />
                          )}
                        </span>
                      ))}
                  </div>
                  {data.canManage && (
                    <form onSubmit={(e) => send(e, "add_item")}>
                      <input type="hidden" name="structureId" value={v.id} />
                      <select name="categoryId" required>
                        <option value="">Add category</option>
                        {data.categories
                          .filter((c) => c.status === "active")
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                      </select>
                      <input
                        name="amount"
                        type="number"
                        min="0"
                        placeholder="Amount"
                        required
                      />
                      <button>Save item</button>
                    </form>
                  )}
                </article>
              ))}
            </div></SearchFirstList>
          ) : (
            <div className="academic-empty">
              <span>📋</span>
              <h3>No fee structures yet</h3>
              <p>Create the first academic-year fee structure.</p>
              {data.canManage && (
                <button onClick={() => setTab("setup")}>
                  ＋ Create fee structure
                </button>
              )}
            </div>
          ))}
        {tab === "categories" &&
          (data.categories.length ? (
            <SearchFirstList label="records"><div className="fee-category-list">
              {data.categories.map((v) => (
                <article key={v.id}>
                  <span>
                    {v.frequency === "monthly"
                      ? "🗓️"
                      : v.refundable
                        ? "🔐"
                        : "🏷️"}
                  </span>
                  <div>
                    <h3>{v.name as string}</h3>
                    <p>
                      {v.code as string} · {String(v.frequency)}
                    </p>
                  </div>
                  <b>{v.refundable ? "Refundable" : "Non-refundable"}</b>
                  <i className={`fee-record-status ${String(v.status)}`}>
                    {String(v.status)}
                  </i>
                  {data.canManage && (
                    <CrudActions
                      onEdit={() => setEditing({ entity: "category", row: v })}
                      onToggle={() => toggle("category", v)}
                      active={v.status === "active"}
                      onDelete={() =>
                        remove(
                          "category",
                          v,
                          "Delete or archive this fee category",
                        )
                      }
                    />
                  )}
                </article>
              ))}
            </div></SearchFirstList>
          ) : (
            <div className="academic-empty">
              <span>🧩</span>
              <h3>No fee categories</h3>
              <p>Add tuition, admission, transport or other fee categories.</p>
            </div>
          ))}
        {tab === "categories" && data.canManage && (
          <form
            className="fee-inline-form"
            onSubmit={(e) => send(e, "create_category")}
          >
            <h3>Add fee category</h3>
            <p className="fee-category-guidance">
              A category identifies the type of charge. Set its PKR amount later
              under <b>Fee Structures</b>.
            </p>
            <label>
              Category name
              <input name="name" placeholder="Monthly Fee 2027" required />
            </label>
            <label>
              Category code
              <input
                name="code"
                placeholder="TUITION-2027"
                pattern="[A-Za-z][A-Za-z0-9-]*"
                title="Start with a letter; use letters, numbers or hyphens"
                required
              />
              <small>Not an amount</small>
            </label>
            <label>
              Frequency
              <select name="frequency">
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="annual">Annual</option>
                <option value="once">One time</option>
              </select>
            </label>
            <label>
              <input type="checkbox" name="refundable" /> Refundable
            </label>
            <button>Add category</button>
          </form>
        )}
        {tab === "assignments" &&
          (data.assignments.length ? (
            <SearchFirstList label="records"><div className="fee-assignment-table">
              <div className="head">
                <span>Student</span>
                <span>Fee structure</span>
                <span>Monthly fee</span>
                <span>Concession</span>
                <span>Effective from</span>
                <span>Status / actions</span>
              </div>
              {data.assignments.map((v) => (
                <div key={v.id}>
                  <span>
                    <b>{v.student_name as string}</b>
                    <small>{v.admission_number as string}</small>
                  </span>
                  <span>{v.structure_name as string}</span>
                  <span>
                    {data.canViewFinancial
                      ? money(v.monthly_amount)
                      : "Protected"}
                    <small>
                      {Number(v.optional_amount || 0) > 0
                        ? `${money(v.optional_amount)} available as optional charges`
                        : "No optional charges"}
                    </small>
                  </span>
                  <span>
                    {v.discount_type === "none"
                      ? "None"
                      : `${v.discount_value} ${v.discount_type === "percentage" ? "%" : "PKR"}`}
                    <small>{v.discount_reason as string}</small>
                  </span>
                  <span>{v.starts_on as string}</span>
                  <span className="fee-row-actions">
                    <i className={`fee-record-status ${String(v.status)}`}>
                      {String(v.status)}
                    </i>
                    {data.canAssign && (
                      <CrudActions
                        onEdit={() =>
                          setEditing({ entity: "assignment", row: v })
                        }
                        onToggle={() => toggle("assignment", v)}
                        active={v.status === "active"}
                        onDelete={() =>
                          remove(
                            "assignment",
                            v,
                            "Delete or archive this fee assignment",
                          )
                        }
                      />
                    )}
                  </span>
                </div>
              ))}
            </div></SearchFirstList>
          ) : (
            <div className="academic-empty">
              <span>🎓</span>
              <h3>No student fee assignments</h3>
              <p>Assign a suitable structure to each enrolled student.</p>
              {data.canAssign && (
                <button onClick={() => setTab("assign")}>
                  ＋ Assign student fee
                </button>
              )}
            </div>
          ))}
        {tab === "setup" && (
          <div className="fee-forms">
            <form onSubmit={(e) => send(e, "create_structure")}>
              <header>
                <span>📋</span>
                <div>
                  <h2>Create fee structure</h2>
                  <p>Set the academic scope and monthly due-date rules.</p>
                </div>
              </header>
              <label>
                Structure name
                <input
                  name="name"
                  placeholder="Grade 1 Standard Fee"
                  required
                />
              </label>
              <div>
                <label>
                  Code
                  <input name="code" placeholder="G1-2026" required />
                </label>
                <label>
                  Academic year
                  <select name="academicYearId" required>
                    <option value="">Select year</option>
                    {data.academicYears.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div>
                <label>
                  Class scope
                  <select name="classId">
                    <option value="">All classes</option>
                    {data.classes.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Effective from
                  <input name="effectiveFrom" type="date" required />
                </label>
                <label>
                  Monthly due day
                  <input
                    name="dueDay"
                    type="number"
                    min="1"
                    max="28"
                    defaultValue="10"
                  />
                </label>
              </div>
              <button disabled={!data.canManage}>Create structure</button>
            </form>
          </div>
        )}
        {tab === "assign" && (
          <div className="fee-forms">
            <form onSubmit={(e) => send(e, "assign_student")}>
              <header>
                <span>🎓</span>
                <div>
                  <h2>Assign student fee</h2>
                  <p>
                    The structure must match the student&apos;s academic year
                    and class.
                  </p>
                </div>
              </header>
              <label>
                Student
                <select name="studentId" required>
                  <option value="">Select enrolled student</option>
                  {data.students.map((v) => (
                    <option key={v.id} value={v.id}>
                      {String(v.student_name ?? "")} ·{" "}
                      {String(v.admission_number ?? "")} ·{" "}
                      {String(v.placement || v.class_name || "Unassigned")}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Fee structure
                <select name="structureId" required>
                  <option value="">Select structure</option>
                  {data.structures
                    .filter((v) => v.status === "active")
                    .map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} · {String(v.class_name || "All classes")}
                      </option>
                    ))}
                </select>
              </label>
              <div>
                <label>
                  Discount type
                  <select name="discountType">
                    <option value="none">No discount</option>
                    <option value="fixed">Fixed amount</option>
                    <option value="percentage">Percentage</option>
                  </select>
                </label>
                <label>
                  Discount value
                  <input
                    name="discountValue"
                    type="number"
                    min="0"
                    defaultValue="0"
                  />
                </label>
                <label>
                  Effective from
                  <input name="startsOn" type="date" required />
                </label>
              </div>
              <label>
                Discount reason
                <input
                  name="discountReason"
                  placeholder="Sibling concession, scholarship, staff child…"
                />
              </label>
              <button disabled={!data.canAssign}>Assign fee structure</button>
              {!unassigned.length && (
                <small>
                  All currently enrolled students already have an assignment;
                  saving updates an existing assignment.
                </small>
              )}
            </form>
          </div>
        )}
      </section>
      {createMode && (
        <div className="fee-modal-overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setCreateMode(null); }}>
          <section className="fee-edit-modal" role="dialog" aria-modal="true" aria-label={createMode.replaceAll("_", " ")}>
            <header>
              <div>
                <small>Income and expense management</small>
                <h2>{createMode === "expense" ? "New transaction" : createMode === "income" ? "Record income" : createMode === "expense_category" ? "Add expense category" : "Add income category"}</h2>
                <p>Complete the details and save without leaving the register.</p>
              </div>
              <button type="button" onClick={() => setCreateMode(null)} aria-label="Close">×</button>
            </header>
            <form onSubmit={(e) => send(e, createMode === "expense" ? "record_expense" : createMode === "income" ? "record_income" : createMode === "expense_category" ? "create_expense_category" : "create_income_category")}>
              <div className="fee-edit-scroll">
                {createMode === "expense" && <>
                  <div className="expense-entry-type span-2" role="group" aria-label="Transaction account type"><button type="button" className={expenseTransactionType === "cash" ? "active" : ""} onClick={() => { setExpenseTransactionType("cash"); setExpenseAccountId(""); }}>Cash transaction</button><button type="button" className={expenseTransactionType === "bank" ? "active" : ""} onClick={() => { setExpenseTransactionType("bank"); setExpenseAccountId(""); }}>Bank transaction</button></div>
                  <label>Code · Category<select name="categoryId" required><option value="">Select expense code</option>{data.expenseCategories.filter((v) => v.status === "active").map((v) => <option key={v.id} value={v.id}>{String(v.code)} · {String(v.name)}</option>)}</select></label>
                  <label>Date<input name="expenseDate" type="date" defaultValue={localDateValue(new Date())} required /></label>
                  <label>Amount<input name="amount" type="number" min="1" required /></label>
                  <label>Paid to<input name="payee" required /></label>
                  <label className="span-2">Description<input name="description" required /></label>
                  <label>{expenseTransactionType === "cash" ? "Cash Account Name" : "Bank Account Name"}<select name="financialAccountId" value={expenseAccountId} onChange={(e) => setExpenseAccountId(e.target.value)} required><option value="">Select {expenseTransactionType} account</option>{data.financialAccounts.filter((v) => v.status === "active" && String(v.account_type).toLowerCase() === expenseTransactionType).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
                  <label>Method<select key={expenseTransactionType} name="paymentMethod" defaultValue={expenseTransactionType}><option value="cash">Cash</option><option value="bank">Bank transfer</option><option value="card">Card</option><option value="online">Online</option><option value="cheque">Cheque</option></select></label>
                  <label>Reference<input name="referenceNumber" /></label>
                </>}
                {createMode === "income" && <>
                  <label>Income category<select name="incomeType" required><option value="">Select category</option>{data.incomeCategories.filter((v) => v.status === "active").map((v) => <option key={v.id} value={String(v.code)}>{v.name}</option>)}</select></label>
                  <label>Date<input name="incomeDate" type="date" defaultValue={localDateValue(new Date())} required /></label>
                  <label>Amount<input name="amount" type="number" min="1" required /></label>
                  <label>Received from<input name="receivedFrom" required /></label>
                  <label className="span-2">Description<input name="description" required /></label>
                  <label>Receive into account<select name="financialAccountId" required><option value="">Select cash or bank account</option>{data.financialAccounts.filter((v) => v.status === "active").map((v) => <option key={v.id} value={v.id}>{v.name} · {String(v.account_type ?? "")}</option>)}</select></label>
                  <label>Method<select name="paymentMethod"><option value="cash">Cash</option><option value="bank">Bank transfer</option><option value="card">Card</option><option value="online">Online</option><option value="cheque">Cheque</option></select></label>
                  <label>Reference<input name="referenceNumber" /></label>
                </>}
                {(createMode === "expense_category" || createMode === "income_category") && <>
                  <label>Name<input name="name" placeholder={createMode === "expense_category" ? "Utilities" : "Asset sale"} required /></label>
                  <label>Code<input name="code" placeholder={createMode === "expense_category" ? "UTILITIES" : "asset_sale"} required /></label>
                </>}
              </div>
              <footer><button type="button" onClick={() => setCreateMode(null)}>Cancel</button><button type="submit">Save</button></footer>
            </form>
          </section>
        </div>
      )}
      {editing && (
        <FeeEditor
          editing={editing}
          data={data}
          saving={saving}
          onClose={() => setEditing(null)}
          onSave={(payload) =>
            void mutate("PATCH", editing.entity, editing.row, payload)
          }
        />
      )}
      {viewingEntry && (
        <FinancialEntryViewModal
          entry={viewingEntry}
          canViewFinancial={data.canViewFinancial}
          onClose={() => setViewingEntry(null)}
        />
      )}
      {ledgerOpen && (
        <StudentLedgerModal
          ledger={ledger}
          loading={ledgerLoading}
          canPrint={data.canPrint}
          onClose={() => {
            setLedgerOpen(false);
            setLedger(null);
          }}
        />
      )}
      {managingImportedStudent && (
        <ImportedLedgerManager
          studentId={String(managingImportedStudent.id)}
          onClose={() => setManagingImportedStudent(null)}
          onChanged={() => void load()}
        />
      )}
    </div>
  );
}

function AccountArtwork({cash}:{cash:boolean}){return <svg className="account-artwork" aria-hidden="true" focusable="false" width="112" height="88" viewBox="0 0 112 88" fill="none"><circle cx="62" cy="42" r="36" fill="currentColor" opacity=".07"/><circle cx="93" cy="14" r="4" fill="currentColor" opacity=".25"/><path d="M10 70h93" stroke="currentColor" opacity=".2" strokeLinecap="round"/>{cash?<g stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="20" y="24" width="64" height="37" rx="6" fill="currentColor" fillOpacity=".08"/><rect x="28" y="18" width="64" height="37" rx="6" fill="currentColor" fillOpacity=".08"/><path d="M36 30a5 5 0 0 0 5-5h38a5 5 0 0 0 5 5v13a5 5 0 0 0-5 5H41a5 5 0 0 0-5-5Z" opacity=".55"/><circle cx="60" cy="36" r="9"/><path d="M56 39c2 2 7 1 7-1 0-3-7-1-7-4 0-2 5-3 7-1M60 30v13"/><ellipse cx="84" cy="61" rx="13" ry="5" fill="currentColor" fillOpacity=".12"/><path d="M71 61v7c0 3 26 3 26 0v-7M72 65c6 3 18 3 24 0"/></g>:<g stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m24 30 34-18 34 18v7H24Z" fill="currentColor" fillOpacity=".09"/><circle cx="58" cy="27" r="4"/><path d="M30 39v24m14-24v24m28-24v24m14-24v24M27 39h6m8 0h6m22 0h6m8 0h6M27 63h6m8 0h6m22 0h6m8 0h6M54 39v24h8V39Z"/><path d="M23 64h70v7H23Z" fill="currentColor" fillOpacity=".12"/></g>}</svg>}
