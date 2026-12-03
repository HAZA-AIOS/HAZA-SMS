export type ReportIdentity = {
  school: string; campus: string; address: string; website: string;
  email: string; phone: string; whatsapp?: string; logo: string; date: string; currency: string;
};
export type ReportLayout = "official" | "general" | "wide" | "student" | "student-wide" | "employee";
type ReportOptions = {
  identity: ReportIdentity;
  layout: ReportLayout;
  title: string;
  values?: Array<[string, string]>;
  facts?: Array<[string, unknown]>;
  photoId?: string;
  className?: string;
  /** HTML composed by the report route from escaped values, or by reportTable. */
  content: string;
  orientationLinks?: {portrait: string; landscape: string};
};

const entities: Record<string, string> = {"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"};
export function escapeReportText(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, c => entities[c]);
}

export function reportTable(headers: string[], rows: unknown[][]): string {
  const headings = headers.map(h => '<th scope="col">'+escapeReportText(h)+'</th>').join("");
  const body = rows.map(row => "<tr>"+headers.map((_,i) => "<td>"+escapeReportText(row[i])+"</td>").join("")+"</tr>").join("");
  return "<table><thead><tr>"+headings+"</tr></thead><tbody>"+body+"</tbody></table>";
}

function localUrl(url: string): string {
  // Files and preview links stay on the dashboard's origin.
  return /^(?:\/(?!\/)|\?)/.test(url) && !/[\\\x00-\x1f]/.test(url) ? escapeReportText(url) : "";
}

function brand(identity: ReportIdentity): string {
  const logo = localUrl(identity.logo);
  const contacts = [["Website",identity.website],["Email",identity.email],["Phone",identity.phone],["WhatsApp",identity.whatsapp]];
  const lines = contacts.filter(([,value])=>value).map(([label,value]) =>
    '<span><span class="contact-label">'+label+'</span> '+escapeReportText(value)+'</span>').join("");
  return '<section class="brand"><div class="logo">'+(logo ? '<img alt="School logo" src="'+logo+'" onerror="this.hidden=true">' : '')+
    '</div><div class="school"><div class="school-name"><h1 dir="auto">'+escapeReportText(identity.school)+'</h1>'+
    '<span class="campus" dir="auto">'+escapeReportText(identity.campus)+'</span></div>'+
    '<address dir="auto">'+escapeReportText(identity.address)+'</address><div class="contact">'+lines+'</div></div></section>';
}

function details(facts: Array<[string, unknown]>, className: string): string {
  return '<dl class="'+className+'">'+facts.map(([label,value]) =>
    '<div><dt>'+escapeReportText(label)+'</dt><dd dir="auto">'+escapeReportText(value)+'</dd></div>').join("")+'</dl>';
}

function valuesPanel(options: ReportOptions): string {
  if (!options.values?.length) return "";
  const label = options.title === "Student Fee Statement" ? "Statement totals" : "Report values";
  return '<section class="values" aria-label="'+label+'">'+options.values.map(([label,value]) =>
    '<div><span>'+escapeReportText(label)+'</span><strong dir="auto">'+escapeReportText(value)+'</strong></div>').join("")+'</section>';
}

function person(options: ReportOptions): string {
  const facts = [...(options.facts || [])];
  if (!facts.some(([label])=>label.toLowerCase()==="current date")) facts.unshift(["Current date",options.identity.date]);
  const photo = options.photoId
    ? '<img alt="'+(options.layout==="employee"?"Employee":"Student")+' photo" src="/api/assets/'+escapeReportText(encodeURIComponent(options.photoId))+'?preview=1" onerror="this.hidden=true">'
    : "";
  return details(facts,"facts")+'<div class="portrait">'+photo+'</div>';
}

function stylesheet(landscape: boolean): string {
  return `
.voucher-copy{break-inside:avoid;margin:0 0 8mm}.voucher-copy + .voucher-copy{border-top:1px dashed #788597;padding-top:4mm}.voucher-copy h3{margin:.25rem 0 .55rem}
@page {size:A4 ${landscape?"landscape":"portrait"};margin:7mm 7mm 12mm;@bottom-center{content:"Page " counter(page) " of " counter(pages);font:9pt Arial,sans-serif;color:#262925}}
*{box-sizing:border-box}[hidden]{display:none!important}
body{margin:0;background:#eef0f1;color:#141913;font:10pt/1.35 Arial,"Noto Sans Arabic",sans-serif}
main{width:100%;max-width:${landscape?"297mm":"210mm"};margin:1rem auto;padding:6mm;background:white;box-shadow:0 1px 8px #15202020}
.identity,.data,.values,.title-band,.title-box,.wide-summary{border:1px solid #989b90}
.identity{display:grid;gap:3mm;align-items:center;padding:2.5mm;background:#f5ffc9}
.brand{display:grid;grid-template-columns:clamp(13mm,17%,23mm) minmax(0,1fr);align-items:center;gap:1.6mm;min-width:0}
.logo img{display:block;width:100%;height:24mm;object-fit:contain}
.school{min-width:0;overflow-wrap:anywhere;font-size:8.5pt}
.school-name{display:flex;align-items:baseline;flex-wrap:wrap;gap:0 1.8mm}
.school h1{margin:0;font-size:14pt;line-height:1.12;font-weight:800;text-transform:uppercase}
.campus{color:#a92027;font-weight:650}.school address{font-style:normal;white-space:pre-line;margin:.8mm 0}
.contact{display:flex;flex-wrap:wrap;gap:.3mm 2mm}
.contact-label{font-size:.88em;font-weight:600;color:#34634c}
h2{margin:0;font-size:12pt;line-height:1.2;overflow-wrap:anywhere}
h3{font-size:10pt;margin:2.5mm 0 1mm;break-after:avoid}
dl{margin:0}.facts,.scope-facts{font-size:8pt;min-width:0}
.facts div,.scope-facts div{display:grid;grid-template-columns:minmax(0,41%) minmax(0,1fr);gap:.6mm 1mm;align-items:baseline}
dt,dd{margin:0;overflow-wrap:anywhere}dt{color:#304334}dd{font-weight:600}
.portrait{width:100%;height:24mm;border:1px solid #a2a895;border-radius:3mm;overflow:hidden}
.portrait img{width:100%;height:100%;object-fit:contain}
.values{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(23mm,100%),1fr));gap:1mm 0;padding:2mm 0;text-align:center;background:#e1e2e1}
.values div{padding:0 1.2mm;overflow-wrap:anywhere}.values div+div{border-left:1px solid #b5b9b6}
.values span{display:block;font-size:8pt}.values strong{display:block;font-size:10pt;font-variant-numeric:tabular-nums}
.identity+.values,.identity+.data,.values+.data,.title-band,.title-band+.data{margin-top:1.6mm}
.title-box{border-radius:2mm;padding:3mm;background:#c6d1e8;text-align:center}
.official-heading{align-self:stretch;display:flex;flex-direction:column;justify-content:space-between;gap:2mm;text-align:center}
.official-heading .scope-facts{display:flex;justify-content:space-around;flex-wrap:wrap;gap:1mm 2mm}
.official-heading .scope-facts div{display:flex;flex-wrap:wrap;justify-content:center;gap:1mm}
.wide-summary{display:grid;align-content:center;gap:1.5mm;padding:2mm;background:#e1e2e1;text-align:center;align-self:stretch}
.wide-summary .values{background:transparent;border:0;padding:0}
[data-layout="general"] .identity,[data-layout="official"] .identity{grid-template-columns:minmax(0,1.8fr) minmax(0,1fr)}
[data-layout="student"] .identity,[data-layout="employee"] .identity{grid-template-columns:minmax(0,1.8fr) minmax(0,1fr) 20mm}
[data-layout="wide"] .identity{grid-template-columns:minmax(0,1.25fr) minmax(0,.52fr) minmax(0,1.65fr)}
[data-layout="student-wide"] .identity{grid-template-columns:minmax(0,1.4fr) minmax(0,1.6fr) minmax(0,.95fr) 17mm}
.title-band{padding:1.7mm 4mm;background:#c4d6ff}
.data{min-height:${landscape?"112mm":"150mm"};padding:2.3mm 2.7mm}
table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:8.3pt;line-height:1.28;margin-bottom:1.6mm}
th,td{padding:1.1mm;border:1px solid #c2c6c5;vertical-align:top;overflow-wrap:anywhere;white-space:normal}
th{background:#eef1f3;text-align:start}thead{display:table-header-group}tr{break-inside:avoid}tbody tr:nth-child(even){background:#f8f9fa}
.historical th:nth-child(1){width:13%}.historical th:nth-child(2){width:19%}.historical th:nth-child(3){width:29%}
.note{font-size:8pt;color:#41514b}.actions{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:.75rem;margin:1rem}
.actions a,.actions button{font:inherit;color:#153755}.actions button{cursor:pointer;border:1px solid #355875;border-radius:5px;padding:.45rem .85rem;background:#fff}
.actions a[aria-current="page"]{font-weight:bold}
@media screen and (max-width:650px){main{margin:0;padding:2mm}main[data-layout] .identity{grid-template-columns:minmax(0,1fr) auto;gap:1.5mm}.brand,.title-box,.official-heading,.wide-summary,.scope-facts{grid-column:1/-1}.portrait{width:16mm;height:19mm}.facts{grid-column:1;grid-row:auto}.values strong{font-size:9pt}.data{overflow-x:auto}.data table{min-width:105mm}}
@media print{body{background:#fff}main{margin:0;max-width:none;padding:0;box-shadow:none}.actions{display:none}.identity,.values,.title-band{break-inside:avoid;break-after:avoid}.data{box-decoration-break:clone}.identity,.values,.title-box,.wide-summary,.title-band,th,tbody tr{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
`;
}

export function renderReport(options: ReportOptions): string {
  const {identity,layout}=options;
  const landscape=layout==="wide" || layout==="student-wide";
  const heading="<h2>"+escapeReportText(options.title)+"</h2>", values=valuesPanel(options);
  let header=brand(identity), below="";
  if (layout==="wide" || layout==="student-wide") {
    const summary='<div class="wide-summary">'+heading+values+'</div>';
    if(layout==="wide") header+=details([["Current date",identity.date],["Class",options.className]],"scope-facts")+summary;
    else header+=summary+person(options);
  } else if (layout==="official") {
    header+='<div class="official-heading">'+heading+details([["Class",options.className],["Current date",identity.date]],"scope-facts")+'</div>';
    below=values;
  } else if (layout==="general") {
    header+='<div class="title-box">'+heading+'</div>';
    below=values;
  } else {
    header+=person(options);
    below=values+'<div class="title-band">'+heading+'</div>';
  }
  const links=options.orientationLinks;
  const orientations=links ? (["portrait","landscape"] as const).map(orientation=>{
    const href=localUrl(links[orientation]);
    if(!href)return "";
    const current=orientation===(landscape?"landscape":"portrait")?' aria-current="page"':"";
    return '<a href="'+href+'"'+current+'>'+ (orientation==="portrait"?"Portrait":"Landscape")+'</a>';
  }).join("") : "";
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+
    escapeReportText(options.title)+'</title><style>'+stylesheet(landscape)+'</style></head><body><main data-layout="'+escapeReportText(layout)+
    '"><header class="identity">'+header+'</header>'+below+'<section class="data">'+options.content+'</section></main>'+
    '<nav class="actions" aria-label="Report actions">'+orientations+'<button type="button" onclick="window.print()">Print / Save PDF</button></nav></body></html>';
}
