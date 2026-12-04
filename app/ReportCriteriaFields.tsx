"use client";
import {useEffect,useId,useState} from "react";
import type {SelectionSpec,ReportColumn} from "../lib/report-selection";

type Filters=Record<string,string>;
type Change=(key:string,value:string)=>void;
type Option={value:string;label:string};
const collective={value:"",label:"Collective (all)"};
function Menu({label,value,onChange,options}:{label:string;value:string;onChange:(v:string)=>void;options:Option[]}){
  return <label className="report-control">{label}<select value={value} onChange={e=>onChange(e.target.value)}>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></label>;
}
function Lookup({field,value,query,change}:{field:ReportColumn;value:string;query:string;change:Change}){
  const id=useId(),[opened,setOpened]=useState(false),[text,setText]=useState(""),[page,setPage]=useState(0);
  const [items,setItems]=useState<string[]>([]),[more,setMore]=useState(false),[error,setError]=useState(false),[busy,setBusy]=useState(false);
  useEffect(()=>{
    if(!opened)return;
    const controller=new AbortController();
    const params=new URLSearchParams(query);params.set("option",field.key);params.set("q",text);params.set("offset",String(page*50));
    setBusy(true);setError(false);setItems([]);setMore(false);
    const timer=setTimeout(()=>{fetch("/api/reports?"+params,{signal:controller.signal,cache:"no-store"}).then(async r=>{
      if(!r.ok)throw Error();const data=await r.json();
      if(!controller.signal.aborted){setItems(data.options);setMore(data.hasMore);}
    }).catch(()=>{if(!controller.signal.aborted)setError(true);}).finally(()=>{if(!controller.signal.aborted)setBusy(false);});},text?120:0);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[query,text,page,opened,field.key]);
  const select=(v:string)=>{change("f."+field.key,v);setOpened(false);setText("");};
  return <div className="report-picker report-control" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setOpened(false);}} onKeyDown={e=>{if(e.key==="Escape"&&opened){e.preventDefault();e.stopPropagation();setOpened(false);}}}>
    <label htmlFor={id}>{field.label}</label><input id={id} type="search" autoComplete="off" aria-expanded={opened} aria-controls={opened?id+"-choices":undefined}
      placeholder="Collective (all)" value={opened?text:value} onFocus={()=>{setPage(0);setText("");setOpened(true);}} onClick={()=>setOpened(true)}
      onChange={e=>{setText(e.target.value);setPage(0);setOpened(true);}}/>
    {opened&&<div className="report-options" id={id+"-choices"} aria-label={field.label+" choices"}>
      <button type="button" onClick={()=>select("")}>Collective (all)</button>
      {items.map(v=><button type="button" aria-pressed={v===value} key={v} onClick={()=>select(v)}>{v}</button>)}
      {busy?<small>Loading choices…</small>:error?<small role="alert">Choices could not be loaded.</small>:!items.length?<small>No matches.</small>:null}
      {(page>0||more)&&<nav aria-label={field.label+" pages"}><button type="button" disabled={!page} onClick={()=>setPage(page-1)}>Previous</button><button type="button" disabled={!more} onClick={()=>setPage(page+1)}>Next</button></nav>}
    </div>}
  </div>;
}
export default function ReportCriteriaFields({reportKey,snapshot,query,values,change,from,to,onFrom,onTo,today}:
 {reportKey:string;snapshot:boolean;query:string;values:Filters;change:Change;from:string;to:string;onFrom:(v:string)=>void;onTo:(v:string)=>void;today:string}){
  const [spec,setSpec]=useState<SelectionSpec|null>(null),[error,setError]=useState(false),[retry,setRetry]=useState(0);
  const config=new URLSearchParams({key:reportKey,setup:"1"});
  const sourceParams=new URLSearchParams(query);
  for(const k of ["campusId","mode","detail","fine","payment"])if(sourceParams.has(k))config.set(k,sourceParams.get(k)!);
  const setupQuery=config.toString();
  useEffect(()=>{
    const controller=new AbortController();setSpec(null);setError(false);
    fetch("/api/reports?"+setupQuery,{signal:controller.signal,cache:"no-store"}).then(async r=>{if(!r.ok)throw Error();const body=await r.json();if(!controller.signal.aborted)setSpec(body.spec);})
      .catch(()=>{if(!controller.signal.aborted)setError(true);});
    return ()=>controller.abort();
  },[setupQuery,retry]);
  if(!spec)return <p role={error?"alert":"status"}>{error?<button type="button" onClick={()=>setRetry(v=>v+1)}>Retry loading report criteria</button>:"Loading report criteria…"}</p>;
  const mode=spec.controls.find(f=>f.key==="mode"),isBudget=reportKey==="financial.budget";
  const period=mode?((values.mode||mode.choices[0].value)==="all"?"all":"range"):isBudget?"month":snapshot?"all":values.period||"range";
  const group=values.group||"",groupCols=group==="batch"?["campus","class","section"]:[group];
  const sortOptions=group?[...spec.fields,...spec.sorts].filter((c,i,a)=>groupCols.includes(c.key)&&a.findIndex(f=>f.key===c.key)===i).concat([{key:"record_count",label:"Records"}]):spec.sorts;
  return <>
    {spec.controls.map(field=><Menu key={field.key} label={field.label} value={values[field.key]||field.choices[0].value} onChange={v=>change(field.key,v)} options={field.choices}/>)}
    {!mode&&!snapshot&&!isBudget&&spec.dated&&<Menu label="Reporting period" value={period} onChange={v=>change("period",v)} options={[{value:"range",label:"Date range"},{value:"month",label:"Calendar month"},{value:"all",label:"All dates"}]}/>}
    {period==="range"&&(spec.dated||mode)&&<><label className="report-control">From date<input type="date" value={from} onChange={e=>onFrom(e.target.value)}/></label><label className="report-control">To date<input type="date" value={to} onChange={e=>onTo(e.target.value)}/></label></>}
    {period==="month"&&<label className="report-control">Reporting month<input type="month" value={values.month||today.slice(0,7)} onChange={e=>change("month",e.target.value)}/></label>}
    {!!spec.basis.length&&<Menu label="Selection basis" value={values.basis||"all"} onChange={v=>change("basis",v)} options={spec.basis}/>}
    {spec.fields.filter(f=>values.basis!=="batch"||f.key!==spec.personKey).map(f=><Lookup key={f.key} field={f} value={values["f."+f.key]||""} query={query} change={change}/>)}
    {!!spec.amounts.length&&<>
      <Menu label="Amount filter" value={values.amountKey||""} onChange={v=>change("amountKey",v)} options={[{value:"",label:"Any amount"},...spec.amounts.map(c=>({value:c.key,label:c.label}))]}/>
      {values.amountKey&&<><label className="report-control">Minimum amount<input type="number" step="any" value={values.min||""} onChange={e=>change("min",e.target.value)}/></label><label className="report-control">Maximum amount<input type="number" step="any" value={values.max||""} onChange={e=>change("max",e.target.value)}/></label></>}
    </>}
    {!!spec.groups.length&&<Menu label="Group by" value={group} onChange={v=>change("group",v)} options={[{...collective,label:"Individual records"},...spec.groups]}/>}
    <Menu label="Sort by" value={values.sort||""} onChange={v=>change("sort",v)} options={[{value:"",label:"Report default"},...sortOptions.map(f=>({value:f.key,label:f.label}))]}/>
    {!!values.sort&&<Menu label="Sort order" value={values.direction||"asc"} onChange={v=>change("direction",v)} options={[{value:"asc",label:"Ascending"},{value:"desc",label:"Descending"}]}/>}
    {reportKey==="financial.vouchers"&&!group&&<Menu label="Print format" value={values.voucherPrint||"copies"} onChange={v=>change("voucherPrint",v)} options={[{value:"copies",label:"Individual vouchers in one print job"},{value:"register",label:"Voucher register"}]}/>}
    {!group&&reportKey!=="financial.vouchers"&&reportKey!=="fees.receivables"&&spec.sorts.length>5&&<Menu label="Report format" value={values.layout||"full"} onChange={v=>change("layout",v)} options={[{value:"full",label:"Detailed list"},{value:"compact",label:"Compact list (first five columns)"}]}/>}
    {reportKey!=="fees.receivables"&&<>
    <Menu label="Print header" value={values.header||"logo"} onChange={v=>change("header",v)} options={[{value:"logo",label:"With school logo"},{value:"plain",label:"Without logo"}]}/>
    <Menu label="Page orientation" value={values.orientation||"auto"} onChange={v=>change("orientation",v)} options={[{value:"auto",label:"Automatic"},{value:"portrait",label:"Portrait"},{value:"landscape",label:"Landscape"}]}/>
    </>}
  </>;
}
