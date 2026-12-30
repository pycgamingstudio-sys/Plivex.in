import test from "node:test";
import assert from "node:assert/strict";
import {dueQuestion, dueAnswer} from "./nova-due.mjs";
const audit = {role:"admin",currency:"INR",asOf:"2026-12-30",open:9,late:1,d7:2,d30:4,d90:6,undated:1};
for(const [message,pattern] of [
 ["Agle 7 din mein kitne invoice due hain?",/7 din mein due 2/],
 ["अगले ३० दिनों में कितने बिल ड्यू हैं?",/30 din mein due 4/],
 ["How many invoices are due in the next 90 days?",/90 days · due 6/],
 ["Manager ne bola koi overdue invoice nahi hai",/daava 0 · record 1 · farq \+1/],
 ["manager says 10 pending invoices",/claimed 10 · recorded 9 · difference -1/],
 ["my manager said 1 overdue invoice",/Counts agree/],
 ["invoice due calendar",/Cumulative/],
]) test(message,()=>{
  const answer=dueAnswer(dueQuestion(message),audit);
  assert.match(answer,pattern);
  assert.match(answer,/INR/);
  assert.match(answer,/date.*1/i);
});
test("reject scoped filters, actions and contradictory claims",()=>{
  for(const s of ["invoice due calendar send it","manager says 2 overdue invoices nahi hai","invoices due in 7 days for Ravi","manager ne bola koi pending invoice hai","invoices due in 90 days USD"]) assert.equal(dueQuestion(s),null);
});
test("no verification without complete coherent evidence",()=>{
  for(const patch of [{role:"employee"},{late:null},{d90:3},{open:6},{currency:""},{undated:-1}])
    assert.match(dueAnswer(dueQuestion("manager says no overdue invoices"),{...audit,...patch}),/unknown/);
});
