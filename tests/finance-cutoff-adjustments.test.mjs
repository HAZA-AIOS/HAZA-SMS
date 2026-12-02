import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import ts from 'typescript';
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const load = (path, modules) => {
  const exports = {};
  new Function('require', 'exports', ts.transpile(read(path), { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }))(name => modules[name], exports);
  return exports;
};

test('signed Hadi cutoff updates totals without changing Main, accepts old schema, preserves equity, and audits the change', async () => {
  const sql = new DatabaseSync(':memory:');
  sql.exec(`CREATE TABLE finance_opening_income (
    id TEXT PRIMARY KEY, organization_id TEXT, campus_id TEXT, amount INTEGER,
    expense_adjustment INTEGER NOT NULL DEFAULT 0 CHECK (expense_adjustment <= 0),
    retained_earnings REAL NOT NULL DEFAULT 0, cutoff_date TEXT, created_by TEXT, updated_by TEXT, updated_at INTEGER,
    UNIQUE (organization_id,campus_id)
  );
  CREATE TABLE audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json);
  INSERT INTO finance_opening_income VALUES('m','org','main',710000,-17000,175000.25,'2026-11-27','u','u',0);`);
  const db = { prepare(q) { let args = []; const run = method => {
    const values = []; const query = q.replace(/\?(\d+)/g, (_, n) => {values.push(args[Number(n)-1]);return '?';});
    return sql.prepare(query)[method](...values);
  }; return { bind(...v){args=v;return this}, run:async()=>run('run'), first:async()=>run('get') }; }, async batch(st){sql.exec('BEGIN');try{for(const stmt of st)await stmt.run();sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}} };
  const workers = {env:{DB:db}};
  const schema = load('lib/finance-opening-income.ts', {'cloudflare:workers':workers});
  let auth = {organizationId:'org',userId:'u',organizationWide:true,permissions:new Set(['finance.accounts','settings.edit'])};
  const {POST} = load('app/api/finance/opening-income/route.ts', {
    'cloudflare:workers':workers,
    '../../../../lib/authorization':{authorize:async()=>auth, requireCampusAccess:async(_a,id)=>id==='hadi'?null:Response.json({}, {status:403})},
    '../../../../lib/finance-opening-income':schema,
    '../../../../lib/security':{requireSameOrigin:()=>null,safeMetadata:JSON.stringify},
  });
  const send = data => POST(new Request('https://school.test/api/finance/opening-income',{method:'POST',body:JSON.stringify(data)}));
  const input={campusId:'hadi',cutoffDate:'2026-12-02',amount:360000,expenseAdjustment:220000};
  assert.equal((await send({...input,campusId:'other'})).status,403);
  auth.organizationWide=false;
  assert.equal((await send(input)).status,403);
  auth.organizationWide=true;
  assert.equal((await send({...input,expenseAdjustment:1.5})).status,400);
  const response=await send(input);
  assert.equal(response.status,200);
  assert.equal((await response.json()).expenseAdjustment,220000);
  const lookup = campus => sql.prepare('SELECT amount,coalesce(expense_adjustment_signed,expense_adjustment) expense,retained_earnings,cutoff_date FROM finance_opening_income WHERE campus_id=?').get(campus);
  assert.deepEqual({...lookup('hadi')},{amount:360000,expense:220000,retained_earnings:0,cutoff_date:'2026-12-02'});
  assert.deepEqual({...lookup('main')},{amount:710000,expense:-17000,retained_earnings:175000.25,cutoff_date:'2026-11-27'});
  assert.equal(140000+lookup('hadi').amount,500000);
  assert.equal(130000+lookup('hadi').expense,350000);
  assert.equal(sql.prepare('SELECT count(*) n FROM audit_logs WHERE campus_id=? AND action=?').get('hadi','finance.cutoff_balances.set').n,1);
  const {expenseAdjustment,...incomeOnly}=input;
  assert.equal((await send(incomeOnly)).status,200);
  assert.equal(lookup('hadi').expense,220000);
  assert.equal((await send({...input,expenseAdjustment:-25})).status,200);
  assert.equal(lookup('hadi').expense,-25);
  assert.match(read('app/api/dashboard-finance/route.ts'),/coalesce\(expense_adjustment_signed,expense_adjustment\)/);
  sql.close();
});
