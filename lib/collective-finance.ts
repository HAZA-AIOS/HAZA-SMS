import type {D1Database} from '@cloudflare/workers-types';

type Row = Record<string,unknown>;
type Campus = {id:string;name:string};

function sumFields(rows:Row[],fields?:string[]):Row {
  const result:Row={};
  for(const row of rows)for(const [field,value] of Object.entries(row)){
    if((fields&&!fields.includes(field)) || (typeof value!=="number" && value!==null))continue;
    if(value===null){if(!(field in result))result[field]=null;}
    else result[field]=Number(result[field]??0)+value;
  }
  return result;
}

function grouped(rows:Row[],key:string,fields?:string[]) {
  const groups=new Map<string,Row[]>();
  for(const row of rows){
    const value=String(row[key]);
    if(!groups.has(value))groups.set(value,[]);
    groups.get(value)!.push(row);
  }
  return [...groups.values()].map(group=>({...group[0],...sumFields(group,fields)}));
}

const arrayRows=(rows:Row[],field:string)=>rows.flatMap(row=>(row[field] as Row[])||[]);
const children=(rows:Row[],field:string)=>rows.map(row=>row[field] as Row);

export function collectiveFeeWorkspace(rows:Row[],campuses:Campus[]){
  const first=rows[0],result:Row={...first,campusId:"",campuses,canCopyMainStructures:false};
  for(const [field,value] of Object.entries(first)){
    if(!Array.isArray(value)||field==="campuses")continue;
    const merged=arrayRows(rows,field);
    if(field==="report"){
      result[field]=grouped(merged,"period").sort((a,b)=>String(a.period).localeCompare(String(b.period)));
    }else if(field==="accountSummaries"){
      result[field]=grouped(merged,"id",["opening_balance","period_inflow","period_outflow","current_balance"]);
    }else if(field==="balanceRegister"){
      result[field]=merged;
    }else{
      const ids=new Set<unknown>();
      result[field]=merged.filter(row=>{if(row.id==null)return true;if(ids.has(row.id))return false;ids.add(row.id);return true;});
    }
  }
  result.financialTotals=first.financialTotals?sumFields(children(rows,"financialTotals")):null;
  return result;
}

export function collectiveFinanceDashboard(rows:Row[],campuses:Campus[]) {
  const first=rows[0],history=children(rows,"imported"),balances=children(rows,"cashBalances");
  const charts=children(rows,"positionCharts");
  const largest=(field:string)=>charts.flatMap(c=>c[field] as number[]).sort((a,b)=>b-a).slice(0,8);
  const months=(field:string)=>grouped(arrayRows(history,field),"month",["debit","credit"]).sort((a,b)=>String(a.month).localeCompare(String(b.month)));
  const allTime=children(rows,"allTimeTotals");
  const commonDate=(field:string)=>allTime.every(r=>r[field]===allTime[0][field])?allTime[0][field]:"";
  return {...first,campusId:"",campusName:"All campuses",campuses,canSetOpeningIncome:false,
    totals:sumFields(children(rows,"totals")),position:sumFields(children(rows,"position")),
    allTimeTotals:{...sumFields(allTime),historicalIncomeCutoff:commonDate("historicalIncomeCutoff"),equityCutoffDate:commonDate("equityCutoffDate")},
    flows:arrayRows(rows,"flows"),cashCoverage:sumFields(children(rows,"cashCoverage")),
    cashBalances:{...sumFields(balances,["cash","bank"]),cashAccountName:"All campuses",cashAccountCode:"",cashCutoffAccountId:""},
    closings:arrayRows(rows,"closings").sort((a,b)=>String(b.closing_date).localeCompare(String(a.closing_date))),
    positionCharts:{receivables:largest("receivables"),payroll:largest("payroll")},
    imported:{feeMonths:months("feeMonths"),staffMonths:months("staffMonths"),fees:sumFields(children(history,"fees")),staff:sumFields(children(history,"staff"))}};
}

export async function studentStatementCampus(db:D1Database,organizationId:string,studentId:string,campuses:Campus[]){
  const row=await db.prepare(`SELECT coalesce(
    (SELECT e.campus_id FROM enrollments e WHERE e.organization_id=s.organization_id AND e.student_id=s.id AND e.status='active'
      AND e.campus_id IN(SELECT value FROM json_each(?3)) ORDER BY e.updated_at DESC,e.id LIMIT 1),
    s.home_campus_id) campus FROM students s WHERE s.organization_id=?1 AND s.id=?2`)
    .bind(organizationId,studentId,JSON.stringify(campuses.map(c=>c.id))).first<{campus:string}>();
  return campuses.some(c=>c.id===row?.campus)?row?.campus:null;
}
