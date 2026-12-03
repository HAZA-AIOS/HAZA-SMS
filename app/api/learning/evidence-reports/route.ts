import {loadReportIdentity} from "../../../../lib/report-identity";
import {registerReport} from "../../../../lib/register-report";
import {reportQuery} from "../../../../lib/lms-reports";
import {env} from 'cloudflare:workers';
import {authorize,canAccessCampus} from '../../../../lib/authorization';
import {enforceRateLimit,safeMetadata} from '../../../../lib/security';
import {reportFilterKeys,type ReportFilters} from '../../../../lib/lms-report-definitions';
import {assessmentInsights,insightDefinitions,insightTeachingSeed,insightCsv,InsightLimit,type InsightKind} from '../../../../lib/assessment-insights';
export const dynamic='force-dynamic';
const headers={'cache-control':'private, no-store','x-content-type-options':'nosniff'};
const fail=(error:string,status=400)=>Response.json({error},{status,headers});
export async function GET(request:Request){
 const a=await authorize('learning.view');
 if(!a||a.linkedStudentId||a.linkedGuardianId||!a.permissions.has('assignments.view')||(!a.permissions.has('lms.analytics.view')&&!(a.linkedStaffId&&a.permissions.has('lms.plan'))))return fail('Staff reporting and assignment-view permission are required.',403);
 const q=new URL(request.url).searchParams,kind=(q.get('report')||'assessments') as InsightKind,format=q.get('format')||'json';
 if(!Object.hasOwn(insightDefinitions,kind)||!['json','csv','print'].includes(format))return fail('Unsupported report or format.');
 const f={} as ReportFilters;
 for(const key of reportFilterKeys){const v=(q.get(key)||'').trim();if(v.length>80)return fail('Invalid academic filter.');f[key]=v;}
 if(f.campusId&&(!canAccessCampus(a,f.campusId)||(a.activeCampusId&&f.campusId!==a.activeCampusId)))return fail('Campus is outside your scope.',403);
 f.campusId=a.activeCampusId||f.campusId;
 if(f.termId&&['mastery','certificates'].includes(kind))return fail('Mastery and certificate reports require all-time evidence within the chosen academic year. Clear the term filter.');
 const page=Number(q.get('page')||1),threshold=Number(q.get('threshold')||70);
 if(!Number.isSafeInteger(page)||page<1||page>10000||!Number.isFinite(threshold)||threshold<0||threshold>100)return fail('Invalid page or review threshold.');
 if(!await enforceRateLimit(a,'learning.evidence.reports',format==='json'?45:10,300))return fail('Too many report requests. Please wait.',429);
 try{
  let term:{starts_on:string;ends_on:string;academic_year_id:string}|undefined;
  if(f.termId){const t=await env.DB.prepare('SELECT starts_on,ends_on,academic_year_id FROM academic_terms WHERE organization_id=?1 AND id=?2').bind(a.organizationId,f.termId).first<typeof term>();if(!t||f.academicYearId&&f.academicYearId!==t.academic_year_id)return fail('Choose a term within the selected academic year.');term=t;f.academicYearId=t.academic_year_id;}
  const data=await assessmentInsights(env.DB,a,f,kind,term,threshold),total=data.rows.length;
  if(format!=='json'&&total>10000)return fail('Narrow the filters: exports support 10,000 report rows.');
  await env.DB.prepare("INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,outcome,metadata_json) VALUES(?1,?2,?3,?4,?5,'lms_evidence_report','success',?6)").bind(crypto.randomUUID(),a.organizationId,f.campusId||null,a.userId,format==='json'?'learning.evidence.report.view':'learning.evidence.report.export',safeMetadata({report:kind,format,filters:f,rows:total,threshold})).run();
  if(format==='csv')return new Response(insightCsv(kind,data.rows),{headers:{...headers,'content-type':'text/csv; charset=utf-8','content-disposition':'attachment; filename="HAZA-SMS-evidence-'+kind+'.csv"'}});
  if(format==='print'){
    const identity=await loadReportIdentity(env.DB,a.organizationId,f.campusId||null);
    const scoped=reportQuery(a,f,term);
    const cls=f.classId?await env.DB.prepare(scoped.cte+" SELECT name FROM scoped_classes LIMIT 1").bind(...scoped.values).first<{name:string}>():null;
    const definition=insightDefinitions[kind];
    return new Response(registerReport(request,identity,definition.title,Object.entries(definition.columns),data.rows,[["Records",String(total)],["Review threshold",threshold+"%"]],true,cls?.name||""),{headers:{...headers,'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'"}});
  }
  return Response.json({...data,rows:data.rows.slice((page-1)*50,page*50),total,page,pageSize:50,canDraft:a.permissions.has('lms.plan'),teachingSeed:insightTeachingSeed(kind,data.summary)},{headers});
 }catch(error){return fail(error instanceof InsightLimit?error.message:'Evidence report could not be loaded. Narrow the filters or retry.',error instanceof InsightLimit?400:503);}
}
