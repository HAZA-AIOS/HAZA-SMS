"use client";
import {useState} from "react";
type Question={prompt:string;options:string[];answer:number;why:string};
export default function Practice({questions}:{questions:Question[]}) {
  const [at,setAt]=useState(0),[choice,setChoice]=useState<number|null>(null);
  const q=questions[at];
  if(!q)return null;
  return <div className="mt-4"><p className="text-sm">Question {at+1} of {questions.length}</p><p className="my-2 font-semibold">{q.prompt}</p>
    <div className="flex flex-wrap gap-2">{q.options.map((option,i)=><button type="button" key={i} aria-pressed={choice===i} className="rounded-lg border px-3 py-2" onClick={()=>setChoice(i)}>{option}</button>)}</div>
    {choice!==null&&<div className="mt-3" role="status"><p>{choice===q.answer?"Correct. "+q.why:"Try another answer."}</p>{choice===q.answer&&<button className="mt-2 underline" onClick={()=>{setAt((at+1)%questions.length);setChoice(null);}}>{at+1===questions.length?"Practice again":"Next question"}</button>}</div>}
  </div>;
}
