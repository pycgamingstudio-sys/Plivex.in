import test from "node:test";
import assert from "node:assert/strict";
import { overviewLanguage, renderBrief, appBrief } from "./nova-brief.mjs";
import { whatsappQuickHelp } from "./nova-whatsapp.mjs";

test("linked greeting replies use English and never consume valid link codes", () => {
  for (const body of ["Hello","Hey!","HI"]) assert.match(whatsappQuickHelp(body),/^Hi!/);
  assert.equal(whatsappQuickHelp("Hello LINK ABCD2345"),"");
});
test("match actual short requests without swallowing write commands", () => {
  assert.equal(overviewLanguage("How my business running"),"en");
  assert.equal(overviewLanguage("Achcha to Mera business kaisa chal raha hai?"),"hi");
  assert.equal(overviewLanguage("Business update do aur invoice bhejo"),null);
});
test("no missing-as-zero and no restricted stock information", () => {
  const row = {role:"admin",currency:"GBP",issued:"525.00",asOf:"2026-12-29",pending:4,overdue:2,lowStock:11};
  assert.match(renderBrief(row,"hi"),/525\.00[\s\S]*Overdue 2[\s\S]*11/);
  assert.doesNotMatch(renderBrief({...row,role:"accountant"},"en"),/reorder/);
  for(const change of [{role:"employee"},{overdue:5},{issued:null},{pending:null}]) assert.equal(renderBrief({...row,...change},"en"),null);
});
test("verified per-currency app summary avoids model and rejects contradictory evidence", () => {
  const row = { currency:"INR",overdue_minor:44840,outstanding_minor:52000,overdue_invoice_count:2 };
  const ctx = {business_analytics:{verified:true,ok:true},receivables_analytics:[row,{...row,currency:"GBP"}]};
  const run = () => appBrief("Mera business kaisa chal raha hai",ctx,{lowRowsSeen:11});
  assert.match(run(),/INR .*448\.40.*\nGBP .*448\.40[\s\S]*11/);
  row.overdue_minor = 53000;
  assert.equal(run(),"");
  row.overdue_minor = 44840;
  ctx.business_analytics.verified=false;
  assert.equal(run(),"");
});
