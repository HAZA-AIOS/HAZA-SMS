import {parseObject,type QuestionRecord as Row} from './question-types';
const lines=(v:unknown)=>String(v??'').split('\n').map(s=>s.trim()).filter(Boolean);
export function advancedSpecFromForm(type:string,form:FormData){
 const spec:Row={};
 if(type==='classification'){
  spec.categories=lines(form.get('categories'));
  spec.items=lines(form.get('classificationItems')).map(line=>{const p=line.split('|').map(s=>s.trim());if(p.length!==2||!/^\d+$/.test(p[1]))throw Error('Each item needs Item text | category number.');return {text:p[0],categoryIndex:Number(p[1])-1};});
 }
 if(type==='hotspot'||type==='diagram_label'){
  const raw=lines(form.get('regions'));
  const rectangles=raw.map(line=>{const parts=line.split(',').map(s=>s.trim());if(parts.length!==(type==='hotspot'?4:5)||parts.some(s=>!s||!Number.isFinite(Number(s))))throw Error('Each region needs x, y, width, height'+(type==='diagram_label'?', label number':'')+'.');return {x:Number(parts[0]),y:Number(parts[1]),width:Number(parts[2]),height:Number(parts[3]),...(type==='diagram_label'?{labelIndex:Number(parts[4])-1}:{})};});
  if(type==='hotspot')spec.areas=rectangles;else{spec.labels=lines(form.get('diagramLabels'));spec.regions=rectangles;}
 }
 return spec;
}
export function advancedAuthorFields(question:Row|null){
 const spec=parseObject(question?.response_spec_json);
 return {categories:(spec.categories||[]).map((c:Row)=>c.text).join('\n'),classificationItems:(spec.items||[]).map((i:Row)=>i.text+' | '+((spec.categories||[]).findIndex((c:Row)=>c.id===i.categoryId)+1)).join('\n'),diagramLabels:(spec.labels||[]).map((l:Row)=>l.text).join('\n'),regions:(question?.question_type==='hotspot'?spec.areas||[]:spec.regions||[]).map((r:Row)=>[r.x,r.y,r.width,r.height,...(question?.question_type==='diagram_label'?[(spec.labels||[]).findIndex((l:Row)=>l.id===r.labelId)+1]:[])].join(', ')).join('\n')};
}
