import type {D1Database} from '@cloudflare/workers-types';
import type {AuthzContext} from './authorization';
import {authorQuestion,parseObject,validateQuestion,type QuestionRecord} from './question-types';
import {assessmentCampus,canTeach} from './assessment-safety';
type Access=(id:string)=>Promise<QuestionRecord|null>;
type Audit=(action:string,id:string,meta?:Record<string,unknown>)=>Promise<void>;
const error=(message:string,status=400)=>Response.json({error:message},{status});
const text=(v:unknown)=>String(v??'').trim();
export const QUESTION_CSV_HEADERS=['questionType','prompt','points','difficulty','correctAnswer','optionsJson','responseSpecJson','explanation','metadataJson'];
export function parseQuestionCSV(source:string){
  const rows:string[][]=[];let row:string[]=[],cell='',quoted=false;
  for(let i=0;i<source.length;i++){const c=source[i];if(c==='"'){if(quoted&&source[i+1]==='"'){cell+='"';i++;}else if(!quoted&&cell!=='')throw Error('Invalid CSV quote.');else quoted=!quoted;}else if(!quoted&&(c===','||c==='\n'||c==='\r')){row.push(cell);cell='';if(c!==','){if(c==='\r'&&source[i+1]==='\n')i++;if(row.some(Boolean))rows.push(row);row=[];}}else cell+=c;}
  if(quoted)throw Error('Unclosed CSV quote.');row.push(cell);if(row.some(Boolean))rows.push(row);
  const headers=rows.shift()?.map(x=>x.replace(/^\uFEFF/,''));if(!headers||headers.join('|')!==QUESTION_CSV_HEADERS.join('|'))throw Error('CSV headers do not match the provided template.');
  return rows.map((cells,i)=>{if(cells.length!==headers.length)throw Error(`Row ${i+2} has the wrong column count.`);const r=Object.fromEntries(headers.map((h,j)=>[h,cells[j]]));return {...r,options:r.optionsJson?JSON.parse(r.optionsJson):[],responseSpec:r.responseSpecJson?JSON.parse(r.responseSpecJson):{},metadata:r.metadataJson?JSON.parse(r.metadataJson):{}};});
}
export function exportQuestion(q:QuestionRecord){return {questionType:q.question_type,prompt:q.prompt,points:q.points,difficulty:q.difficulty,correctAnswer:q.correct_answer,options:(q.options||[]).map((o:QuestionRecord)=>({text:o.option_text,correct:!!o.is_correct})),responseSpec:['short_answer','fill_blank'].includes(q.question_type)&&!parseObject(q.response_spec_json).acceptedAnswers?{...parseObject(q.response_spec_json),acceptedAnswers:[q.correct_answer]}:parseObject(q.response_spec_json),explanation:q.explanation,metadata:parseObject(q.metadata_json)};}
export function questionCSV(records:QuestionRecord[]){
  const escaped=(v:unknown)=>'"'+String(v??'').replaceAll('"','""')+'"';
  // CSV is a round-trip text format; guard spreadsheet formula execution at export.
  const safe=(v:unknown)=>typeof v==='string'&&/^[=+@\-\t\r]/.test(v)?"'"+v:v;
  return [QUESTION_CSV_HEADERS.join(','),...records.map(q=>{const r=exportQuestion(q);return [r.questionType,safe(r.prompt),r.points,r.difficulty,safe(r.correctAnswer),JSON.stringify(r.options),JSON.stringify(r.responseSpec),safe(r.explanation),JSON.stringify(r.metadata)].map(escaped).join(',');})].join('\r\n');
}
async function mediaReference(db:D1Database,a:AuthzContext,q:QuestionRecord,bank:QuestionRecord){
 const media=parseObject(q.response_spec_json).media;if(!media)return;
 const record=await db.prepare('SELECT kind FROM lms_question_media WHERE organization_id=?1 AND bank_id=?2 AND id=?3').bind(a.organizationId,bank.id,media.id).first<{kind:string}>();
 if(!record||record.kind!==media.kind)throw Error('Question media must belong to this school and question bank.');
}
async function metadata(db:D1Database,a:AuthzContext,b:QuestionRecord,bank:QuestionRecord){
  const raw=parseObject(b.metadata),language=text(raw.language||'en');if(language.length>30||!/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(language))throw Error('Use a valid language tag, such as en or ur.');
  const topic=text(raw.topic),tags=Array.isArray(raw.tags)?raw.tags.map(text):[];
  const seconds=raw.defaultTimeSeconds===null||raw.defaultTimeSeconds===undefined||raw.defaultTimeSeconds===''?null:Number(raw.defaultTimeSeconds);
  if(topic.length>160||tags.length>15||tags.some(t=>!t||t.length>40)||seconds!==null&&(!Number.isInteger(seconds)||seconds<5||seconds>7200))throw Error('Invalid topic, tags or default time allowance.');
  const unitId=text(raw.unitId)||null,objectiveId=text(raw.objectiveId)||null,rubric=text(raw.rubric);
  if(rubric.length>4000)throw Error('Rubric exceeds 4000 characters.');
  if(unitId){const unit=await db.prepare('SELECT * FROM lms_units WHERE id=?1 AND organization_id=?2').bind(unitId,a.organizationId).first<QuestionRecord>();if(!unit||!assessmentCampus(a,unit.campus_id)||bank.subject_id&&unit.subject_id!==bank.subject_id||bank.grade_level_id&&unit.grade_level_id!==bank.grade_level_id||!await canTeach(db,a,unit))throw Error('Unit is outside the authorized bank scope.');}
  if(objectiveId){const objective=await db.prepare('SELECT * FROM learning_objectives WHERE id=?1 AND organization_id=?2').bind(objectiveId,a.organizationId).first<QuestionRecord>();if(!objective||bank.subject_id&&objective.subject_id!==bank.subject_id||bank.grade_level_id&&objective.grade_level_id!==bank.grade_level_id)throw Error('Objective is outside the bank subject or grade.');}
  return JSON.stringify({language,topic,tags:[...new Set(tags)],defaultTimeSeconds:seconds,unitId,objectiveId,rubric});
}
function statements(db:D1Database,a:AuthzContext,q:QuestionRecord,previous:QuestionRecord|null){
  const token=crypto.randomUUID(),now=Date.now(),version=previous?Number(previous.version_no)+1:1,id=q.id;
  const snapshot={...q,version_no:version};
  const stmts=previous?[
    db.prepare(`UPDATE lms_questions SET question_type=?1,prompt=?2,correct_answer=?3,explanation=?4,points=?5,difficulty=?6,bloom_level=?7,response_spec_json=?8,metadata_json=?9,review_status=?10,status=?11,version_no=?12,revision_key=?13,reviewed_by=?14,reviewed_at=?15,updated_at=?16 WHERE id=?17 AND organization_id=?18 AND version_no=?19`)
    .bind(q.question_type,q.prompt,q.correct_answer,q.explanation,q.points,q.difficulty,q.bloom_level,q.response_spec_json,q.metadata_json,q.review_status,q.status,version,token,q.reviewed_by||null,q.reviewed_at||null,now,id,a.organizationId,previous.version_no),
    db.prepare('DELETE FROM lms_question_options WHERE question_id=?1 AND organization_id=?2 AND EXISTS(SELECT 1 FROM lms_questions WHERE id=?1 AND revision_key=?3)').bind(id,a.organizationId,token),
  ]:[db.prepare(`INSERT INTO lms_questions(id,organization_id,bank_id,question_type,prompt,correct_answer,explanation,points,difficulty,bloom_level,response_spec_json,metadata_json,review_status,status,version_no,revision_key,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,'draft','draft',1,?13,?14)`)
    .bind(id,a.organizationId,q.bank_id,q.question_type,q.prompt,q.correct_answer,q.explanation,q.points,q.difficulty,q.bloom_level,q.response_spec_json,q.metadata_json,token,a.userId)];
  q.options.forEach((o:QuestionRecord,i:number)=>stmts.push(db.prepare(`INSERT INTO lms_question_options(id,organization_id,question_id,option_text,is_correct,sort_order) SELECT ?1,?2,?3,?4,?5,?6 WHERE EXISTS(SELECT 1 FROM lms_questions WHERE id=?3 AND revision_key=?7)`).bind(o.id,a.organizationId,id,o.option_text,o.is_correct?1:0,i+1,token)));
  stmts.push(db.prepare(`INSERT INTO lms_question_versions(id,organization_id,question_id,version_no,snapshot_json,created_by) SELECT ?1,?2,?3,?4,?5,?6 WHERE EXISTS(SELECT 1 FROM lms_questions WHERE id=?3 AND revision_key=?7)`)
    .bind(crypto.randomUUID(),a.organizationId,id,version,JSON.stringify(snapshot),a.userId,token));
  return stmts;
}
export async function questionBankAction(db:D1Database,a:AuthzContext,b:QuestionRecord,method:string,access:Access,audit:Audit):Promise<Response>{
  try{
    if(b.action==='question_import'||b.action==='question_import_preview'){
      if(!['csv','json'].includes(b.format))return error('Unsupported import format.');
      const bank=await access(text(b.bankId));if(!bank||bank.status!=='active')return error('Bank not found.',404);
      const source=text(b.content);if(source.length>200000)return error('Import exceeds 200,000 characters.');
      let raw:QuestionRecord[];try{const parsed=b.format==='csv'?parseQuestionCSV(source):JSON.parse(source);raw=Array.isArray(parsed)?parsed:parsed.questions;}catch(e){return error(`Invalid import: ${e instanceof Error?e.message:'unreadable content'}`);}
      if(!Array.isArray(raw)||raw.length<1||raw.length>20)return error('Import between one and 20 questions per batch.');
      const issues:{row:number;message:string}[]=[],prepared:QuestionRecord[]=[],seen=new Set<string>();
      const existing=await db.prepare('SELECT prompt,question_type FROM lms_questions WHERE bank_id=?1 AND organization_id=?2').bind(bank.id,a.organizationId).all<QuestionRecord>();
      const fingerprint=(q:QuestionRecord)=>q.question_type+'|'+text(q.prompt).normalize('NFKC').replace(/\s+/g,' ').toLowerCase();existing.results.forEach(q=>seen.add(fingerprint(q)));
      for(let i=0;i<raw.length;i++){try{const q=authorQuestion(raw[i]);q.metadata_json=await metadata(db,a,raw[i],bank);await mediaReference(db,a,q,bank);q.id=crypto.randomUUID();q.bank_id=bank.id;q.review_status='draft';q.status='draft';const key=fingerprint(q);if(seen.has(key))throw Error('Duplicate question prompt/type in this bank or import.');seen.add(key);prepared.push(q);}catch(e){issues.push({row:i+1,message:e instanceof Error?e.message:'Invalid row.'});}}
      if(issues.length)return Response.json({error:'Import validation failed. No questions were saved.',issues},{status:400});
      if(b.action==='question_import_preview')return Response.json({ok:true,count:prepared.length,preview:prepared.map(q=>({type:q.question_type,prompt:q.prompt})),issues:[]});
      const batch=prepared.flatMap(q=>statements(db,a,q,null));await db.batch(batch);await audit('learning.question.import',bank.id,{count:prepared.length});return Response.json({ok:true,count:prepared.length});
    }
    const previous=b.id?await db.prepare('SELECT * FROM lms_questions WHERE id=?1 AND organization_id=?2').bind(text(b.id),a.organizationId).first<QuestionRecord>():null;
    if(b.id&&!previous)return error('Question not found.',404);
    const bank=await access(previous?.bank_id||text(b.bankId));if(!bank||bank.status!=='active')return error('Bank not found.',404);
    if(previous&&Number(b.expectedVersion)!==Number(previous.version_no))return error('This question changed. Reload before saving.',409);
    let q:QuestionRecord;
    if(b.action==='question_status'){
      if(!previous)return error('Question not found.',404);
      const from=previous.review_status,to=text(b.reviewStatus),allowed:Record<string,string[]>={draft:['under_review','archived'],under_review:['draft','approved','archived'],approved:['published','draft','archived'],published:['draft','archived'],archived:['draft']};
      if(!allowed[from]?.includes(to))return error('Invalid question review transition.');
      if(to==='approved'&&!a.permissions.has('lms.review'))return error('Review permission is required.',403);
      if(to==='published'){
        const settings=await db.prepare('SELECT teacher_can_publish FROM lms_settings WHERE organization_id=?1').bind(a.organizationId).first<{teacher_can_publish:number}>();
        if(!a.organizationWide&&a.linkedStaffId&&settings?.teacher_can_publish===0)return error('School settings require administrator publication.',403);
      }
      const options=(await db.prepare('SELECT * FROM lms_question_options WHERE question_id=?1 AND organization_id=?2 ORDER BY sort_order').bind(previous.id,a.organizationId).all<QuestionRecord>()).results;
      q={...previous,options,review_status:to,status:to==='published'?'active':to==='archived'?'archived':'draft',reviewed_by:to==='approved'?a.userId:['draft','under_review'].includes(to)?null:previous.reviewed_by,reviewed_at:to==='approved'?Date.now():['draft','under_review'].includes(to)?null:previous.reviewed_at};
    }else if(b.action==='question'){
      if(method==='PATCH'&&!previous)return error('Question not found.',404);
      const content=authorQuestion(b);await mediaReference(db,a,content,bank);q={...content,id:previous?.id||crypto.randomUUID(),bank_id:bank.id,metadata_json:await metadata(db,a,b,bank),review_status:'draft',status:'draft',reviewed_by:null,reviewed_at:null};
    }else return error('Unsupported question action.');
    if(['under_review','approved','published'].includes(q.review_status)){await mediaReference(db,a,q,bank);const issue=validateQuestion(q);if(issue)return error(issue);}
    const result=await db.batch(statements(db,a,q,previous));if(previous&&!result[0].meta.changes)return error('This question changed. Reload before saving.',409);
    await audit(b.action==='question_status'?'learning.question.review':'learning.question.save',q.id,{version:previous?Number(previous.version_no)+1:1,status:q.review_status});
    return Response.json({ok:true,id:q.id});
  }catch(e){if(e instanceof Error&&(/constraint|SQL|D1|database/i.test(e.message)))throw e;return error(e instanceof Error?e.message:'Invalid question data.');}
}
