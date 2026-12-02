'use client';
import {ReportMetric,ReportTable} from './ReportPrimitives';
import {insightDefinitions,type InsightKind,type InsightRow,type TeachingSeed} from '../../lib/assessment-insight-definitions';
export type InsightResult={rows:InsightRow[];summary:InsightRow;total:number;page:number;pageSize:number;generatedAt:string;threshold:number;canDraft:boolean;teachingSeed:TeachingSeed};
export default function AssessmentInsightResults({data,kind}:{data:InsightResult;kind:InsightKind}){
 return <><div className="lms-report-metrics">{Object.entries(data.summary).map(([key,value])=><ReportMetric key={key} label={key.replaceAll('_',' ')} value={value??'—'}/>)}</div><p className="lms-permission-note">{insightDefinitions[kind].note}</p>{(kind==='topics'||kind==='objectives')&&<p>Review threshold: {data.threshold}%. This is a report filter signal, separate from each pathway’s mastery policy.</p>}{data.rows.length?<ReportTable columns={insightDefinitions[kind].columns} rows={data.rows}/>:<div className="learning-empty">No qualifying evidence matches this report. Missing or excluded evidence is not treated as a zero score.</div>}</>;
}
