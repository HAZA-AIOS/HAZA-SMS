"use client";
import {useEffect,useState} from "react";
import {defaultReportPrintDesign,reportBlocks,type ReportPrintDesign} from "../lib/report-print-design";
import type {ReportColumn} from "../lib/report-selection";
import "./styles/report-designer.css";
type Saved={id:string;name:string;campus_id:string;revision:number;is_default:number;config:ReportPrintDesign};
const blockNames:Record<string,string>={branding:"School branding",title:"Title and filters",summary:"Grand totals",table:"Report table",notes:"Notes",signatures:"Signature areas"};
export default function ReportPrintDesigner({campusId,query,onSelect}:{campusId:string;query:string;onSelect:(id:string)=>void}){
  const [open,setOpen]=useState(false),[layouts,setLayouts]=useState<Saved[]>([]),[id,setId]=useState("");
  const [design,setDesign]=useState(defaultReportPrintDesign),[columns,setColumns]=useState<ReportColumn[]>([]);
  const [name,setName]=useState("My fee outstanding layout"),[isDefault,setIsDefault]=useState(false),[schoolScope,setSchoolScope]=useState(false);
  const [canManage,setCanManage]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const [html,setHtml]=useState(""),[previewError,setPreviewError]=useState(""),[previewBusy,setPreviewBusy]=useState(false),[automatic,setAutomatic]=useState(defaultReportPrintDesign);
  const selected=layouts.find(l=>l.id===id);
  useEffect(()=>{
    const c=new AbortController();setId("");onSelect("");setHtml("");setMessage("");setSchoolScope(false);setIsDefault(false);
    fetch("/api/reports/layouts?"+new URLSearchParams({campusId}),{signal:c.signal,cache:"no-store"}).then(async r=>{
      const data=await r.json();if(!r.ok)throw Error(data.error||"Unable to load report layouts.");
      const effective=data.layouts.find((l:Saved)=>l.is_default&&l.campus_id===campusId)||data.layouts.find((l:Saved)=>l.is_default&&l.campus_id==="");
      setLayouts(data.layouts);setCanManage(data.canManage);setAutomatic(effective?.config||data.defaultConfig);setDesign(effective?.config||data.defaultConfig);
    }).catch(e=>{if(!c.signal.aborted)setMessage(e.message);});return()=>c.abort();
  // onSelect is the stable React state setter supplied by the report panel.
  },[campusId,onSelect]);
  useEffect(()=>{
    if(!open)return;const c=new AbortController();
    const p=new URLSearchParams(query);p.set("setup","1");
    fetch("/api/reports?"+p,{signal:c.signal,cache:"no-store"}).then(async r=>{
      const data=await r.json();if(!r.ok)throw Error(data.error||"Unable to load report columns.");
      const source=data.spec.sorts as ReportColumn[];setColumns(source);
      setDesign(d=>d.columns.length?d:{...d,columns:source.map(col=>({key:col.key,label:col.label,width:col.key==="student"?20:10,visible:true}))});
    }).catch(e=>{if(!c.signal.aborted)setMessage(e.message);});return()=>c.abort();
  },[open,query]);
  useEffect(()=>{
    if(!open)return;const c=new AbortController();setHtml("");setPreviewError("");setPreviewBusy(true);
    const timer=setTimeout(()=>{
      const p=new URLSearchParams(query);p.set("format","print");p.set("draftDesign",JSON.stringify(design));
      fetch("/api/reports?"+p,{signal:c.signal,cache:"no-store"}).then(async r=>{
        if(!r.ok){const b=await r.json();throw Error(b.error||"Unable to preview this report.");}
        const text=await r.text();if(!c.signal.aborted)setHtml(text);
      }).catch(e=>{if(!c.signal.aborted)setPreviewError(e.message);}).finally(()=>{if(!c.signal.aborted)setPreviewBusy(false);});
    },650);return()=>{clearTimeout(timer);c.abort();};
  },[open,query,design]);
  function choose(value:string){
    setId(value);onSelect(value);setMessage("");const row=layouts.find(l=>l.id===value);
    const base=row?.config||automatic;setDesign({...base,columns:base.columns.length?base.columns:columns.map(col=>({key:col.key,label:col.label,width:col.key==="student"?20:10,visible:true}))});setName(row?.name||"My fee outstanding layout");setIsDefault(!!row?.is_default);setSchoolScope(!!row&&row.campus_id==="");
  }
  function change<K extends keyof ReportPrintDesign>(key:K,value:ReportPrintDesign[K]){setDesign(d=>({...d,[key]:value}));setMessage("");}
  function moveBlock(index:number,delta:number){const next=[...design.blocks];[next[index],next[index+delta]]=[next[index+delta],next[index]];change("blocks",next);}
  function moveColumn(index:number,delta:number){const next=[...design.columns];[next[index],next[index+delta]]=[next[index+delta],next[index]];change("columns",next);}
  async function save(copy=false){
    setBusy(true);setMessage("");try{
      const r=await fetch("/api/reports/layouts",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id:copy?undefined:id||undefined,revision:selected?.revision,campusId:copy?campusId:schoolScope?"":campusId,name,isDefault,config:design})});
      const data=await r.json();if(!r.ok)throw Error(data.error||"Unable to save report design.");
      const campus=copy?campusId:schoolScope?"":campusId;if(copy)setSchoolScope(false);if(isDefault)setAutomatic(design);setLayouts(rows=>[...rows.filter(l=>l.id!==data.id).map(l=>isDefault&&l.campus_id===campus?{...l,is_default:0}:l),{id:data.id,name,campus_id:campus,revision:data.revision,is_default:Number(isDefault),config:design}]);
      setId(data.id);onSelect(data.id);setMessage("Print design saved. It is ready for verification.");
    }catch(e){setMessage(e instanceof Error?e.message:"Unable to save report design.");}finally{setBusy(false);}
  }
  const inherited=!!selected&&selected.campus_id===""&&!!campusId;
  return <section className="report-designer" aria-label="Fee outstanding print design">
    <div className="report-design-toolbar"><label className="report-control">Print layout<select value={id} onChange={e=>choose(e.target.value)}><option value="">Automatic default</option>{layouts.map(l=><option key={l.id} value={l.id}>{l.name}{l.is_default?" · Default":""}{l.campus_id?" · Campus":" · School"}</option>)}</select></label>
      <button type="button" onClick={()=>setOpen(v=>!v)} aria-expanded={open}>{open?"Close print designer":"Configure print design"}</button></div>
    {message&&<p role="status">{message}</p>}
    {open&&<><p className="report-design-hint">Design the printed report using the current filters. Each row represents a voucher. Grouping and sorting are configured above. Grand totals include every matching row, across all pages.</p>
      <div className="report-design-settings">
        <label className="report-control">Printed title<input maxLength={120} value={design.title} onChange={e=>change("title",e.target.value)}/></label>
        <label className="report-control">Page orientation<select value={design.orientation} onChange={e=>change("orientation",e.target.value as ReportPrintDesign["orientation"])}><option value="portrait">A4 portrait</option><option value="landscape">A4 landscape</option></select></label>
        <label className="report-control">Margins (mm)<input type="number" min={5} max={25} value={design.margin} onChange={e=>change("margin",Number(e.target.value))}/></label>
        <label className="report-control">Font<select value={design.fontFamily} onChange={e=>change("fontFamily",e.target.value as ReportPrintDesign["fontFamily"])}>{["Arial","Georgia","Times New Roman"].map(f=><option key={f}>{f}</option>)}</select></label>
        <label className="report-control">Font size (pt)<input type="number" min={7} max={16} value={design.fontSize} onChange={e=>change("fontSize",Number(e.target.value))}/></label>
        <label className="report-control">Rows per sheet<input type="number" min={5} max={40} value={design.rowsPerPage} onChange={e=>change("rowsPerPage",Number(e.target.value))}/></label>
        <label className="report-control">Heading colour<input type="color" value={design.accent} onChange={e=>change("accent",e.target.value)}/></label>
      </div>
      <div className="report-design-checks">{([["showLogo","Original school / campus logo"],["showContacts","Campus contact details"],["repeatHeader","Repeat branding on each sheet"],["pageNumbers","Page numbers"],["striped","Alternating row colours"],["borders","Table borders"]] as const).map(([key,label])=><label key={key}><input type="checkbox" checked={design[key]} onChange={e=>change(key,e.target.checked)}/>{label}</label>)}</div>
      <details><summary>Columns and widths</summary><p>Use relative widths; the selected columns share the page width. Group labels and record counts stay visible in grouped reports.</p>
        <div className="report-design-columns">{design.columns.map((col,i)=><div key={col.key}>
          <label><input type="checkbox" checked={col.visible} onChange={e=>change("columns",design.columns.map((c,j)=>j===i?{...c,visible:e.target.checked}:c))}/>{columns.find(c=>c.key===col.key)?.label||col.key}</label>
          <input aria-label={col.key+" printed heading"} maxLength={80} value={col.label} onChange={e=>change("columns",design.columns.map((c,j)=>j===i?{...c,label:e.target.value}:c))}/>
          <input aria-label={col.key+" relative width"} type="number" min={1} max={100} value={col.width} onChange={e=>change("columns",design.columns.map((c,j)=>j===i?{...c,width:Number(e.target.value)}:c))}/>
          <button title={"Move "+col.key+" up"} aria-label={"Move "+col.key+" up"} disabled={!i} onClick={()=>moveColumn(i,-1)}>↑</button><button title={"Move "+col.key+" down"} aria-label={"Move "+col.key+" down"} disabled={i===design.columns.length-1} onClick={()=>moveColumn(i,1)}>↓</button>
        </div>)}</div></details>
      <details><summary>Page sections, notes and signature areas</summary><div className="report-design-blocks">{design.blocks.map((b,i)=><div key={b}><span>{blockNames[b]}</span><button title={"Move "+b+" up"} aria-label={"Move "+b+" up"} disabled={!i} onClick={()=>moveBlock(i,-1)}>↑</button><button title={"Move "+b+" down"} aria-label={"Move "+b+" down"} disabled={i===reportBlocks.length-1} onClick={()=>moveBlock(i,1)}>↓</button></div>)}</div>
        <label className="report-control">Report notes<textarea rows={3} maxLength={1500} value={design.notes} onChange={e=>change("notes",e.target.value)}/></label>
        <label className="report-control">Signature labels (one per line, up to four)<textarea rows={3} maxLength={180} value={design.signatures} onChange={e=>change("signatures",e.target.value)}/></label></details>
      {canManage&&<fieldset className="report-design-save" disabled={busy}><legend>Save print design</legend><label className="report-control">Design name<input value={name} maxLength={100} onChange={e=>setName(e.target.value)}/></label>
        {!campusId&&<p>This design will be available school-wide. Select a campus above to create a campus-specific design.</p>}
        <label><input type="checkbox" checked={isDefault} onChange={e=>setIsDefault(e.target.checked)}/>Use as default for {schoolScope||!campusId?"the school":"this campus"}</label>
        <p>School designs can be copied for a campus. Existing saved designs keep their scope.</p>
        <button type="button" disabled={inherited} onClick={()=>void save(false)}>Save design</button><button type="button" onClick={()=>void save(true)}>Save a copy</button>
      </fieldset>}
      <section className="report-design-preview"><h3>Print preview</h3><p>Long rows can continue onto another printed page. Table headings repeat automatically; PDF page numbers reflect the actual printed pages.</p>
        {previewBusy&&<p role="status">Preparing current report preview…</p>}{previewError&&<p role="alert">{previewError}</p>}
        {html&&<iframe title="Fee outstanding print preview" srcDoc={html} sandbox="allow-scripts allow-same-origin allow-modals"/>}
      </section>
    </>}
  </section>;
}
