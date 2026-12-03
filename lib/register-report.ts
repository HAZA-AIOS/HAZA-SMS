import {renderReport,reportTable,escapeReportText,type ReportIdentity} from "./report-layout";
import {reportOrientations} from "./report-identity";

export function registerReport(request:Request,identity:ReportIdentity,title:string,columns:Array<[string,string]>,
  rows:Record<string,unknown>[],values:Array<[string,string]>,official=false,className="",note="",voucherCopies=false){
  const orientation=new URL(request.url).searchParams.get("orientation");
  const wide=orientation==="landscape" || (orientation!=="portrait" && columns.length>=8);
  if(!className && rows.length){
    const first=rows[0].class_name??rows[0].class;
    if(typeof first==="string" && first!=="—" && rows.every(row=>(row.class_name??row.class)===first))className=first;
  }
  const table=rows.length&&voucherCopies?rows.map(row=>{
    const pairs=columns.filter(([key])=>key!=="reference").map(([key,label])=>[label,row[key]]);
    return '<article class="voucher-copy"><h3>'+escapeReportText(row.reference)+'</h3>'+reportTable(["Voucher detail","Value"],pairs)+'</article>';
  }).join(""):reportTable(columns.map(([,label])=>label),rows.map(r=>columns.map(([key])=>r[key]==="—"?"":r[key])));
  return renderReport({identity,title,values,className,layout:wide?"wide":official?"official":"general",
    orientationLinks:reportOrientations(request),content:(note?"<p>"+escapeReportText(note)+"</p>":"")+table});
}
