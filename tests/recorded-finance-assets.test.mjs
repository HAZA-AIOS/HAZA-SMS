import test from "node:test";
import assert from "node:assert/strict";
import {summarizeRecordedAssets} from "../lib/recorded-finance-assets.ts";
test("Hadi current assets include the two active payroll loans exactly once", () => {
  assert.deepEqual(summarizeRecordedAssets(32500,0,8250,[{instrument_type:"loan",balance:800},{instrument_type:"loan",balance:400}]), {
    recordedAssets:41950,employeeAdvanceReceivable:0,employeeLoanReceivable:1200,
  });
});
test("loans and advances split, cash remains signed, and missing cash is not a separate asset", () => {
  assert.deepEqual(summarizeRecordedAssets(400,400,-100,[{instrument_type:"loan",balance:150},{instrument_type:"advance",balance:20},{instrument_type:"advance",balance:-1}]), {
    recordedAssets:870,employeeAdvanceReceivable:20,employeeLoanReceivable:150,
  });
  assert.equal(summarizeRecordedAssets(400,0,null,[]).recordedAssets,400);
});
