import test from "node:test";
import assert from "node:assert/strict";
import {pauseReply,isQuestion} from "./nova-understanding.mjs";
import {readTopic} from "./nova-followup.mjs";

for (const [pattern,inputs] of [
  [/niyam/,["niyam", "niym btao","Nahi, Yash nahi, niyam bola tha", "Nova, niyam kya hai?"]],
  [/नियम/,["नियम बताओ","नियम क्या है?"]],
  [/rakam/,["na main yah amount hai","ye amount...", "iska amount kitna hai"]],
  [/action/,["invoice na bhejna","haan par abhi mat bhejna","do not send", "don't delete it","मत भेजना","payment mat karo"]],
  [/currency/,["pay 100 sorry 200","pandrah hazaar sorry pachaas hazaar bhejo"]],
]) for (const input of inputs) test(input,()=>assert.match(pauseReply(input),pattern));
for(const input of ["bhejna na","Hi Yash, payment ka niyam batao","payment nahi aaya kya?","manager ne kaha koi pending task nahi hai","Ravi ka amount batao","expense: 300 | Acme"])
  test(input,()=>assert.equal(pauseReply(input),null));
for(const input of ["payment ka niyam kya hai","payment status","payment received?","payment कब आया"]) test(input,()=>assert.ok(isQuestion(input)));
for(const input of ["how many invoices are overdue?", "pending invoices kitne hain", "kitne overdue invoices hai", "कितने इनवॉइस पेंडिंग हैं"]) test(input,()=>assert.equal(readTopic(input)?.kind,"brief"));
for(const input of ["pending invoices send karo","how many invoices are overdue for Ravi","pending invoices kitne hain last month"]) test(input,()=>assert.equal(readTopic(input),null));

import {parseExpenseConversation} from "./assistant-conversation-parsers.mjs";
import {parseBusinessAmount} from "./assistant-intent-planner.mjs";
for(const fragment of ["500 k liye","₹500 nahi 1,500","₹1.234","₹500 se ₹1000","₹5000 aur ₹3000","₹500, sorry ₹5000","₹500 ki jagah ₹900","₹५०० नहीं ₹५०००","500 or 900","₹500 की जगह 900"])test("ambiguous expense "+fragment,()=>{
  const content="add expense vendor Ravi, amount "+fragment+", purpose travel";
  assert.match(pauseReply(content),/final amount/);
  assert.equal(parseBusinessAmount(content),null);
  assert.equal(parseExpenseConversation([{role:"user",content}]).amountConflict,true);
});
test("a read remains a read and a fresh command can correct an ambiguous expense",()=>{
 assert.equal(pauseReply("Payment ₹500 aur ₹300 ka total kitna hai?"),null);
 const result=parseExpenseConversation([{role:"user",content:"add expense vendor Ravi amount ₹500 ki jagah ₹900"},{role:"user",content:"add expense vendor Ravi amount ₹900"}]);
 assert.equal(result.action.payload.amount,900);
});

for (const msg of ["Ravi ki jagah Riya ko bhejo","send to Riya instead of Ravi","राम की जगह श्याम को भेजो","email it to Sam, I meant Sami"])
  test(msg,()=>assert.match(pauseReply(msg),/recipient/));
for (const msg of ["नया बिल मत बनाओ","इसे दर्ज न करना, नहीं","share mt karna","invoice forward nahi karna","payment approve nahi karna","payment रोक दो मत करो","hold on, email Sam","refund mat karna"])
  test(msg,()=>assert.match(pauseReply(msg),/action/));
for (const msg of ["manager ne bola koi pending task nahi hai, check karo","bhejna na","payment receive nahi hua kya?","team status check karo"])
  test("keep read or polite request "+msg,()=>assert.equal(pauseReply(msg),null));
