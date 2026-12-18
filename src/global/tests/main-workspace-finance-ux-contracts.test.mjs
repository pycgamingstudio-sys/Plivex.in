import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const bank = await readFile(new URL("../../components/workspace/WorkspaceBankAccounting.jsx", import.meta.url), "utf8");
const hr = await readFile(new URL("../../components/workspace/WorkspaceHR.jsx", import.meta.url), "utf8");
const tax = await readFile(new URL("../../pages/TaxSummary.jsx", import.meta.url), "utf8");

test("bank reconciliation shows open balances, matched payments, credits and variance flags", () => {
  assert.match(bank, /Matched payments/);
  assert.match(bank, /Open balance/);
  assert.match(bank, /Unallocated credits/);
  assert.match(bank, /Review variance/);
  assert.match(bank, /partyBalanceError/);
  assert.match(bank, /main_workspace_party_balance_reconciliation/);
});

test("bank statement import exposes date formats, mapping preview and useful books empty states", () => {
  assert.match(bank, /YYYY-MM-DD/);
  assert.match(bank, /DD\/MM\/YYYY/);
  assert.match(bank, /Detected statement column mapping/);
  assert.doesNotMatch(bank, /opening:"0",closing:"0"/);
  assert.match(bank, /No journal entries yet/);
  assert.match(bank, /No FX rate snapshots yet/);
});

test("HR and tax summaries use workspace locale and explicit readiness states", () => {
  assert.match(hr, /user\?\.locale_code\|\|"en-IN"/);
  assert.match(hr, /formatWorkspaceMoney/);
  assert.match(tax, /Tax rules & filing readiness/);
  assert.match(tax, /No issued invoices in this period/);
});
