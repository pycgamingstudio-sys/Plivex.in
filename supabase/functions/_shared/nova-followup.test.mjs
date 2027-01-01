import test from "node:test";
import assert from "node:assert/strict";
import {appRead, briefNext, resolveRead} from "./nova-followup.mjs";
import {questions} from "../workspace-whatsapp-webhook/nova-questions.fixture.mjs";
for (const [kind,list] of Object.entries(questions)) for (const question of list)
  test(question, () => {
    const last=[{role:"user",content:"Sales growth"},{role:"assistant",content:"Invoice count"}];
    const answer=appRead(question,last);
    assert.equal(answer?.kind,kind==="follow"?"growth":kind);
    if(kind==="follow") assert.equal(answer.followup,true);
  });
test("unrelated messages, payment commands, quoted claims and approvals cannot reuse a report",()=>{
  for(const content of ["Confirm","save","Delete tasks","Expense: 500 | Acme","Send invoice","Business update aur bill bhejo","task: sales growth","sales fell 5% yesterday"]) {
    assert.equal(resolveRead(content,{kind:"brief"}),null);
    assert.equal(appRead("why",[{role:"user",content:"Daily brief"},{role:"user",content}]),null);
  }
  assert.equal(appRead("why",[{role:"assistant",content:"Sales growth"}]),null);
});
test("retains app claim without treating it as financial evidence",()=>{
  const previous=[{role:"user",content:"Manager says sales grew 20% last month"}];
  assert.equal(appRead("Kyun?",previous).percent,20);
  assert.match(briefNext("hi",2,10),/confirm nahi/);
  assert.match(briefNext("en",0,10),/stockout/);
});

test("overdue invoice follow-ups retain the read topic without inheriting a send instruction",()=>{
  const ask=content=>appRead("aur batao",[{role:"user",content}]);
  assert.deepEqual(ask("Show me overdue invoices"),{kind:"brief",lang:"hi",followup:true});
  assert.equal(ask("Show me overdue invoices and send reminders"),null);
  assert.equal(ask("Send overdue invoices"),null);
});
