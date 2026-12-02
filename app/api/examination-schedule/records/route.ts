import {env} from 'cloudflare:workers';
import {authorize,requireCampusAccess} from '../../../../lib/authorization';
import {requireSameOrigin,enforceRateLimit,safeMetadata} from '../../../../lib/security';
export const dynamic='force-dynamic';
type Row=Record<string,unknown>;
const entities:Record<string,{table:string;permission:string;school?:boolean}>={assessment:{table:'assessments',permission:'assessments.manage'},exam_type:{table:'examination_types',permission:'examination_types.manage',school:true},grading_scheme:{table:'grading_schemes',permission:'grading.manage',school:true},grade_boundary:{table:'grade_boundaries',permission:'grading.manage',school:true},exam:{table:'examination_timetable_entries',permission:'examinations.manage'},event:{table:'school_events',permission:'events.manage'}};
const text=(v:unknown,max=140)=>String(v??'').trim().slice(0,max);
const validDate=(v:unknown)=>/^\d{4}-\d{2}-\d{2}$/.test(String(v))&&!Number.isNaN(Date.parse(String(v)+'T00:00:00Z'))&&new Date(String(v)+'T00:00:00Z').toISOString().slice(0,10)===v;
const validTime=(v:unknown)=>/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v));
const bool=(v:unknown)=>v===true||v==='on'||v==='true'||v===1;
async function change(request:Request,remove:boolean){
 const origin=requireSameOrigin(request);if(origin)return origin;const auth=await authorize();if(!auth)return Response.json({error:'Authentication required.'},{status:401});
 const body=await request.json().catch(()=>null) as Row|null,entity=text(body?.entity,24),config=entities[entity],id=text(body?.id,80),campusId=text(body?.campusId,80);
 if(body&&Object.values(body).some(v=>v!==null&&!['string','number','boolean'].includes(typeof v)))return Response.json({error:'Use simple field values.'},{status:400});
 if(!config||!id||!body)return Response.json({error:'Choose a valid examination record.'},{status:400});if(!auth.permissions.has(config.permission)||config.school&&!auth.organizationWide)return Response.json({error:'You do not have permission to manage this record.'},{status:403});const denied=await requireCampusAccess(auth,campusId,config.permission);if(denied)return denied;
 if(!await enforceRateLimit(auth,'examination.records.change',60,300))return Response.json({error:'Too many changes. Try again later.'},{status:429});
 const current=await env.DB.prepare(`SELECT * FROM ${config.table} WHERE id=?1 AND organization_id=?2`).bind(id,auth.organizationId).first<Row>();if(!current||!config.school&&(current.campus_id!==campusId&&!(entity==='event'&&current.campus_id===null&&auth.organizationWide)))return Response.json({error:'Record not found in this campus.'},{status:404});
 const has=async(q:string,...args:unknown[])=>!!await env.DB.prepare(q).bind(...args).first();
 const error=(message:string,status=409)=>Response.json({error:message},{status});
 const related=async(table:string,column:string,value:unknown)=>has(`SELECT id FROM ${table} WHERE organization_id=?1 AND ${column}=?2 LIMIT 1`,auth.organizationId,value);
 const reference=async(table:string,value:unknown,extra='',args:unknown[]=[])=>!value||has(`SELECT id FROM ${table} WHERE id=?1 AND organization_id=?2 ${extra}`,value,auth.organizationId,...args);
 const values:Row={},guards:string[]=[];
 const unusedAssessment="NOT EXISTS(SELECT 1 FROM assessment_marks m WHERE m.assessment_id=assessments.id) AND NOT EXISTS(SELECT 1 FROM result_publications p WHERE p.assessment_id=assessments.id)";
 const schemeId=entity==='grading_scheme'?id:current.grading_scheme_id;
 const schemeUsed=(entity==='grading_scheme'||entity==='grade_boundary')?await related('assessments','grading_scheme_id',schemeId):false;
 if(entity==='assessment'){
  if(!['draft','marks_entered'].includes(String(current.status)))return error('Return results for correction through Approval & result cards before editing.');
  const marks=await related('assessment_marks','assessment_id',id),history=await related('result_publications','assessment_id',id);
  if(remove){if(current.status!=='draft'||marks||history)return error('This assessment has marks or result history and cannot be deleted.');guards.push("status='draft'",unusedAssessment);}
  else{
   values.title=text(body.title??current.title,120);if(!values.title)return error('Assessment title is required.',400);
   const fields:Record<string,string>={academicYearId:'academic_year_id',termId:'term_id',examinationTypeId:'examination_type_id',gradingSchemeId:'grading_scheme_id',classId:'class_id',sectionId:'section_id',subjectId:'subject_id',assessmentDate:'assessment_date',maximumMarks:'maximum_marks',passingMarks:'passing_marks',weightage:'weightage'};
   const structural=Object.entries(fields).some(([key,column])=>key in body&&String(body[key]??'')!==String(current[column]??''));
   guards.push("status IN ('draft','marks_entered')");if(structural){if(marks||history||current.status!=='draft')return error('Only the title can change after marks or result history exist.');for(const [key,column]of Object.entries(fields))values[column]=body[key]??current[column]??null;
    for(const key of ['term_id','grading_scheme_id','section_id'])values[key]=values[key]||null;
    for(const key of ['maximum_marks','passing_marks','weightage'])values[key]=Number(values[key]);
    if(!validDate(values.assessment_date)||!['maximum_marks','passing_marks','weightage'].every(k=>Number.isFinite(values[k]))||Number(values.maximum_marks)<=0||Number(values.passing_marks)<0||Number(values.passing_marks)>Number(values.maximum_marks)||Number(values.weightage)<=0||Number(values.weightage)>100)return error('Enter valid marks, weightage and date.',400);
    if(!values.academic_year_id||!values.examination_type_id||!values.class_id||!values.subject_id)return error('Complete the assessment placement.',400);
    if(!await reference('academic_years',values.academic_year_id)||!await reference('examination_types',values.examination_type_id,"AND status='active'")||!await reference('grading_schemes',values.grading_scheme_id,"AND status='active'")||!await reference('classes',values.class_id,'AND (campus_id IS NULL OR campus_id=?3)',[campusId])||!await reference('subjects',values.subject_id,'AND (campus_id IS NULL OR campus_id=?3)',[campusId])||!await reference('sections',values.section_id,'AND class_id=?3 AND campus_id=?4',[values.class_id,campusId])||!await reference('academic_terms',values.term_id,'AND academic_year_id=?3',[values.academic_year_id]))return error('Selected records must belong to this school, campus and year.',400);
    guards.push(unusedAssessment,"status='draft'");
   }
  }
 }
 if(entity==='exam_type'){
  if(remove){if(await related('assessments','examination_type_id',id))return error('This examination type is in use. Deactivate it instead.');guards.push('NOT EXISTS(SELECT 1 FROM assessments a WHERE a.examination_type_id=examination_types.id)');}
  else{values.name=text(body.name??current.name,80);values.code=text(body.code??current.code,20).toUpperCase();values.assessment_mode=text(body.assessmentMode??current.assessment_mode,20);values.default_weightage=Number(body.defaultWeightage??current.default_weightage);values.requires_approval='requiresApproval'in body?Number(bool(body.requiresApproval)):current.requires_approval;values.status=body.status??current.status;
   if(!values.name||!values.code||!['written','oral','practical','project','mixed'].includes(String(values.assessment_mode))||!Number.isFinite(values.default_weightage)||Number(values.default_weightage)<1||Number(values.default_weightage)>100||!['active','archived'].includes(String(values.status)))return error('Enter a valid name, code, mode, weightage and status.',400);
   const structural=['assessment_mode','default_weightage','requires_approval'].some(k=>values[k]!==current[k]);if(structural){if(await related('assessments','examination_type_id',id))return error('This type is in use. Its mode and grading policy cannot change; create a new type.');guards.push('NOT EXISTS(SELECT 1 FROM assessments a WHERE a.examination_type_id=examination_types.id)');}
  }
 }
 if(entity==='grading_scheme'){
  if(remove){if(schemeUsed)return error('This grading scheme is in use. Deactivate it instead.');guards.push('NOT EXISTS(SELECT 1 FROM assessments a WHERE a.grading_scheme_id=grading_schemes.id)');}
  else{values.name=text(body.name??current.name,80);values.code=text(body.code??current.code,20).toUpperCase();values.academic_year_id=(body.academicYearId??current.academic_year_id)||null;values.status=body.status??current.status;values.is_default=values.status==='archived'?0:'isDefault'in body?Number(bool(body.isDefault)):current.is_default;
   if(!values.name||!values.code||!['active','archived'].includes(String(values.status))||!await reference('academic_years',values.academic_year_id))return error('Enter a valid grading scheme and academic year.',400);
   if(values.academic_year_id!==current.academic_year_id){if(schemeUsed)return error('The academic year of an in-use grading scheme cannot change.');guards.push('NOT EXISTS(SELECT 1 FROM assessments a WHERE a.grading_scheme_id=grading_schemes.id)');}
  }
 }
 if(entity==='grade_boundary'){
  if(schemeUsed)return error('This grading scheme is already linked to assessments. Create a new scheme to change its grade bands.');guards.push('NOT EXISTS(SELECT 1 FROM assessments a WHERE a.grading_scheme_id=grade_boundaries.grading_scheme_id)');
  if(!remove){values.grade_label=text(body.label??current.grade_label,20);values.minimum_percentage=Number(body.minimumPercentage??current.minimum_percentage);values.maximum_percentage=Number(body.maximumPercentage??current.maximum_percentage);values.grade_point=body.gradePoint===''?null:Number(body.gradePoint??current.grade_point??0);values.remarks=text(body.remarks??current.remarks,100);values.is_passing='isPassing'in body?Number(bool(body.isPassing)):current.is_passing;values.sort_order=Math.round(100-Number(values.minimum_percentage));
   if(!values.grade_label||!Number.isFinite(values.minimum_percentage)||!Number.isFinite(values.maximum_percentage)||Number(values.minimum_percentage)<0||Number(values.maximum_percentage)>100||Number(values.minimum_percentage)>Number(values.maximum_percentage)||values.grade_point!==null&&(!Number.isFinite(values.grade_point)||Number(values.grade_point)<0||Number(values.grade_point)>10))return error('Enter a valid grade label, percentage range and grade point.',400);
   if(await has('SELECT id FROM grade_boundaries WHERE organization_id=?1 AND grading_scheme_id=?2 AND id!=?3 AND NOT(maximum_percentage<?4 OR minimum_percentage>?5)',auth.organizationId,schemeId,id,values.minimum_percentage,values.maximum_percentage))return error('This percentage range overlaps another grade band.');
  }
 }
 if(entity==='exam'&&!remove){
  const fields:Record<string,string>={examName:'exam_name',examType:'exam_type',academicYearId:'academic_year_id',termId:'term_id',classId:'class_id',sectionId:'section_id',subjectId:'subject_id',examDate:'exam_date',startsAt:'starts_at',endsAt:'ends_at',roomName:'room_name',invigilatorId:'invigilator_staff_id',maximumMarks:'maximum_marks',notes:'notes'};for(const [key,column]of Object.entries(fields))values[column]=body[key]??current[column]??null;
  for(const key of ['term_id','section_id','room_name','invigilator_staff_id'])values[key]=values[key]||null;values.exam_name=text(values.exam_name);values.notes=text(values.notes,500);values.room_name=text(values.room_name,80)||null;values.maximum_marks=Number(values.maximum_marks);
  if(!values.exam_name||!values.academic_year_id||!values.class_id||!values.subject_id||!validDate(values.exam_date)||!validTime(values.starts_at)||!validTime(values.ends_at)||String(values.starts_at)>=String(values.ends_at)||!Number.isFinite(values.maximum_marks)||Number(values.maximum_marks)<1||Number(values.maximum_marks)>1000)return error('Complete the examination with valid marks, date and time.',400);
  if(!await reference('academic_years',values.academic_year_id)||!await reference('academic_terms',values.term_id,'AND academic_year_id=?3',[values.academic_year_id])||!await reference('classes',values.class_id,'AND (campus_id IS NULL OR campus_id=?3)',[campusId])||!await reference('subjects',values.subject_id,'AND (campus_id IS NULL OR campus_id=?3)',[campusId])||!await reference('sections',values.section_id,'AND class_id=?3 AND campus_id=?4',[values.class_id,campusId])||!await reference('staff',values.invigilator_staff_id,"AND campus_id=?3 AND status='active'",[campusId]))return error('Selected examination records are invalid for this campus.',400);
  if(await has("SELECT id FROM examination_timetable_entries WHERE organization_id=?1 AND campus_id=?2 AND id!=?3 AND status!='cancelled' AND exam_date=?4 AND NOT(ends_at<=?5 OR starts_at>=?6) AND ((?7 IS NOT NULL AND invigilator_staff_id=?7) OR (?8 IS NOT NULL AND lower(room_name)=lower(?8)))",auth.organizationId,campusId,id,values.exam_date,values.starts_at,values.ends_at,values.invigilator_staff_id,values.room_name))return error('The room or invigilator is already assigned during that time.');
 }
 if(entity==='event'&&!remove){const fields:Record<string,string>={title:'title',eventType:'event_type',startsOn:'starts_on',endsOn:'ends_on',startsAt:'starts_at',endsAt:'ends_at',location:'location',description:'description',audience:'audience',academicYearId:'academic_year_id'};for(const [key,column]of Object.entries(fields))values[column]=body[key]??current[column]??null;for(const key of ['starts_at','ends_at','academic_year_id'])values[key]=values[key]||null;values.title=text(values.title);values.description=text(values.description,500);values.location=text(values.location,120);
  if(!values.title||!validDate(values.starts_on)||!validDate(values.ends_on)||String(values.starts_on)>String(values.ends_on)||values.starts_at&&!validTime(values.starts_at)||values.ends_at&&!validTime(values.ends_at)||values.starts_on===values.ends_on&&values.starts_at&&values.ends_at&&String(values.starts_at)>=String(values.ends_at)||!['school','holiday','meeting','examination','sports'].includes(String(values.event_type))||!['all','students','parents','staff'].includes(String(values.audience))||!await reference('academic_years',values.academic_year_id))return error('Enter a valid event, audience and date/time range.',400);
 }
 const expected=body.expectedUpdatedAt===undefined?Number(current.updated_at):Number(body.expectedUpdatedAt);if(expected!==Number(current.updated_at))return error('This record changed. Refresh the list before editing again.');
 // A NOT NULL guard inside the same atomic batch prevents racing marks/publication/status changes.
 const guard=env.DB.prepare(`UPDATE ${config.table} SET id=CASE WHEN updated_at=?3 ${guards.map(g=>'AND ('+g+')').join(' ')} THEN id ELSE NULL END WHERE id=?1 AND organization_id=?2`).bind(id,auth.organizationId,expected);
 const statements=[guard];
 if(entity==='grading_scheme'&&!remove&&values.is_default)statements.push(env.DB.prepare("UPDATE grading_schemes SET is_default=0,updated_at=max(updated_at+1,unixepoch()*1000) WHERE organization_id=?1 AND coalesce(academic_year_id,'')=coalesce(?2,'') AND id!=?3 AND is_default=1").bind(auth.organizationId,values.academic_year_id,id));
 statements.push(remove?env.DB.prepare(`DELETE FROM ${config.table} WHERE id=?1 AND organization_id=?2`).bind(id,auth.organizationId):env.DB.prepare(`UPDATE ${config.table} SET ${Object.keys(values).map((k,i)=>k+'=?'+(i+3)).join(',')},updated_at=max(updated_at+1,unixepoch()*1000) WHERE id=?1 AND organization_id=?2`).bind(id,auth.organizationId,...Object.values(values)));
 statements.push(env.DB.prepare("INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES(?1,?2,?3,?4,?5,?6,?7,'success',?8)").bind(crypto.randomUUID(),auth.organizationId,campusId,auth.userId,'examination.'+entity+(remove?'.delete':'.update'),entity,id,safeMetadata({previous:current,changes:values})));
 try{await env.DB.batch(statements);}catch{return error('The record changed, has linked school data, or its code/range conflicts. Refresh and retry. Nothing was changed.');}
 return Response.json({ok:true});
}
export async function PATCH(request:Request){return change(request,false);}
export async function DELETE(request:Request){return change(request,true);}
