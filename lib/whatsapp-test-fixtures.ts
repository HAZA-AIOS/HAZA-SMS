/** Fixed demonstration values only; never reads or writes invoices or payments. */
export function financialTestFixture(key:string){
 if(key==='fee_voucher')return ['TEST-VOUCHER-001 — DEMO ONLY','TEST STUDENT — NOT A REAL ACCOUNT','5 November 2026','10 (TEST ONLY — DO NOT PAY)'];
 if(key==='payment_receipt')return ['TEST STUDENT — NO REAL PAYMENT','TEST-RECEIPT-001 — DEMO ONLY','10 (FICTIONAL — NO PAYMENT RECEIVED)'];
 return null;
}
export function testBodyParameters(key:string,body:string,confirmed:boolean){
 const variables=[...body.matchAll(/\{\{([^}]+)\}\}/g)].map(match=>match[1]);
 if(!variables.length)return [];
 const fixture=financialTestFixture(key);
 if(!fixture||variables.length!==fixture.length||variables.some((value,index)=>value!==String(index+1)))throw Error('This template is not supported by controlled testing.');
 if(!confirmed)throw Error('Confirm fictional financial test data before sending.');
 return fixture;
}
