import {env} from 'cloudflare:workers';
import {authorize,requireCampusAccess} from '../../../../lib/authorization';
export const dynamic='force-dynamic';
export async function GET(request:Request){
 const p=new URL(request.url).searchParams,kind=p.get('kind'),id=p.get('personId')||'';
 if(!['student','staff'].includes(kind||'')||!id)return Response.json({error:'Choose a person.'},{status:400});
 const auth=await authorize(kind==='student'?'students.view':'staff.financial');if(!auth)return Response.json({error:'Permission denied.'},{status:403});
 if(kind==='student'&&(auth.personalParent||(auth.personalStudent&&auth.linkedStudentId!==id)))return Response.json({error:'Permission denied.'},{status:403});
 const person=await env.DB.prepare(kind==='student'?'SELECT home_campus_id campus_id FROM students WHERE organization_id=?1 AND id=?2':'SELECT campus_id FROM staff WHERE organization_id=?1 AND id=?2').bind(auth.organizationId,id).first<{campus_id:string}>();if(!person || (auth.activeCampusId && person.campus_id!==auth.activeCampusId))return Response.json({error:'Record not found.'},{status:404});
 const denied=await requireCampusAccess(auth,person.campus_id,'migration.history.view');if(denied)return denied;
 const rows=(await env.DB.prepare(`SELECT id,record_type,data_json,posted_at FROM person_historical_records WHERE organization_id=?1 AND ${kind==='student'?'student_id':'staff_id'}=?2 AND (record_type<>'attendance_history' OR campus_id=?3) AND (?4 IS NULL OR campus_id=?4) ORDER BY record_type='attendance_history' DESC,posted_at,id LIMIT 2000`).bind(auth.organizationId,id,person.campus_id,auth.activeCampusId??null).all<{id:string;record_type:string;data_json:string;posted_at:number}>()).results;
 const statementCampus=auth.activeCampusId??(auth.organizationWide?person.campus_id:null);
 const canPrintStatement=kind==='student'&&!auth.personalStudent&&!auth.personalParent&&auth.permissions.has('fees.print')&&statementCampus===person.campus_id;
 return Response.json({canPrintStatement,records:rows.map(r=>({...r,data:JSON.parse(r.data_json),data_json:undefined}))},{headers:{'cache-control':'private, no-store'}});
}
