export type ReportColumn = {key:string;label:string;type?:"money"|"date"|"status"};
export type ReportSource = {sql:string;columns:ReportColumn[];extraFilters?:ReportColumn[]};
type Choice = {value:string;label:string};
type Field = {key:string;label:string;choices:Choice[]};
const choices = (pairs:string[][]):Choice[]=>pairs.map(([value,label])=>({value,label}));
const modes:Record<string,string[][]>={
  "admissions.list":[["admission","By admission date"],["submitted","By application date"],["all","All applications"]],
  "academics.enrollments":[["all","All enrollments"],["enrolled","By enrollment date"]],
  "academics.withdrawn":[["all","All withdrawn students"],["withdrawn","By withdrawal date"]],
  "fees.receipts":[["payment","By payment date"],["all","All posted receipts"]],
  "fees.receivables":[["all","Current balances"],["due","By voucher due date"]]
};
export function reportControls(key:string):Field[]{
  const controls:Field[]=[];
  if(modes[key])controls.push({key:"mode",label:"Report type",choices:choices(modes[key])});
  if(key==="academics.withdrawn")controls.push({key:"historyScope",label:"Record selection",choices:choices([
    ["confirmed","Recorded withdrawals"],["review","Archived records without a recorded withdrawal"],["both","Withdrawn and archived records"]
  ])});
  if(key==="fees.receipts")controls.push({key:"detail",label:"Service detail",choices:choices([["summary","Receipt summary"],["services","Include voucher services"]])});
  if(key==="fees.receivables"){
    controls.push({key:"payment",label:"Payment status",choices:choices([["dues","Outstanding dues"],["paid","Paid vouchers"],["all","All vouchers"]])});
    controls.push({key:"fine",label:"Late fines",choices:choices([["include","Include fines"],["exclude","Exclude fines"]])});
  }
  return controls;
}
const skipFilter=new Set(["phone","email","address","cnic","comments","remarks","notes","details","description","file","contact","running_balance","password"]);
function selectable(c:ReportColumn){
  return !c.type?.match(/date|money/) && !skipFilter.has(c.key) && !/^(total|balance|count|capacity|available|enrolled_count|minutes|days|debit|credit|percent|amount|rate|number_of|opening_balance|closing_balance)$/.test(c.key);
}
const priority=["academic_year","stage","grade","class","section","reason","fee_title","month","notice","voucher_status","student_status","student_category","student_record","account","account_head","head","partner","status"];
const additive:Record<string,string[]>={
  "fees.receipts":["amount"],"fees.receivables":["balance","total","fine_amount","paid"],"fees.collection":["amount","total","collected"],
  "finance.expenses":["amount"],"payroll.summary":["gross","net","deductions"],"fees.concessions":["amount"],
  "financial.ledger":["debit","credit"],"financial.cashbank":["debit","credit"],"financial.vouchers":["amount"],
  "financial.monthlyheads":["debit","credit","net"],"capital.ledger":["debit","credit"],"capital.list":["opening","increases","decreases","closing"],
  "financial.monthlybook":["fee_receipts","other_income","expenses","salary","recoveries","transfers","nonoperating_in","nonoperating_out","result"],
  "fees.familydues":["balance"],"fees.billing":["amount"],"fees.monthlybilling":["gross","discount","fine","net","paid","balance"],
  "fees.installmentcollection":["amount"],"finance.cashflow":["inflow","outflow"]
};
export function selectionSpec(key:string,source:ReportSource){
  const fields=[...new Map([...source.columns.filter(selectable),...(source.extraFilters||[])].map(f=>[f.key,f])).values()]
    .filter(f=>f.key!=="campus" && (!source.extraFilters?.some(x=>x.key==="student_record") || f.key!=="student"));
  const order=(name:string)=>{const i=priority.indexOf(name);return i<0?priority.length:i;};
  fields.sort((a,b)=>order(a.key)-order(b.key));
  const groupable=fields.filter(f=>!["fee_title","student_record","admission","application","reference","invoice","receipt","employee_number"].includes(f.key));
  const groups=groupable.map(f=>({value:f.key,label:f.label}));
  if(fields.some(f=>f.key==="class")&&fields.some(f=>f.key==="section"))groups.unshift({value:"batch",label:"Class and section"});
  if(source.columns.some(c=>c.key==="campus"))groups.push({value:"campus",label:"Campus"});
  const individualKey=key==="admissions.form"?"application":key==="staff.registration"?"employee":"";
  const personKey=fields.find(f=>f.key==="student_record")?.key||fields.find(f=>f.key==="admission")?.key;
  const basis=["academics.enrollments","academics.withdrawn","fees.receipts","fees.receivables","academics.accounts"].includes(key)
    ? [{value:"all",label:"Collective (all)"},...(groups.some(g=>g.value==="batch")?[{value:"batch",label:"Class or section"}]:[]),...(personKey?[{value:"person",label:"Individual student"}]:[])]:[];
  return {basis,personKey,individualKey,dated:/\?[34]\b/.test(source.sql),fields,sorts:source.columns,groups,controls:reportControls(key),amounts:source.columns.filter(c=>c.type==="money")};
}
export type SelectionSpec=ReturnType<typeof selectionSpec>;
export class SelectionError extends Error{}
function bad(message:string):never{throw new SelectionError(message);}
export function reportPeriod(key:string,snapshot:boolean,params:URLSearchParams,today:string){
  const controls=reportControls(key);
  for(const field of controls){const value=params.get(field.key);if(value&&!field.choices.some(c=>c.value===value))bad("Choose a supported "+field.label.toLowerCase()+".");}
  const mode=params.get("mode")||controls.find(c=>c.key==="mode")?.choices[0].value;

  const fixedMonth=key==="financial.budget";
  let period=params.get("period")||(fixedMonth?"month":snapshot?"all":"range");
  if(mode)period=mode==="all"?"all":"range";
  if(snapshot&&!mode)period="all";
  if(fixedMonth)period="month";
  if(!["all","month","range"].includes(period))bad("Choose a supported reporting period.");
  const real=(value:string)=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&!isNaN(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
  let from=params.get("from")??today.slice(0,4)+"-01-01",to=params.get("to")??today;
  if(period==="month"){
    const month=params.get("month")||today.slice(0,7);
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))bad("Choose a valid month.");
    from=month+"-01";const end=new Date(from+"T12:00:00Z");end.setUTCMonth(end.getUTCMonth()+1,0);to=end.toISOString().slice(0,10);
  }
  if(period==="all"){from="0001-01-01";to="9999-12-31";}

  if(!real(from)||!real(to)||to<from)bad("Choose a valid reporting date range.");
  return {from,to,period};
}
type DbValue=string|number;
export function selectReport(key:string,source:ReportSource,params:URLSearchParams,base:DbValue[],offset:number|null,option?:string){
  const spec=selectionSpec(key,source);
  const quote=(name:string)=>'"'+name.replaceAll('"','""')+'"';
  const used=[...source.sql.matchAll(/\?(\d+)/g)].map(m=>Number(m[1]));
  const bindings:DbValue[]=base.slice(0,Math.max(0,...used));
  const bind=(value:DbValue)=>{bindings.push(value);return "?"+bindings.length;};
  const conditions:string[]=[],labels:Array<[string,string]>=[];
  const filters=new Map(spec.fields.map(f=>[f.key,f]));
  const levels=["academic_year","stage","grade","class","section"];
  for(const [p,value] of params){
    if(!p.startsWith("f.")||!value)continue;
    const name=p.slice(2),field=filters.get(name);
    if(!field||value.length>500)bad("Choose a valid report filter.");
    if(name===option||(option&&levels.includes(option)&&levels.indexOf(name)>levels.indexOf(option)))continue;
    const col="r."+quote(name),arg=bind(value);
    conditions.push(name==="fee_title"&&source.extraFilters?.some(f=>f.key===name)?`EXISTS(SELECT 1 FROM json_each(${col}) WHERE value=${arg})`:`CAST(${col} AS TEXT)=${arg}`);
    labels.push([field.label,value]);
  }
  const amountKey=params.get("amountKey"),minimum=params.get("min"),maximum=params.get("max");
  if(minimum||maximum){
    const col=spec.amounts.find(c=>c.key===(amountKey||spec.amounts[0]?.key));
    if(!col)bad("Choose an amount column.");
    if(minimum&&maximum&&Number(minimum)>Number(maximum))bad("Minimum amount exceeds maximum.");
    for(const [value,operator] of [[minimum,">="],[maximum,"<="]] as const){
      if(!value)continue;
      if(!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)||!Number.isFinite(Number(value)))bad("Enter a valid amount.");
      conditions.push("r."+quote(col.key)+operator+bind(Number(value)));labels.push([col.label,operator+" "+value]);
    }
  }
  let from=" FROM ("+source.sql+") AS r";
  if(option){
    if(!filters.has(option))bad("Unknown report selector.");
    let expression="r."+quote(option);
    if(option==="fee_title"&&source.extraFilters?.some(f=>f.key===option)){from+=" JOIN json_each(r."+quote(option)+") AS fee_choice";expression="fee_choice.value";}
    conditions.push(expression+" IS NOT NULL",`trim(CAST(${expression} AS TEXT)) NOT IN ('','—')`);
    const search=params.get("q")?.trim();
    if(search){if(search.length>150)bad("Search text is too long.");conditions.push(`instr(lower(CAST(${expression} AS TEXT)),lower(${bind(search)}))>0`);}
    const sql=`SELECT DISTINCT cast(${expression} AS TEXT) AS value${from} WHERE ${conditions.join(" AND ")} ORDER BY value COLLATE NOCASE,value LIMIT 51 OFFSET ${bind(offset||0)}`;
    return {sql,bindings,columns:source.columns,labels};
  }
  const basis=params.get("basis")||"all";
  if(basis!=="all"&&!spec.basis.some(b=>b.value===basis))bad("Choose a supported selection basis.");
  if(basis==="batch"&&!params.get("f.class")&&!params.get("f.section"))bad("Choose a class or section.");
  if(basis==="person"&&!params.get("f."+spec.personKey))bad("Choose an individual student.");
  if(spec.individualKey&&!params.get("f."+spec.individualKey))bad(spec.individualKey==="application"?"Select an application number.":"Select an employee number.");
  if(basis!=="all")labels.push(["Selection basis",spec.basis.find(b=>b.value===basis)!.label]);
  const group=params.get("group"), sort=params.get("sort"),direction=params.get("direction")||"asc";
  if(direction!=="asc"&&direction!=="desc")bad("Choose a valid sort direction.");
  if(conditions.length)from+=" WHERE "+conditions.join(" AND ");
  let columns=source.columns,projection=columns.map(c=>"r."+quote(c.key)).join(",");
  if(group){
    if(!spec.groups.some(c=>c.value===group))bad("Choose a supported grouping.");
    const keys=group==="batch"?["class","section"]:[group];
    if(group==="batch"&&source.columns.some(c=>c.key==="campus"))keys.unshift("campus");
    const groups=keys.map(k=>[...source.columns,...(source.extraFilters||[])].find(c=>c.key===k)!);
    const sums=source.columns.filter(c=>additive[key]?.includes(c.key)&&c.type==="money");
    columns=[...groups,{key:"record_count",label:"Records"},...sums];
    projection=[...keys.map(quote),"COUNT(*) AS record_count",...sums.map(c=>`SUM(r.${quote(c.key)}) AS ${quote(c.key)}`)].join(",");
    from+=" GROUP BY "+keys.map(k=>"r."+quote(k)).join(",");
    labels.push(["Grouped by",groups.map(g=>g.label).join(" / ")]);
  }else if(params.get("layout")==="compact"){columns=columns.slice(0,Math.min(5,columns.length));projection=columns.map(c=>"r."+quote(c.key)).join(",");}
  let sql="SELECT "+projection+from;
  if(sort){
    if(!(group?columns:source.columns).some(c=>c.key===sort))bad("Choose a valid sort column for this format.");
    const col=(group?columns:source.columns).find(c=>c.key===sort)!;
    sql+=" ORDER BY "+quote(sort)+" COLLATE NOCASE "+direction.toUpperCase()+","+columns.filter(c=>c.key!==sort).map(c=>quote(c.key)).join(",");
    sql=sql.replace(/,$/,"");labels.push(["Sort by",col.label+" ("+direction+")"]);
  }else if(group)sql+=" ORDER BY "+columns[0].key+" COLLATE NOCASE";
  if(offset!==null)sql+=" LIMIT 101 OFFSET "+bind(offset);
  return {sql,bindings,columns,labels};
}
