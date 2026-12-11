import test from "node:test";
import assert from "node:assert/strict";
import {hrIntent} from "../../../supabase/functions/_shared/assistant-hr-tools.mjs";
test("HR assistant reads personal records and cannot run or approve payroll",()=>{
 assert.equal(hrIntent("List my payslips"),"list_my_payslips");assert.equal(hrIntent("Summarize my leave"),"summarize_leave");
 for(const cmd of ["Approve payroll","Run payroll","Read everyone's salary"])assert.equal(hrIntent(cmd),null);
});
