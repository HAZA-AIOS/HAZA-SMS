import assert from 'node:assert/strict';
import test from 'node:test';
import {setup,load,read} from './support/assessment-fixture.mjs';
import {printDesign as design,printStorage as storage,sampleIdentity} from './support/report-print-fixture.mjs';
const cols=[{key:'student',label:'Student'},{key:'invoice',label:'Voucher'},{key:'balance',label:'Balance',type:'money'}];
function fixture(){
  const t=setup();let auth={...t.getAuth(),userId:'teacher',personalStudent:false,personalParent:false,activeCampusId:'campus',organizationWide:false,permissions:new Set(['reports.view','reports.export','finance.reports','templates.manage'])};
  const handler=load(read('app/api/reports/layouts/route.ts'),{'cloudflare:workers':{env:t.env},'../../../../lib/authorization':{authorize:async p=>auth.permissions.has(p)?auth:null},'../../../../lib/security':{requireSameOrigin:r=>r.headers.get('origin')==='https://school.test'?null:new Response('Forbidden',{status:403}),safeMetadata:JSON.stringify},'../../../../lib/report-print-storage':storage,'../../../../lib/report-print-design':design});
  const post=body=>handler.POST(new Request('https://school.test/api/reports/layouts',{method:'POST',headers:{origin:'https://school.test','content-type':'application/json'},body:JSON.stringify({campusId:'campus',name:'My layout',isDefault:true,config:design.defaultReportPrintDesign(),...body})}));
  return {...t,handler,post,setAuth:value=>{auth={...auth,...value}}};
}
test('report design validates unsafe styles, missing columns and invalid page settings',()=>{
  const d=design.defaultReportPrintDesign();
  for(const patch of [{accent:'red;display:none'},{margin:-1},{fontSize:NaN},{rowsPerPage:0},{blocks:['table']},{columns:[{key:'balance',label:'Balance',width:10,visible:false}]},{columns:[{key:'x);drop',label:'X',width:1,visible:true}]}])assert.throws(()=>design.validateReportPrintDesign({...d,...patch}));
});
test('full report prints all rows once with repeated headings, final totals and escaped notes',()=>{
  const d={...design.defaultReportPrintDesign(),rowsPerPage:5,notes:'<script>alert(1)</script>',columns:[{key:'student',label:'Learner',width:40,visible:true},{key:'balance',label:'Dues',width:20,visible:true},{key:'invoice',label:'Hidden voucher',width:10,visible:false}]};
  const rows=Array.from({length:12},(_,i)=>({student:'Student '+i,invoice:'V-'+i,balance:100}));
  const html=design.renderDesignedReport(sampleIdentity,cols,rows,[['Scope','Current balances']],d);
  assert.equal((html.match(/<article class="sheet">/g)||[]).length,3);
  assert.equal((html.match(/<thead>/g)||[]).length,3);
  assert.equal((html.match(/<td>Student /g)||[]).length,12);
  assert.equal((html.match(/aria-label="Report totals"/g)||[]).length,1);
  assert.match(html,/PKR 1,200/);assert.match(html,/Sheet 3 of 3/);assert.match(html,/@bottom-center/);
  assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/<script>|Hidden voucher|V-0/);
  assert.match(html,/branding\?fileId=test-logo/);
  const empty=design.renderDesignedReport(sampleIdentity,cols,[],[],d);assert.match(empty,/No records match/);assert.match(empty,/Rows<\/span><strong>0/);
});
test('grouped reports preserve grouping keys and counts absent from a detail design',()=>{
  const d={...design.defaultReportPrintDesign(),columns:[{key:'student',label:'Student',width:10,visible:true},{key:'balance',label:'Dues',width:10,visible:true}]};
  assert.deepEqual(design.designedColumns([{key:'class',label:'Class'},{key:'record_count',label:'Records'},cols[2]],d,true).map(c=>c.key),['class','record_count','balance']);
});
test('layouts save with campus defaults, revision conflicts and scope isolation',async()=>{
  const t=fixture();const r=await t.post({});assert.equal(r.status,200,await r.clone().text());const saved=await r.json();
  assert.equal((await storage.readReportPrintDesign(t.env.DB,'org','campus')).orientation,'landscape');
  assert.equal((await t.handler.GET(new Request('https://school.test/api/reports/layouts?campusId=foreign'))).status,403);
  assert.equal((await t.post({campusId:''})).status,403);
  assert.equal((await t.post({id:saved.id,revision:0})).status,409);
  const next=await t.post({id:saved.id,revision:1,config:{...design.defaultReportPrintDesign(),title:'Updated dues'}});assert.equal(next.status,200);
  assert.equal((await storage.readReportPrintDesign(t.env.DB,'org','campus')).title,'Updated dues');
  await assert.rejects(storage.readReportPrintDesign(t.env.DB,'other','campus',saved.id));
  t.setAuth({permissions:new Set(['reports.view','finance.reports'])});assert.equal((await t.post({})).status,403);
});
test('school default inherits, campus override wins and simultaneous edits cannot overwrite each other',async()=>{
  const t=fixture();t.setAuth({organizationWide:true,activeCampusId:''});
  const school=await t.post({campusId:'',config:{...design.defaultReportPrintDesign(),title:'School default'}});assert.equal(school.status,200);
  assert.equal((await storage.readReportPrintDesign(t.env.DB,'org','campus2')).title,'School default');
  const local=await t.post({config:{...design.defaultReportPrintDesign(),title:'Campus default'}});const saved=await local.json();
  assert.equal((await storage.readReportPrintDesign(t.env.DB,'org','campus')).title,'Campus default');
  const results=await Promise.all([t.post({id:saved.id,revision:1,name:'Edit A'}),t.post({id:saved.id,revision:1,name:'Edit B'})]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  assert.equal(t.sql.prepare("SELECT count(*) n FROM report_print_layouts WHERE campus_id='campus' AND is_default=1").get().n,1);
});
