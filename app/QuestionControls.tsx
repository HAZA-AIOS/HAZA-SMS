'use client';
import {useEffect,useRef,type ReactNode,type FormEvent} from 'react';
import {ClassificationResponse,ImageQuestionResponse,QuestionStimulus} from './ui/AdvancedQuestionControls';
import {parseObject,type QuestionRecord} from '../lib/question-types';
export function AssessmentDialog({title,children,onClose,className=""}:{title:string;children:ReactNode;onClose:()=>void;className?:string}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const dialog=ref.current;if(!dialog)return;const opener=document.activeElement;dialog.showModal();return()=>{if(dialog.open)dialog.close();if(opener instanceof HTMLElement&&opener.isConnected)opener.focus();}},[]);
  return <dialog ref={ref} className={`question-dialog ${className}`} onCancel={event=>{event.preventDefault();event.stopPropagation();onClose();}} onClose={event=>{event.stopPropagation();onClose();}} aria-label={title}><header><h2>{title}</h2><button type="button" onClick={onClose} aria-label="Close dialog">×</button></header><div className="lms-dialog-body">{children}</div></dialog>;
}
export function responseFromForm(q:QuestionRecord,form:FormData){
  const spec=parseObject(q.public_spec_json);
  let answer:unknown=form.get(`answer-${q.id}`);
  if(q.question_type==='numerical')answer={value:form.get(`answer-${q.id}`),unit:form.get(`unit-${q.id}`)};
  if(q.question_type==='matching')answer=Object.fromEntries((spec.left||[]).map((x:QuestionRecord)=>[x.id,form.get(`match-${q.id}-${x.id}`)||'']));
  if(q.question_type==='ordering')answer=form.getAll(`order-${q.id}`);
  if(q.question_type==='classification')answer=Object.fromEntries((spec.items||[]).map((i:QuestionRecord)=>[i.id,form.get('classify-'+q.id+'-'+i.id)||'']));
  if(q.question_type==='hotspot')answer={x:form.get('point-x-'+q.id),y:form.get('point-y-'+q.id)};
  if(q.question_type==='diagram_label')answer=Object.fromEntries((spec.regions||[]).map((r:QuestionRecord)=>[r.id,form.get('diagram-'+q.id+'-'+r.id)||'']));
  return {questionId:q.id,answer,selectedOptionIds:form.getAll(`option-${q.id}`)};
}
export function QuestionResponse({question:q,options=[],response,onResponseChange}:{question:QuestionRecord;options?:QuestionRecord[];response?:QuestionRecord|null;onResponseChange?:()=>void}){
  const spec=parseObject(q.public_spec_json),type=q.question_type,lang=q.language||'en';
  return <fieldset className="question-response" lang={lang} dir={/^(ur|ar|fa)(-|$)/.test(lang)?'rtl':'auto'}><legend>{q.prompt} <span>({q.points} marks)</span></legend>
    {!['hotspot','diagram_label'].includes(type)&&<QuestionStimulus media={spec.media}/>}
    {type==='classification'?<ClassificationResponse key={q.id} q={q} spec={spec} response={response} onResponseChange={onResponseChange}/>:
    ['hotspot','diagram_label'].includes(type)?<ImageQuestionResponse key={q.id} q={q} spec={spec} response={response} onResponseChange={onResponseChange}/>:
    ['single_choice','multiple_choice','true_false'].includes(type)?options.map(o=><label className="question-choice" key={o.id}><input type={type==='multiple_choice'?'checkbox':'radio'} name={`option-${q.id}`} value={o.id} defaultChecked={response?.selectedOptionIds?.includes(o.id)||false}/><span>{o.option_text}</span></label>):
    type==='numerical'?<div className="question-numeric"><label>Numerical answer<input name={`answer-${q.id}`} type="number" step="any" defaultValue={response?.answer?.value??""}/></label>{spec.unit&&<label>Unit<input name={`unit-${q.id}`} placeholder={spec.unit} autoComplete="off" defaultValue={response?.answer?.unit||""}/></label>}</div>:
    type==='matching'?(spec.left||[]).map((left:QuestionRecord)=><label key={left.id}>{left.text}<select name={`match-${q.id}-${left.id}`} defaultValue={response?.answer?.[left.id]||""}><option value="">Select a match</option>{(spec.choices||[]).map((right:QuestionRecord)=><option key={right.id} value={right.id}>{right.text}</option>)}</select></label>):
    type==='ordering'?(spec.items||[]).map((_:unknown,i:number)=><label key={i}>Position {i+1}<select name={`order-${q.id}`} defaultValue={response?.answer?.[i]||""}><option value="">Select an item</option>{spec.items.map((item:QuestionRecord)=><option key={item.id} value={item.id}>{item.text}</option>)}</select></label>):
    <label>{type==='essay'?'Written response':type==='fill_blank'?'Complete the blank':'Your answer'}<textarea name={`answer-${q.id}`} rows={type==='essay'?6:2} maxLength={2000} defaultValue={typeof response?.answer==='string'?response.answer:""}/></label>}
  </fieldset>;
}
export type QuestionSubmit=(event:FormEvent<HTMLFormElement>)=>void;
