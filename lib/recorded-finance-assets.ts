type StaffAsset = { balance?: unknown; instrument_type?: unknown };

export function summarizeRecordedAssets(receivables: number, bank: number, cash: number | null, outstanding: StaffAsset[]) {
  let employeeAdvanceReceivable = 0, employeeLoanReceivable = 0;
  for (const entry of outstanding) {
    const amount = Math.max(0, Number(entry.balance) || 0);
    if (entry.instrument_type === "loan") employeeLoanReceivable += amount;
    else employeeAdvanceReceivable += amount;
  }
  // Imported staff history is an evidence source, not an additional asset.
  const recordedAssets = Math.round((receivables + bank + (cash ?? 0) + employeeAdvanceReceivable + employeeLoanReceivable) * 100) / 100;
  return { recordedAssets, employeeAdvanceReceivable, employeeLoanReceivable };
}
