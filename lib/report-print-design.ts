import {escapeReportText as esc, type ReportIdentity} from "./report-layout";
import type {ReportColumn} from "./report-selection";

export const reportBlocks = ["branding","title","summary","table","notes","signatures"] as const;
export type ReportBlock = typeof reportBlocks[number];
export type ReportPrintDesign = {
  title:string; orientation:"portrait"|"landscape"; margin:number; fontFamily:"Arial"|"Georgia"|"Times New Roman";
  fontSize:number; accent:string; striped:boolean; borders:boolean; showLogo:boolean; showContacts:boolean;
  repeatHeader:boolean; pageNumbers:boolean; rowsPerPage:number; notes:string; signatures:string;
  blocks:ReportBlock[]; columns:Array<{key:string;label:string;width:number;visible:boolean}>;
};
export function defaultReportPrintDesign():ReportPrintDesign {
  return {title:"Fee Outstanding Report",orientation:"landscape",margin:10,fontFamily:"Arial",fontSize:9,accent:"#164e43",
    striped:true,borders:true,showLogo:true,showContacts:true,repeatHeader:true,pageNumbers:true,rowsPerPage:22,
    notes:"",signatures:"Prepared by\nChecked by\nPrincipal",blocks:[...reportBlocks],columns:[]};
}
export function validateReportPrintDesign(input:unknown):ReportPrintDesign {
  if(!input||typeof input!=="object"||Array.isArray(input))throw Error("Choose a valid report design.");
  const d=input as ReportPrintDesign;
  const string=(v:unknown,max:number)=>typeof v==="string"&&v.length<=max;
  if(!string(d.title,120)||!d.title.trim()||!["portrait","landscape"].includes(d.orientation)||
    !["Arial","Georgia","Times New Roman"].includes(d.fontFamily)||!/^#[0-9a-f]{6}$/i.test(d.accent)||
    !Number.isFinite(d.margin)||d.margin<5||d.margin>25||!Number.isFinite(d.fontSize)||d.fontSize<7||d.fontSize>16||
    !Number.isInteger(d.rowsPerPage)||d.rowsPerPage<5||d.rowsPerPage>40||!string(d.notes,1500)||!string(d.signatures,180)||
    d.signatures.split("\n").filter(Boolean).length>4)throw Error("Check the page settings, title and notes.");
  for(const key of ["striped","borders","showLogo","showContacts","repeatHeader","pageNumbers"] as const)
    if(typeof d[key]!=="boolean")throw Error("Check the report display options.");
  if(!Array.isArray(d.blocks)||d.blocks.length!==reportBlocks.length||new Set(d.blocks).size!==reportBlocks.length||
    d.blocks.some(b=>!reportBlocks.includes(b)))throw Error("Keep each report section once.");
  if(!Array.isArray(d.columns)||d.columns.length>32||new Set(d.columns.map(c=>c.key)).size!==d.columns.length||
    d.columns.some(c=>!c||!string(c.key,60)||!/^[a-z_]+$/.test(c.key)||!string(c.label,80)||!c.label.trim()||
      !Number.isFinite(c.width)||c.width<1||c.width>100||typeof c.visible!=="boolean"))throw Error("Check report columns and widths.");
  if(d.columns.length&&!d.columns.some(c=>c.visible))throw Error("Keep at least one column visible.");
  return {...d,title:d.title.trim(),columns:d.columns.map(c=>({...c,label:c.label.trim()}))};
}
export function designedColumns(columns:ReportColumn[],design:ReportPrintDesign,grouped=false){
  const configured=design.columns.filter(c=>c.visible).flatMap(c=>{const source=columns.find(s=>s.key===c.key);return source?[{...source,label:c.label,width:c.width}]:[];});
  // Grouping changes the data shape: retain group labels and counts even when a detail layout hides them.
  const required=grouped?columns.filter(c=>!design.columns.some(s=>s.key===c.key)).map(c=>({...c,width:12})):[];
  return design.columns.length&&configured.length?[...required,...configured]:columns.map(c=>({...c,width:12}));
}
const money=(v:unknown,currency:string)=>v==null?"":[currency,Number(v).toLocaleString("en-GB",{maximumFractionDigits:2})].filter(Boolean).join(" ");
export function renderDesignedReport(identity:ReportIdentity,columns:ReportColumn[],rows:Record<string,unknown>[],
  values:Array<[string,string]>,design:ReportPrintDesign,grouped=false){
  const d=validateReportPrintDesign(design),cols=designedColumns(columns,d,grouped),count=Math.max(1,Math.ceil(rows.length/d.rowsPerPage));
  const sums=columns.filter(c=>c.type==="money").map(c=>[c.label,money(rows.reduce((n,row)=>n+(Number(row[c.key])||0),0),identity.currency)]);
  const safeLogo=/^\/(?!\/)/.test(identity.logo)&&!/[\\\x00-\x1f]/.test(identity.logo)?identity.logo:"";
  const brand=`<header class="branding">${d.showLogo&&safeLogo?`<img alt="School logo" src="${esc(safeLogo)}">`:""}<div><h1 dir="auto">${esc(identity.school)}</h1><strong>${esc(identity.campus)}</strong>${d.showContacts?`<address>${esc(identity.address)}</address><p>${[identity.phone,identity.email,identity.website].filter(Boolean).map(esc).join(" · ")}</p>`:""}</div></header>`;
  const summary=`<section class="summary" aria-label="Report totals">${[["Rows",String(rows.length)],...sums].map(([k,v])=>`<div><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join("")}</section>`;
  const totalWidth=cols.reduce((n,c)=>n+c.width,0);
  const head=`<colgroup>${cols.map(c=>`<col style="width:${c.width/totalWidth*100}%">`).join("")}</colgroup><thead><tr>${cols.map(c=>`<th scope="col">${esc(c.label)}</th>`).join("")}</tr></thead>`;
  let pages="";
  for(let page=0;page<count;page++){
    const part=rows.slice(page*d.rowsPerPage,(page+1)*d.rowsPerPage),last=page===count-1;
    const table=`<table>${head}<tbody>${part.length?part.map(row=>`<tr>${cols.map(c=>`<td${c.type==="money"?' class="amount"':""}>${esc(c.type==="money"?money(row[c.key],identity.currency):row[c.key])}</td>`).join("")}</tr>`).join(""):`<tr><td colspan="${cols.length}">No records match the selected filters.</td></tr>`}</tbody></table>`;
    const blocks:Record<ReportBlock,string>={branding:page===0||d.repeatHeader?brand:"",title:`<section class="report-heading"><h2>${esc(d.title)}</h2><p>${esc(identity.date)}</p>${page===0?`<dl>${values.map(([k,v])=>`<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>`:""}</section>`,summary:last?summary:"",table,
      notes:last&&d.notes?`<section class="notes">${esc(d.notes)}</section>`:"",signatures:last?`<section class="signatures">${d.signatures.split("\n").filter(Boolean).map(s=>`<div>${esc(s)}</div>`).join("")}</section>`:""};
    pages+=`<article class="sheet">${d.blocks.map(b=>blocks[b]).join("")}${d.pageNumbers?`<footer>Sheet ${page+1} of ${count}</footer>`:""}</article>`;
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(d.title)}</title><style>
  @page{size:A4 ${d.orientation};margin:${d.margin}mm;${d.pageNumbers?'@bottom-center{content:"Page " counter(page) " of " counter(pages);font:8pt Arial}':""}}
  *{box-sizing:border-box}body{margin:0;color:#17212b;background:#e7e9ed;font:${d.fontSize}pt/1.35 "${d.fontFamily}",serif}
  .sheet{position:relative;background:white;max-width:${d.orientation==="landscape"?297:210}mm;margin:1rem auto;padding:${d.margin}mm;box-shadow:0 2px 12px #0002;break-after:page}.sheet:last-child{break-after:auto}
  .branding{display:flex;align-items:center;gap:4mm;border-bottom:2px solid ${d.accent};padding-bottom:3mm;break-inside:avoid}.branding img{width:20mm;height:22mm;object-fit:contain}h1{font-size:17pt;margin:0;color:${d.accent}}address{font-style:normal;white-space:pre-line}.branding p{margin:1mm 0}.report-heading{margin:3mm 0;break-inside:avoid}h2{font-size:14pt;color:${d.accent};margin:0}.report-heading p{margin:1mm 0}dl{display:flex;flex-wrap:wrap;gap:1mm 5mm;margin:2mm 0}dl div{display:flex;gap:1mm}dt{font-weight:bold}dd{margin:0}
  table{width:100%;table-layout:fixed;border-collapse:collapse;margin:3mm 0}th,td{padding:1.5mm;vertical-align:top;overflow-wrap:anywhere;border:${d.borders?"1px solid #cbd1d6":"0"}}th{background:${d.accent};color:white;text-align:left}thead{display:table-header-group}tr{break-inside:avoid}.amount{text-align:right;font-variant-numeric:tabular-nums}${d.striped?"tbody tr:nth-child(even){background:#f0f3f5}":""}
  .summary{display:flex;flex-wrap:wrap;gap:3mm;padding:3mm;background:#f0f3f5;break-inside:avoid}.summary div{flex:1;min-width:22mm}.summary span,.summary strong{display:block}.notes{white-space:pre-wrap;margin:4mm 0;overflow-wrap:anywhere;break-inside:avoid}.signatures{display:flex;gap:8mm;margin-top:16mm;break-inside:avoid}.signatures div{flex:1;border-top:1px solid #52606d;padding-top:2mm;text-align:center}footer{text-align:right;margin-top:4mm;font-size:8pt}.actions{text-align:center;margin:1rem}.actions button{padding:.6rem 1rem;cursor:pointer}
  @media print{body{background:white}.sheet{max-width:none;box-shadow:none;margin:0;padding:0}footer,.actions{display:none}th,.summary,tbody tr{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
  </style></head><body>${pages}<nav class="actions"><button onclick="window.print()">Print / Save PDF</button></nav></body></html>`;
}
