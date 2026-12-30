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
