/** Unscored draft entries are missing evidence, not zero marks. Real scored zeros count. */
export function gradebookAverage(entries:ReadonlyArray<{percentage?:unknown;status?:unknown}>):number|null{
 const scored=entries.filter(row=>['graded','moderated','published'].includes(String(row.status))&&row.percentage!==null&&row.percentage!==undefined&&row.percentage!==''&&Number.isFinite(Number(row.percentage)));
 return scored.length?Math.round(scored.reduce((sum,row)=>sum+Number(row.percentage),0)/scored.length):null;
}
