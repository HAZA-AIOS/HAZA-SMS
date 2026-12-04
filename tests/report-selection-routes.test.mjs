import test from 'node:test';
import assert from 'node:assert/strict';
import {load,read,setup} from './support/assessment-fixture.mjs';
import {reportDeps} from './support/report-print-fixture.mjs';

function reports(f){
  const prefix='../../../lib/';
  const runtime={'cloudflare:workers':{env:f.env}};
  const defs=Object.fromEntries(['financial-statement-reports','additional-report-registers','report-selection','report-operational-criteria','operational-reports','student-statement-search'].map(name=>[prefix+name,load(read('lib/'+name+'.ts'))]));
  const upgrades=Object.fromEntries(['report-budget-schema','finance-opening-income','finance-cash-cutoff','imported-ledger'].map(name=>['./'+name,load(read('lib/'+name+'.ts'),runtime)]));
  const rows=load(read('lib/report-finance-read.ts'),{...runtime,...upgrades});
  const handler=load(read('app/api/reports/route.ts'),{...runtime,...reportDeps(prefix),...defs,[prefix+'report-finance-read']:rows,
    [prefix+'authorization']:{authorize:async()=>f.getAuth()},[prefix+'security']:{safeMetadata:JSON.stringify}});
  f.setAuth({organizationWide:true,userId:'teacher',campuses:[{id:'campus',name:'Main'},{id:'campus2',name:'Second'}],
    allowedCampusIds:new Set(['campus','campus2']),permissions:{has:()=>true}});
  return params=>handler.GET(new Request('https://school.test/api/reports?'+new URLSearchParams(params)));
}

test('each catalog entry provides a scoped selection screen and can query a freshly migrated school',async t=>{
  const f=setup();t.after(()=>f.sql.close());const get=reports(f);
  const catalog=await (await get({})).json();assert.equal(catalog.reports.length,67);
  for(const {key} of catalog.reports){
    if(['fees.statement','staff.profile'].includes(key)){assert.equal((await get({key})).status,200);continue;}
    const {spec}=await (await get({key,setup:'1'})).json();assert.ok(spec.sorts.length,key);
    const params={key,from:'2026-01-01',to:'2026-12-31'};
    if(spec.individualKey)params['f.'+spec.individualKey]='fixture';
    const res=await get(params);
    assert.equal(res.status,200,key+' '+await res.clone().text());
    const data=await res.json();assert.ok(data.columns.length,key);
    if(spec.fields.length){const option=await get({...params,option:spec.fields[0].key});assert.equal(option.status,200,key+' selector');}
  }
});

test('scoped selectors, preview, CSV and printed reports agree after campus and class selection',async t=>{
  const f=setup();t.after(()=>f.sql.close());const get=reports(f),key='academics.enrollments';
  assert.equal((await get({key,campusId:'campus2',option:'class'})).status,403);
  const choices=await(await get({key,option:'class',q:'Grade'})).json();assert.deepEqual(choices.options,['Grade 6','Grade 7']);
  assert.equal((await get({key,basis:'batch'})).status,400);
  const filter={key,basis:'batch','f.class':'Grade 6',sort:'student',direction:'desc',header:'plain'};
  const data=await(await get(filter)).json();assert.equal(data.rows.length,1);assert.equal(data.rows[0].admission,'S1');
  const csv=await(await get({...filter,format:'csv'})).text(),html=await(await get({...filter,format:'print'})).text();
  for(const body of [csv,html]){assert.match(body,/Fictional/);assert.doesNotMatch(body,/Peer/);}
  assert.doesNotMatch(html,/fileId=/);assert.match(html,/Selection basis/);
  const grouped=await(await get({...filter,sort:'record_count',group:'batch'})).json();assert.equal(grouped.rows[0].record_count,1);
  assert.equal((await get({key,sort:'unknown'})).status,400);
  f.setAuth({activeCampusId:'campus2'});assert.deepEqual((await(await get({key,option:'class'})).json()).options,[]);
});

test('a monthly budget distinguishes zero from missing and can only be changed in an authorized campus',async t=>{
  const f=setup();t.after(()=>f.sql.close());f.admin();f.setAuth({permissions:new Set(['finance.reports','finance.accounts','reports.view'])});
  const prefix='../../../../lib/';
  const route=load(read('app/api/reports/budgets/route.ts'),{'cloudflare:workers':{env:f.env},
    [prefix+'authorization']:{authorize:async p=>f.getAuth().permissions.has(p)?f.getAuth():null,requireCampusAccess:async()=>null},
    [prefix+'security']:{requireSameOrigin:()=>null,safeMetadata:JSON.stringify},
    [prefix+'financial-statement-reports']:load(read('lib/financial-statement-reports.ts')),
    [prefix+'report-budget-schema']:load(read('lib/report-budget-schema.ts'))});
  const url='https://school.test/api/reports/budgets',base={month:'2026-12',campusId:'campus',head:'fees.collected'};
  const post=body=>route.POST(new Request(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...base,...body})}));
  const value=async()=>(await(await route.GET(new Request(url+'?'+new URLSearchParams(base)))).json()).heads.find(h=>h.key===base.head).amount;
  assert.equal(await value(),null);
  assert.equal((await post({action:'save',amount:0})).status,200);assert.equal(await value(),0);
  assert.equal((await post({action:'save',amount:20,campusId:'campus2'})).status,403);
  assert.equal((await post({action:'save',amount:150})).status,200);assert.equal(await value(),150);
  assert.equal((await post({action:'clear'})).status,200);assert.equal(await value(),null);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM audit_logs WHERE entity_type='finance_report_budget'").get().n,3);
});

test('outstanding draft and saved prints retain all filtered vouchers and reject unauthorized layouts',async t=>{
  const f=setup();t.after(()=>f.sql.close());const get=reports(f);
  const {printDesign,printStorage}=await import('./support/report-print-fixture.mjs');
  const insert=f.sql.prepare(`INSERT INTO fee_invoices(id,organization_id,campus_id,academic_year_id,student_id,fee_assignment_id,invoice_number,billing_month,issued_on,due_on,total_amount,balance_amount,created_by) VALUES(?, 'org', ?, 'year', ?, 'fixture', ?, ?, '2026-01-01', '2026-01-10',100,100,'teacher')`);
  for(let i=0;i<8;i++)insert.run('iv'+i,i===7?'campus2':'campus','student','Voucher-'+i,'2026-'+String(i+1).padStart(2,'0'));
  const draft={...printDesign.defaultReportPrintDesign(),rowsPerPage:5,title:'Verified outstanding',columns:[{key:'invoice',label:'Voucher',width:10,visible:true},{key:'balance',label:'Due now',width:10,visible:true}]};
  const args={key:'fees.receivables',mode:'all',format:'print',draftDesign:JSON.stringify(draft)};
  const response=await get(args);assert.equal(response.status,200,await response.clone().text());const html=await response.text();
  assert.match(html,/Verified outstanding/);assert.match(html,/>700</);assert.match(html,/Sheet 2 of 2/);assert.doesNotMatch(html,/Voucher-7/);
  assert.equal((html.match(/<td>Voucher-/g)||[]).length,7);
  await printStorage.ensureReportPrintLayouts(f.env.DB);
  f.sql.prepare("INSERT INTO report_print_layouts(id,organization_id,campus_id,report_key,name,config_json,is_default,updated_by) VALUES('saved','org','campus','fees.receivables','Saved',?,1,'teacher')").run(JSON.stringify(draft));
  const saved=await(await get({key:'fees.receivables',format:'print'})).text();assert.match(saved,/Verified outstanding/);
  assert.equal((await get({...args,draftDesign:'bad'})).status,400);
  assert.equal((await get({key:'fees.receivables',format:'print',printLayoutId:'foreign'})).status,400);
});
