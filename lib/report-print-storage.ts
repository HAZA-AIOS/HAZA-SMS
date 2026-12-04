import type {D1Database} from "@cloudflare/workers-types";
import {defaultReportPrintDesign,validateReportPrintDesign,type ReportPrintDesign} from "./report-print-design";
export async function ensureReportPrintLayouts(db:D1Database){
  await db.prepare(`CREATE TABLE IF NOT EXISTS report_print_layouts(
    id TEXT PRIMARY KEY,organization_id TEXT NOT NULL,campus_id TEXT NOT NULL DEFAULT '',report_key TEXT NOT NULL,
    name TEXT NOT NULL,config_json TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1,is_default INTEGER NOT NULL DEFAULT 0,
    archived_at INTEGER,updated_by TEXT NOT NULL,updated_at INTEGER NOT NULL DEFAULT (unixepoch()*1000))`).run();
  await db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS report_print_layout_default ON report_print_layouts(organization_id,campus_id,report_key) WHERE is_default=1 AND archived_at IS NULL`).run();
}
export async function readReportPrintDesign(db:D1Database,organizationId:string,campusId:string,id?:string):Promise<ReportPrintDesign>{
  await ensureReportPrintLayouts(db);
  const row=await db.prepare(`SELECT config_json FROM report_print_layouts WHERE organization_id=?1 AND report_key='fees.receivables'
    AND (campus_id='' OR campus_id=?2) AND archived_at IS NULL AND ${id?"id=?3":"is_default=1"} ORDER BY (campus_id=?2) DESC LIMIT 1`)
    .bind(...(id?[organizationId,campusId,id]:[organizationId,campusId])).first<{config_json:string}>();
  if(id&&!row)throw Error("This print layout is unavailable in the selected campus.");
  return row?validateReportPrintDesign(JSON.parse(row.config_json)):defaultReportPrintDesign();
}
