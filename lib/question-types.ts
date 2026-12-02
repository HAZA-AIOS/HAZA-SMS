/** Enabled formats share author validation, public projections and deterministic evaluation. */
export const QUESTION_TYPES = [
  {id:'single_choice',label:'Single choice',automatic:true},
  {id:'multiple_choice',label:'Multiple choice',automatic:true},
  {id:'true_false',label:'True / False',automatic:true},
  {id:'fill_blank',label:'Fill in the blank',automatic:true},
  {id:'short_answer',label:'Short answer',automatic:true},
  {id:'numerical',label:'Numerical answer',automatic:true},
  {id:'matching',label:'Matching pairs',automatic:true},
  {id:'ordering',label:'Ordering / sequence',automatic:true},
  {id:'classification',label:'Classification / categories',automatic:true},
  {id:'hotspot',label:'Image hotspot',automatic:true},
  {id:'diagram_label',label:'Diagram labelling',automatic:true},
  {id:'essay',label:'Essay / teacher marked',automatic:false},
] as const;
export type QuestionRecord = Record<string, any>;
export const parseObject=(value:unknown):QuestionRecord=>{try{const v=typeof value==='string'?JSON.parse(value):value;return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch{return {};}};
const text=(v:unknown)=>String(v??'').trim();
const bounded=(v:unknown,max:number)=>{const s=text(v);if(s.length>max)throw Error(`Text exceeds ${max} characters.`);return s;};
const normalize=(v:unknown,caseSensitive=false)=>{const s=text(v).normalize('NFKC').replace(/\s+/gu,' ');return caseSensitive?s:s.toLocaleLowerCase('en');};
const finite=(v:unknown)=>(typeof v==='number'||typeof v==='string')&&text(v)!==''&&Number.isFinite(Number(v));
const rectangle=(r:QuestionRecord)=>['x','y','width','height'].every(k=>typeof r[k]==='number'&&Number.isFinite(r[k]))&&r.x>=0&&r.y>=0&&r.width>=1&&r.height>=1&&r.x+r.width<=100&&r.y+r.height<=100;
const authoredRectangle=(r:QuestionRecord)=>{if(!r||['x','y','width','height'].some(k=>!finite(r[k])))throw Error('Image coordinates must be complete finite percentages.');return {x:Number(r.x),y:Number(r.y),width:Number(r.width),height:Number(r.height)};};
export function validateQuestion(q:QuestionRecord):string|null {
  if(!QUESTION_TYPES.some(t=>t.id===q.question_type))return 'Unsupported question type.';
  const points=Number(q.awarded_points??q.points);
  if(!text(q.prompt)||text(q.prompt).length>4000||!Number.isFinite(points)||points<=0||points>10000)return 'A prompt and valid positive marks are required.';
  const spec=parseObject(q.response_spec_json),options=q.options||[];
  if(['single_choice','multiple_choice','true_false'].includes(q.question_type)){
    if(options.length<2||options.length>12||options.some((o:QuestionRecord)=>!text(o.option_text)||text(o.option_text).length>500))return 'Provide between two and twelve complete options.';
    if(new Set(options.map((o:QuestionRecord)=>normalize(o.option_text))).size!==options.length)return 'Answer options must be distinct.';
    const count=options.filter((o:QuestionRecord)=>o.is_correct).length;
    if(!count||(q.question_type!=='multiple_choice'&&count!==1))return 'Select the correct answer(s).';
    if(q.question_type==='true_false'&&(options.length!==2||options.map((o:QuestionRecord)=>normalize(o.option_text)).sort().join('|')!=='false|true'))return 'True/False requires exactly True and False options.';
  }
  if(['short_answer','fill_blank'].includes(q.question_type)){
    const accepted=spec.acceptedAnswers||[q.correct_answer];
    if(!Array.isArray(accepted)||!accepted.length||accepted.length>20||accepted.some(x=>!text(x)||text(x).length>1000))return 'Provide one to twenty accepted answers.';
  }
  if(q.question_type==='numerical'){
    if(!finite(spec.value)||!finite(spec.tolerance??0)||Number(spec.tolerance??0)<0||text(spec.unit).length>30||spec.decimalPlaces!==undefined&&(!Number.isInteger(spec.decimalPlaces)||spec.decimalPlaces<0||spec.decimalPlaces>10))return 'Provide a finite numerical key, nonnegative absolute tolerance and optional unit.';
  }
  if(q.question_type==='matching'){
    const pairs=spec.pairs;if(!Array.isArray(pairs)||pairs.length<2||pairs.length>12||pairs.some(p=>!text(p.left)||!text(p.right)||text(p.left).length>500||text(p.right).length>500||!text(p.leftId)||!text(p.rightId)))return 'Provide two to twelve complete matching pairs.';
    if(new Set(pairs.map(p=>normalize(p.left))).size!==pairs.length||new Set(pairs.map(p=>normalize(p.right))).size!==pairs.length||new Set(pairs.flatMap(p=>[p.leftId,p.rightId])).size!==pairs.length*2)return 'Matching labels and identifiers must be unique.';
  }
  if(q.question_type==='ordering'){
    const items=spec.items;if(!Array.isArray(items)||items.length<2||items.length>12||items.some(x=>!text(x.text)||text(x.text).length>500||!text(x.id))||new Set(items.map(x=>x.id)).size!==items.length||new Set(items.map(x=>normalize(x.text))).size!==items.length)return 'Provide two to twelve distinct ordered items.';
  }
  if(spec.media!==undefined){const m=spec.media;if(!m||typeof m!=='object'||Array.isArray(m)||!['image','audio'].includes(m.kind)||typeof m.id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(m.id)||typeof m.description!=='string'||!m.description.trim()||m.description.length>1000)return 'Use a school question-media upload with a description.';}
  if(q.question_type==='classification'){
    const categories=spec.categories,items=spec.items;
    if(!Array.isArray(categories)||categories.length<2||categories.length>8||categories.some(c=>!text(c.id)||!text(c.text)||text(c.text).length>200)||new Set(categories.map(c=>c.id)).size!==categories.length||new Set(categories.map(c=>normalize(c.text))).size!==categories.length)return 'Provide two to eight distinct categories.';
    if(!Array.isArray(items)||items.length<2||items.length>12||items.some(i=>!text(i.id)||!text(i.text)||text(i.text).length>500||!categories.some(c=>c.id===i.categoryId))||new Set(items.map(i=>i.id)).size!==items.length||new Set(items.map(i=>normalize(i.text))).size!==items.length)return 'Provide two to twelve distinct items with valid category keys.';
  }
  if(['hotspot','diagram_label'].includes(q.question_type)&&spec.media?.kind!=='image')return 'This format requires an uploaded image.';
  if(q.question_type==='hotspot'&&(!Array.isArray(spec.areas)||spec.areas.length<1||spec.areas.length>12||spec.areas.some((r:QuestionRecord)=>!r||!rectangle(r))))return 'Provide one to twelve valid answer rectangles in image percentages.';
  if(q.question_type==='diagram_label'){
    const labels=spec.labels,regions=spec.regions;
    if(!Array.isArray(labels)||labels.length<2||labels.length>12||labels.some(l=>!text(l.id)||!text(l.text)||text(l.text).length>200)||new Set(labels.map(l=>l.id)).size!==labels.length||new Set(labels.map(l=>normalize(l.text))).size!==labels.length)return 'Provide two to twelve distinct diagram labels.';
    if(!Array.isArray(regions)||regions.length<2||regions.length>labels.length||regions.some(r=>!r||!text(r.id)||!rectangle(r)||!labels.some(l=>l.id===r.labelId))||new Set(regions.map(r=>r.id)).size!==regions.length||new Set(regions.map(r=>r.labelId)).size!==regions.length)return 'Provide valid diagram regions, each with a different correct label.';
  }
  if(spec.partialCredit!==undefined&&typeof spec.partialCredit!=='boolean')return 'Invalid partial-credit policy.';
  return null;
}
export function authorQuestion(body:QuestionRecord):QuestionRecord {
  const type=bounded(body.questionType,30),raw=parseObject(body.responseSpec),spec:QuestionRecord={};
  if(['short_answer','fill_blank'].includes(type)){
    const accepted=Array.isArray(raw.acceptedAnswers)?raw.acceptedAnswers:[body.correctAnswer];if(accepted.some(v=>typeof v!=='string'))throw Error('Accepted answers must be text.');spec.acceptedAnswers=accepted.map(v=>bounded(v,1000));spec.caseSensitive=raw.caseSensitive===true;
  }else if(type==='numerical'){spec.value=raw.value;spec.tolerance=raw.tolerance??0;spec.unit=bounded(raw.unit,30);if(raw.decimalPlaces!==undefined&&raw.decimalPlaces!=='')spec.decimalPlaces=Number(raw.decimalPlaces);}
  else if(type==='matching'){spec.pairs=Array.isArray(raw.pairs)?raw.pairs.map(p=>({left:bounded(p.left,500),right:bounded(p.right,500),leftId:crypto.randomUUID(),rightId:crypto.randomUUID()})):[];}
  else if(type==='ordering'){spec.items=Array.isArray(raw.items)?raw.items.map(x=>({text:bounded(typeof x==='string'?x:x.text,500),id:crypto.randomUUID()})):[];}
  if(type==='classification'){
    const rawCategories=Array.isArray(raw.categories)?raw.categories:[],rawItems=Array.isArray(raw.items)?raw.items:[];if(rawCategories.length<2||rawCategories.length>8||rawItems.length<2||rawItems.length>12)throw Error('Classification needs 2–8 categories and 2–12 items.');
    spec.categories=rawCategories.map((c:unknown)=>({id:crypto.randomUUID(),text:bounded(typeof c==='string'?c:(c as QuestionRecord)?.text,200)}));
    spec.items=rawItems.map((i:QuestionRecord)=>({id:crypto.randomUUID(),text:bounded(i.text,500),categoryId:spec.categories[rawCategories.findIndex((c:unknown,j:number)=>typeof i.categoryIndex==='number'?j===i.categoryIndex:(c as QuestionRecord)?.id===i.categoryId)]?.id}));
  }
  if(type==='hotspot'&&(!Array.isArray(raw.areas)||raw.areas.length<1||raw.areas.length>12))throw Error('Provide 1–12 hotspot answer regions.');
  if(type==='hotspot')spec.areas=Array.isArray(raw.areas)?raw.areas.map((r:QuestionRecord)=>(authoredRectangle(r))):[];
  if(type==='diagram_label'){
    const rawLabels=Array.isArray(raw.labels)?raw.labels:[];if(rawLabels.length<2||rawLabels.length>12||!Array.isArray(raw.regions)||raw.regions.length<2||raw.regions.length>rawLabels.length)throw Error('Diagram labelling needs 2–12 labels and valid numbered regions.');
    spec.labels=rawLabels.map((l:unknown)=>({id:crypto.randomUUID(),text:bounded(typeof l==='string'?l:(l as QuestionRecord)?.text,200)}));
    spec.regions=Array.isArray(raw.regions)?raw.regions.map((r:QuestionRecord)=>({id:crypto.randomUUID(),...authoredRectangle(r),labelId:spec.labels[rawLabels.findIndex((l:unknown,j:number)=>typeof r.labelIndex==='number'?j===r.labelIndex:(l as QuestionRecord)?.id===r.labelId)]?.id})):[];
  }
  if(raw.media!==undefined){const m=parseObject(raw.media);spec.media={id:bounded(m.id,80),kind:bounded(m.kind,10),description:bounded(m.description,1000)};}
  if(['multiple_choice','matching','ordering','classification','diagram_label'].includes(type))spec.partialCredit=raw.partialCredit===true;
  const options=Array.isArray(body.options)?body.options.filter(o=>text(o.text)).map(o=>({id:crypto.randomUUID(),option_text:bounded(o.text,500),is_correct:o.correct===true||o.correct===1?1:0})):[];
  const q={question_type:type,prompt:bounded(body.prompt,4000),correct_answer:['short_answer','fill_blank'].includes(type)?spec.acceptedAnswers?.[0]||null:null,explanation:bounded(body.explanation,4000)||null,points:Number(body.points),difficulty:body.difficulty||'medium',bloom_level:bounded(body.bloomLevel,40)||null,response_spec_json:JSON.stringify(spec),options};
  const error=validateQuestion(q);if(error)throw Error(error);if(!['easy','medium','hard'].includes(q.difficulty))throw Error('Invalid difficulty.');return q;
}
/** Whitelist only response controls; never spread private author metadata to a learner. */
export function publicQuestion(q:QuestionRecord):QuestionRecord {
  const spec=parseObject(q.response_spec_json),publicSpec:QuestionRecord={};
  if(q.question_type==='numerical')publicSpec.unit=spec.unit||'';
  if(q.question_type==='matching'){publicSpec.left=(spec.pairs||[]).map((p:QuestionRecord)=>({id:p.leftId,text:p.left}));publicSpec.choices=(spec.pairs||[]).map((p:QuestionRecord)=>({id:p.rightId,text:p.right})).sort((a:QuestionRecord,b:QuestionRecord)=>String(a.id).localeCompare(String(b.id)));}
  if(q.question_type==='ordering')publicSpec.items=[...(spec.items||[])].sort((a:QuestionRecord,b:QuestionRecord)=>String(a.id).localeCompare(String(b.id)));
  if(spec.media)publicSpec.media={id:spec.media.id,kind:spec.media.kind,description:spec.media.description};
  if(q.question_type==='classification'){publicSpec.categories=(spec.categories||[]).map((c:QuestionRecord)=>({id:c.id,text:c.text})).sort((a:QuestionRecord,b:QuestionRecord)=>String(a.id).localeCompare(String(b.id)));publicSpec.items=(spec.items||[]).map((i:QuestionRecord)=>({id:i.id,text:i.text}));}
  if(q.question_type==='diagram_label'){publicSpec.labels=(spec.labels||[]).map((l:QuestionRecord)=>({id:l.id,text:l.text})).sort((a:QuestionRecord,b:QuestionRecord)=>String(a.id).localeCompare(String(b.id)));publicSpec.regions=(spec.regions||[]).map((r:QuestionRecord)=>({id:r.id,x:r.x,y:r.y,width:r.width,height:r.height}));}
  return {id:q.id,bank_id:q.bank_id,question_type:q.question_type,prompt:q.prompt,points:q.awarded_points??q.points,status:q.status,public_spec_json:JSON.stringify(publicSpec),language:parseObject(q.metadata_json).language||'en',correct_answer:null,explanation:null};
}
export function evaluateQuestion(q:QuestionRecord,input:QuestionRecord={}) {
  const spec=parseObject(q.response_spec_json),max=Number(q.awarded_points??q.points),type=q.question_type;
  if(type==='essay')return {score:0,isCorrect:null,manual:true};
  const response=input.answer,selected=Array.isArray(input.selectedOptionIds)?input.selectedOptionIds.map(String):[];
  if(selected.some(id=>!(q.options||[]).some((o:QuestionRecord)=>o.id===id)))throw Error('An answer contains an invalid option.');
  let fraction=0;
  if(['single_choice','multiple_choice','true_false'].includes(type)){
    const options=q.options||[],keys=options.filter((o:QuestionRecord)=>o.is_correct).map((o:QuestionRecord)=>o.id);
    if(new Set(selected).size!==selected.length||selected.some(id=>!options.some((o:QuestionRecord)=>o.id===id)))throw Error('An answer contains an invalid option.');
    if(type!=='multiple_choice'&&selected.length>1)throw Error('Choose only one answer.');
    const hits=selected.filter(id=>keys.includes(id)).length,wrong=selected.length-hits;
    fraction=type==='multiple_choice'&&spec.partialCredit?Math.max(0,(hits-wrong)/keys.length):hits===keys.length&&wrong===0?1:0;
  }else if(['short_answer','fill_blank'].includes(type)){
    if(typeof response==='string'&&text(response))fraction=(spec.acceptedAnswers||[q.correct_answer]).some((v:unknown)=>normalize(v,spec.caseSensitive)===normalize(response,spec.caseSensitive))?1:0;
  }else if(type==='numerical'){
    const value=typeof response==='object'&&response!==null?response.value:response,unit=typeof response==='object'&&response!==null?response.unit:'';
    if(finite(value)&&(!spec.unit||normalize(unit,true)===normalize(spec.unit,true))){const round=(n:number)=>spec.decimalPlaces===undefined?n:Number(n.toFixed(spec.decimalPlaces)),expected=round(Number(spec.value)),actual=round(Number(value));fraction=Math.abs(actual-expected)<=Number(spec.tolerance||0)+Number.EPSILON*Math.max(1,Math.abs(expected))*4?1:0;}
  }else if(type==='matching'){
    const answer=parseObject(response),pairs=spec.pairs||[],ids=Object.keys(answer);
    if(ids.some(id=>!pairs.some((p:QuestionRecord)=>p.leftId===id))||Object.values(answer).some(id=>id!==''&&!pairs.some((p:QuestionRecord)=>p.rightId===id)))throw Error('Invalid matching response.');
    const chosen=Object.values(answer).filter(Boolean);if(new Set(chosen).size!==chosen.length)throw Error('Use each matching choice once.');
    const correct=pairs.filter((p:QuestionRecord)=>answer[p.leftId]===p.rightId).length;
    fraction=spec.partialCredit?correct/pairs.length:correct===pairs.length?1:0;
  }else if(type==='ordering'){
    const answer=Array.isArray(response)?response:[],items=spec.items||[];
    if(answer.length>items.length||new Set(answer.filter(Boolean)).size!==answer.filter(Boolean).length||answer.some(id=>id!==''&&!items.some((x:QuestionRecord)=>x.id===id)))throw Error('Invalid ordering response.');
    const correct=items.filter((x:QuestionRecord,i:number)=>answer[i]===x.id).length;fraction=spec.partialCredit?correct/items.length:correct===items.length?1:0;
  }else if(type==='classification'){
    const answer=parseObject(response),items=spec.items||[],categories=spec.categories||[];
    if(response!==undefined&&response!==null&&(typeof response!=='object'||Array.isArray(response))||Object.keys(answer).some(id=>!items.some((i:QuestionRecord)=>i.id===id))||Object.values(answer).some(id=>id!==''&&!categories.some((c:QuestionRecord)=>c.id===id)))throw Error('Invalid classification response.');
    const correct=items.filter((i:QuestionRecord)=>answer[i.id]===i.categoryId).length;fraction=spec.partialCredit?correct/items.length:correct===items.length?1:0;
  }else if(type==='hotspot'){
    if(response!==undefined&&response!==null){
      if(typeof response!=='object'||Array.isArray(response)||Object.keys(response).some(k=>!['x','y'].includes(k)))throw Error('Invalid hotspot response.');
      if(response.x!==''&&response.x!==null&&response.y!==''&&response.y!==null){
        if(!finite(response.x)||!finite(response.y)||Number(response.x)<0||Number(response.x)>100||Number(response.y)<0||Number(response.y)>100)throw Error('Hotspot coordinates must be image percentages.');
        fraction=(spec.areas||[]).some((r:QuestionRecord)=>Number(response.x)>=r.x&&Number(response.x)<=r.x+r.width&&Number(response.y)>=r.y&&Number(response.y)<=r.y+r.height)?1:0;
      }
    }
  }else if(type==='diagram_label'){
    const answer=parseObject(response),regions=spec.regions||[],labels=spec.labels||[];
    if(response!==undefined&&response!==null&&(typeof response!=='object'||Array.isArray(response))||Object.keys(answer).some(id=>!regions.some((r:QuestionRecord)=>r.id===id))||Object.values(answer).some(id=>id!==''&&!labels.some((l:QuestionRecord)=>l.id===id)))throw Error('Invalid diagram response.');
    const chosen=Object.values(answer).filter(Boolean);if(new Set(chosen).size!==chosen.length)throw Error('Use each diagram label once.');
    const correct=regions.filter((r:QuestionRecord)=>answer[r.id]===r.labelId).length;fraction=spec.partialCredit?correct/regions.length:correct===regions.length?1:0;
  }else throw Error('Unsupported question type.');
  const score=Math.round(Math.max(0,Math.min(1,fraction))*max*1000000)/1000000;
  return {score,isCorrect:fraction===1?1:0,manual:false};
}

/** Teacher-facing response summary uses frozen labels instead of opaque choice IDs. */
export function describeResponse(q:QuestionRecord,r:QuestionRecord){
  const spec=parseObject(q.response_spec_json);let answer:unknown=r.answer_text;try{answer=JSON.parse(r.answer_text||'null');}catch{}
  if(['single_choice','multiple_choice','true_false'].includes(q.question_type)){let ids:string[]=[];try{ids=JSON.parse(r.selected_option_ids_json||'[]');}catch{}return ids.map(id=>(q.options||[]).find((o:QuestionRecord)=>o.id===id)?.option_text||'Unknown option').join('; ')||'Unanswered';}
  if(q.question_type==='matching'){const selected=parseObject(answer);return (spec.pairs||[]).map((p:QuestionRecord)=>`${p.left} → ${(spec.pairs||[]).find((choice:QuestionRecord)=>choice.rightId===selected[p.leftId])?.right||'Unanswered'}`).join('; ');}
  if(q.question_type==='ordering')return Array.isArray(answer)?answer.map((id:string)=>(spec.items||[]).find((x:QuestionRecord)=>x.id===id)?.text||'Unanswered').join(' → '):'Unanswered';
  if(q.question_type==='classification'){const chosen=parseObject(answer);return (spec.items||[]).map((i:QuestionRecord)=>i.text+' → '+((spec.categories||[]).find((c:QuestionRecord)=>c.id===chosen[i.id])?.text||'Unanswered')).join('; ');}
  if(q.question_type==='diagram_label'){const chosen=parseObject(answer);return (spec.regions||[]).map((r:QuestionRecord,i:number)=>'Region '+(i+1)+' → '+((spec.labels||[]).find((l:QuestionRecord)=>l.id===chosen[r.id])?.text||'Unanswered')).join('; ');}
  if(q.question_type==='hotspot'){const point=parseObject(answer);return finite(point.x)&&finite(point.y)?'Image point: '+point.x+'%, '+point.y+'%':'Unanswered';}
  if(q.question_type==='numerical'&&answer&&typeof answer==='object')return `${(answer as QuestionRecord).value??''} ${(answer as QuestionRecord).unit||''}`.trim()||'Unanswered';
  return String(r.answer_text||'Unanswered');
}
