import test from 'node:test';import assert from 'node:assert/strict';import{read,load}from'./support/assessment-fixture.mjs';
const {voucherTotals,allocatePayment}=load(read('lib/fee-collection-view.ts'));
const rows=[{id:'a',total_amount:2000,late_fee:100,paid_amount:1200,balance_amount:800},{id:'b',total_amount:3100,late_fee:100,paid_amount:0,balance_amount:3100}];
test('voucher totals retain authoritative paid amounts, fines and receivables',()=>{assert.deepEqual(voucherTotals(rows),{net:4900,paid:1200,fine:200,receivable:3900});assert.deepEqual(voucherTotals([]),{net:0,paid:0,fine:0,receivable:0});});
test('partial receipt allocates oldest selected balance first without exceeding a voucher',()=>{assert.deepEqual(allocatePayment(rows,1000),{a:800,b:200});assert.deepEqual(allocatePayment(rows.slice(1),1000),{b:1000});assert.deepEqual(allocatePayment(rows,0),{});});
test('overpayment remains unallocated for the form to reject, while paid-in-full matches due',()=>{const full=allocatePayment(rows,3900);assert.equal(Object.values(full).reduce((a,b)=>a+b,0),3900);assert.equal(Object.values(allocatePayment(rows,5000)).reduce((a,b)=>a+b,0),3900);});
