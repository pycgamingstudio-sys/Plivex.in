import test from "node:test";
import assert from "node:assert/strict";
import {payrollQuestion,payrollTotals,payrollReview} from "./nova-payroll-review.mjs";
for(const gross of [0,1,50,100,125,650,9999,12345,123456,1000000])
 for(const percent of [0,1,5,10,15,20,25,50,75,100])
  for(const state of ["draft","published","incorrect","partial","missing"])test([gross,percent,state].join("/"),()=>{
    const deduction=Math.round(gross*percent/100);
    const item={gross:gross/100,deductions:deduction/100,net:(gross-deduction+(state==="incorrect"?1:0))/100,published_at:state==="published"?"2026-01-01":null};
    if(state==="missing")item.net=null;
    const t=payrollTotals([item],state==="partial"?2:1);
    if(["partial","missing"].includes(state))return assert.equal(t,null);
    assert.equal(t.exceptions,+(state==="incorrect"));
    assert.equal(t.published,+(state==="published"));
    assert.equal(t.gross,gross);
  });
test("restricted runs produce no payslip read or fabricated totals",async()=>{
 let tables=[];
 const db={from(name){tables.push(name);return this},select(){return this},eq(){return this},is(){return this},order(){return this},limit(){return {data:[],error:null}}};
 assert.match(await payrollReview(db,"main","GB","GBP","en"),/could not verify/);
 assert.deepEqual(tables,["workspace_hr_payroll_runs"]);
 assert.equal(payrollQuestion("payroll check karo"),"hi");
 assert.equal(payrollQuestion("payroll review and pay everyone"),null);
});
