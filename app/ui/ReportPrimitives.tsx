import type { ReactNode } from "react";
export function ReportMetric({ label, value }: { label: string; value: ReactNode }) {
  return <article className="lms-report-metric"><small>{label}</small><strong>{value}</strong></article>;
}
export function ReportTable({ columns, rows }: { columns: Record<string, string>; rows: Record<string, string | number | null>[] }) {
  const cells = Object.entries(columns);
  return <div className="lms-report-table-wrap" role="region" aria-label="Report results" tabIndex={0}><table className="lms-report-table"><thead><tr>{cells.map(([key, label]) => <th key={key} scope="col">{label}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={index}>{cells.map(([key]) => <td key={key}>{row[key] ?? "—"}</td>)}</tr>)}</tbody></table></div>;
}
