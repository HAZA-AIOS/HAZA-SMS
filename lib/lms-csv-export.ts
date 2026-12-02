import type { CsvRow,LmsCsvType } from './lms-csv';
import {LMS_CSV_TYPES}from './lms-csv';
import type {Snapshot,Row}from './lms-csv-engine';
export function exportLmsRows(type:LmsCsvType,data:Snapshot,org:string):CsvRow[]{
 const own=(t:string)=>(data[t]||[]).filter(r=>r.organization_id===org);
 const find=(t:string,id:unknown)=>own(t).find(r=>r.id===id);
 const label=(t:string,id:unknown)=>{const r=find(t,id);return String(r?.code||r?.name||'');};
 const scope=(r:Row)=>({academic_year:Number(r.is_reusable)?'All Academic Years':label('academic_years',r.academic_year_id),campus:label('campuses',r.campus_id),grade:label('grade_levels',r.grade_level_id),class:label('classes',r.class_id),section:label('sections',r.section_id),subject:label('subjects',r.subject_id),term:Number(r.is_reusable)?String(r.recurring_term||''):label('academic_terms',r.term_id)});
 return own(LMS_CSV_TYPES[type].table).filter(r=>r.status!=='archived'&&(type!=='resources'||(!r.asset_id&&r.external_url))).map(r=>{
  const out:CsvRow={record_id:String(r.id)};for(const f of LMS_CSV_TYPES[type].fields)out[f]=String(r[f]??'');Object.assign(out,scope(r));
  if(type==='frameworks')out.name=String(r.name);
  if(type==='domains'||type==='objectives'){out.framework_code=label('curriculum_frameworks',r.framework_id);out.domain_code=label('curriculum_domains',r.domain_id);out.parent_domain_code=label('curriculum_domains',r.parent_domain_id);}
  if(type==='mappings')out.is_compulsory=r.is_compulsory?'true':'false';
  if(type==='alignments'){Object.assign(out,scope(find('curriculum_mappings',r.curriculum_mapping_id)||{}));out.term=label('academic_terms',r.term_id);out.objective_code=label('learning_objectives',r.objective_id);}
  if(type==='lessons'){const unit=find('lms_units',r.unit_id)||{};Object.assign(out,scope(unit));out.unit_code=String(unit.code||'');}
  if(type==='units'||type==='lessons'){const table=type==='units'?'lms_unit_objectives':'lms_lesson_objectives',column=type==='units'?'unit_id':'lesson_plan_id';out.objective_codes=own(table).filter(x=>x[column]===r.id).sort((a,b)=>Number(a.sequence_no||0)-Number(b.sequence_no||0)).map(x=>label('learning_objectives',x.objective_id)).join(';');}
  return out;
 });
}
