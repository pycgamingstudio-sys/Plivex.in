import test from "node:test";
import assert from "node:assert/strict";
import { parseClientConversation, parseExpenseConversation, parseInvoiceConversation, text } from "./assistant-conversation-parsers.mjs";

test("text helper trims and caps untrusted values", () => {
  assert.equal(text("  Plivex  "), "Plivex");
  assert.equal(text("abcdef", 3), "abc");
});

test("client conversation parser produces a reviewable draft", () => {
  const result = parseClientConversation([{ role: "user", content: "add client named Asha Verma" }]);
  assert.equal(result.pending, false);
  assert.deepEqual(result.action, { type: "create_client", payload: { name: "Asha Verma" } });
});

test("invoice conversation parser creates a country-aware draft", () => {
  const result = parseInvoiceConversation([{ role: "user", content: "Create invoice client name is Asha item is Sugar quantity 2 price 50" }], { country_code: "IN", name: "Plivex Demo" });
  assert.equal(result.pending, false);
  assert.equal(result.action.type, "create_invoice");
  assert.equal(result.action.payload.client_name, "Asha");
  assert.equal(result.action.payload.currency, "INR");
  assert.equal(result.action.payload.items[0].quantity, 2);
  assert.equal(result.action.payload.items[0].rate, 50);
  assert.equal(result.action.payload.is_draft, true);
});

test("invoice parser requests missing details rather than making an incomplete draft", () => {
  const result = parseInvoiceConversation([{ role: "user", content: "Create an invoice for Asha" }], { country_code: "IN" });
  assert.equal(result.pending, true);
  assert.ok(result.missingFields.includes("item name"));
  assert.ok(result.missingFields.includes("client name"));
  assert.equal(result.reply, undefined);
});

test("expense parser preserves vendor, amount and purpose in the draft", () => {
  const result = parseExpenseConversation([{ role: "user", content: "add expense vendor is Ramesh, amount 1200, purpose is travel" }]);
  assert.equal(result.pending, false);
  assert.equal(result.action.type, "create_expense");
  assert.equal(result.action.payload.vendor, "Ramesh");
  assert.equal(result.action.payload.amount, 1200);
  assert.equal(result.action.payload.notes, "travel");
});

test("parses the exact Hinglish vendor and amount phrasing without mixing the fields", () => {
  const result = parseExpenseConversation([
    { role: "user", content: "expense add karo naam hai Yash amount hai 50000" },
  ]);
  assert.equal(result.pending, false);
  assert.equal(result.action.type, "create_expense");
  assert.equal(result.action.payload.vendor, "Yash");
  assert.equal(result.action.payload.amount, 50000);
});

test("retains an expense draft for an explicit add confirmation follow-up", () => {
  const result = parseExpenseConversation([
    { role: "user", content: "expense add karo naam hai Yash amount hai 50000" },
    { role: "assistant", content: "Expense draft ready: Yash · ₹50,000 · Other. Review and confirm to save." },
    { role: "user", content: "theek hai add kar do" },
  ]);
  assert.equal(result.pending, false);
  assert.equal(result.action.payload.vendor, "Yash");
  assert.equal(result.action.payload.amount, 50000);
});


test("a new expense command does not inherit details from an earlier completed expense task", () => {
  const result = parseExpenseConversation([
    { role: "user", content: "Add expense vendor is Ramesh amount 1200 purpose is travel" },
    { role: "assistant", content: "Expense draft ready: Ramesh · ₹1,200 · Travel. Review and confirm to save." },
    { role: "user", content: "add expense" },
  ]);
  assert.equal(result.pending, true);
  assert.deepEqual(result.missingFields, ["amount"]);
  assert.equal(result.reply, undefined);
});

test("expense clarification is represented as missing data, not a canned sentence", () => {
  const result = parseExpenseConversation([{ role: "user", content: "add expense" }]);
  assert.equal(result.pending, true);
  assert.deepEqual(result.missingFields, ["amount"]);
  assert.equal(result.reply, undefined);
});

test("expense preview keeps amount and multiplier boundaries on initial and corrected turns",()=>{
  const draft=content=>({role:"user",content});
  for(const [phrase,expected] of [["500 ka bill",500],["500 ke liye",500],["500 credit",500],["५०० का बिल",500],["2 hazaar",2000],["1.5 lakh",150000],["500k",500000]]){
    const initial=draft("add expense vendor Ravi, amount "+phrase+", purpose travel");
    assert.equal(parseExpenseConversation([initial]).action?.payload.amount,expected,phrase);
    assert.equal(parseExpenseConversation([draft("add expense vendor Ravi, amount 100, purpose travel"),draft("amount "+phrase)]).action?.payload.amount,expected,phrase);
  }
});

for(const currency of ["INR","GBP","USD","CAD","AUD","AED","SGD"]) test("expense preview in "+currency,()=>{
  const parse=amount=>parseExpenseConversation([{role:"user",content:"add expense vendor Ravi, amount "+amount+", purpose travel"}],currency);
  assert.ok(parse("500").reply.includes(currency==="INR"?"₹500":currency+" 500"));
  assert.equal(parse(currency==="INR"?"£500":"₹500").currencyConflict,true);
});
