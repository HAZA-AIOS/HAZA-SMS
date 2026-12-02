import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../app/api/students/[id]/route.ts',import.meta.url),'utf8');
const query=source.match(/prepare\("(UPDATE migration_staging_rows SET data_json=[^"\n]+)"\)/)[1];
function execute(db,sql,args){const values=[];const q=sql.replace(/\?(\d+)/g,(_,n)=>{values.push(args[Number(n)-1]);return '?'});return db.prepare(q).run(...values);}
test('renumbering remaps staged references within one organization and retains original values',()=>{
 const db=new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE migration_batches(id TEXT,organization_id TEXT);CREATE TABLE migration_staging_rows(id TEXT,batch_id TEXT,data_json TEXT,source_key TEXT);INSERT INTO migration_batches VALUES('b','org'),('foreign','other');`);
 const insert=db.prepare('INSERT INTO migration_staging_rows VALUES(?,?,?,?)');
 insert.run('marks','b',JSON.stringify({admission_number:'TMS-000001',obtained_marks:'91'}),'TMS-000001');
 insert.run('fee','b',JSON.stringify({admission_number:'TMS-000001',credit:'2000'}),'ROW1');
 insert.run('other','foreign',JSON.stringify({admission_number:'TMS-000001'}),'TMS-000001');
 execute(db,query,['TMS-MAIN-000001','TMS-000001','org']);
 let rows=db.prepare('SELECT * FROM migration_staging_rows ORDER BY id').all();
 assert.deepEqual(JSON.parse(rows[0].data_json),{admission_number:'TMS-MAIN-000001',credit:'2000',source_admission_number:'TMS-000001'});
 assert.equal(rows[0].source_key,'ROW1');assert.equal(rows[1].source_key,'TMS-MAIN-000001');assert.equal(JSON.parse(rows[2].data_json).admission_number,'TMS-000001');
 execute(db,query,['TMS-MAIN-000002','TMS-MAIN-000001','org']);
 assert.equal(JSON.parse(db.prepare("SELECT data_json FROM migration_staging_rows WHERE id='fee'").get().data_json).source_admission_number,'TMS-000001');
 db.close();
});
