import test from "node:test";
import assert from "node:assert/strict";
import { ownerIntent, growthReview, workloadReview } from "./nova-owner-review.mjs";
const rows = [
  {user_id:"a",name:"A",open_tasks:4,doing_tasks:2,overdue_tasks:1},
  {user_id:"b",name:"B",open_tasks:3,doing_tasks:1,overdue_tasks:2},
];
const task = ownerIntent("Manager ne bola sab tasks done hain, check karo");
test("workload claims distinguish unfinished from overdue without double counting",()=>{
  const response = workloadReview({ok:true,data:{workload:rows}},task);
  assert.match(response,/Daava 0 open · records mein 7/);
  assert.match(response,/In progress 3 · Overdue 3/);
  assert.match(response,/B · 3 open/);
  assert.match(response,/jhooth bolna sabit nahi/);
  assert.equal(ownerIntent("My manager said 3 overdue tasks").claimed,3);
  assert.equal(ownerIntent("team workload and send report"),null);
});
test("empty and inconsistent task data cannot verify a claim",()=>{
  for (const workload of [[],[rows[0],rows[0]],[{...rows[0],overdue_tasks:5}]])
    assert.match(workloadReview({ok:true,data:{workload}},task),/verify nahi/);
  assert.match(workloadReview({ok:false,data:{workload:rows}},task),/verify nahi/);
});
const sales=[
  {currency:"INR",month:"2026-11-01",sales_minor:100000,invoice_count:10},
  {currency:"INR",month:"2026-12-01",sales_minor:60000,invoice_count:8},
  {currency:"INR",month:"2027-01-01",sales_minor:99999999,invoice_count:1},
];
const review=(monthly,claim)=>growthReview({verified:true,ok:true,as_of_date:"2027-01-02",sales:{monthly}},"en",claim);
test("prior complete months, average ticket and count both fell",()=>{
  const answer=review(sales);
  assert.match(answer,/2026-11 → 2026-12/);
  assert.match(answer,/-40.00%/);
  assert.match(answer,/Avg INR 100.00 → 75.00/);
  assert.match(answer,/Fewer invoices/);
  assert.match(answer,/optional bundle/);
  assert.doesNotMatch(answer,/99999/);
});
test("do not blend currencies or invent missing months and zero baselines",()=>{
  assert.match(review([sales[0],{...sales[1],currency:"GBP"}]),/I need/);
  assert.match(review([...sales,sales[0]]),/I need/);
  assert.match(review([{...sales[0],sales_minor:0},sales[1]],20),/zero baseline/);
  assert.equal(ownerIntent("Manager says sales grew 20%"),null);
});
test("checks prior month growth claims at two decimals",()=>{
  const q = ownerIntent("Manager ne bola pichle mahine sales 20% badhi hai");
  assert.equal(q.percent,20);
  assert.match(review(sales,q.percent),/does not match/);
  assert.match(review([sales[0],{...sales[1],sales_minor:120000}],20),/matches invoiced sales/);
  assert.equal(ownerIntent("My manager says sales grew by 20% last month").percent,20);
});
