import test from "node:test";
import assert from "node:assert/strict";
import { getLiveContextQueryPlan } from "./assistant-context-query-plan.mjs";

test("ordinary conversation does not request workspace tables", () => {
  const plan = getLiveContextQueryPlan("Hello, how are you?");
  assert.deepEqual(Object.values(plan).filter(Boolean), []);
});

test("business performance loads finance-relevant records but not purchasing history", () => {
  const plan = getLiveContextQueryPlan("Review my sales, expenses, profit and cash flow");
  assert.equal(plan.invoices, true);
  assert.equal(plan.expenses, true);
  assert.equal(plan.businessProfile, true);
  assert.equal(plan.purchasing, false);
  assert.equal(plan.inventory, false);
  assert.equal(plan.quotations, false);
});

test("inventory question loads inventory and warehouse-related context only", () => {
  const plan = getLiveContextQueryPlan("Show my stock and low stock products");
  assert.equal(plan.stock, true);
  assert.equal(plan.inventory, true);
  assert.equal(plan.purchasing, false);
  assert.equal(plan.expenses, false);
  assert.equal(plan.leads, false);
});

test("purchase receiving requests load purchasing and inventory context", () => {
  const plan = getLiveContextQueryPlan("Receive this purchase order into my warehouse");
  assert.equal(plan.purchasing, true);
  assert.equal(plan.inventory, true);
  assert.equal(plan.stock, true);
});

test("Hindi/Hinglish client and expense requests are routed to the correct tables", () => {
  const clientPlan = getLiveContextQueryPlan("Mere grahak ki details dikhao");
  assert.equal(clientPlan.clients, true);
  const expensePlan = getLiveContextQueryPlan("Mere kharche kitne hain?");
  assert.equal(expensePlan.expenses, true);
});

test("invoice creation can access client, stock, service and business details", () => {
  const plan = getLiveContextQueryPlan("Create a new invoice for this customer");
  assert.equal(plan.invoices, true);
  assert.equal(plan.stock, true);
  assert.equal(plan.services, true);
  assert.equal(plan.businessProfile, true);
});

test("loads invoice records for reminder-only requests", () => {
  const plan = getLiveContextQueryPlan("turn on reminders for invoice INV-001");
  assert.equal(plan.invoices, true);
});

test("operations reviews load authorized invoice, expense, inventory and purchasing sources", () => {
  for (const prompt of [
    "Review my operations and find potential areas for improvement.",
    "What internal issues can you see in my business?",
    "Mera business kaisa chal raha hai aur kahan sudhar karun?",
    "मेरे कारोबार की समीक्षा करो और सुधार बताओ",
  ]) {
    const plan = getLiveContextQueryPlan(prompt);
    for (const key of ["invoices", "expenses", "stock", "inventory", "purchasing"]) assert.equal(plan[key], true, prompt);
    assert.equal(plan.clients, true, prompt);
    assert.equal(plan.leads, true, prompt);
    assert.equal(plan.bankStatements, true, prompt);
  }
});

test("general improvement advice does not pull workspace analytics", () => {
  for (const prompt of ["What are the areas for improvement in this poem?", "Review my workspace settings"]) {
    const plan = getLiveContextQueryPlan(prompt);
    assert.equal(plan.invoices, false, prompt);
    assert.equal(plan.inventory, false, prompt);
  }
});


test("comprehensive business intelligence prompts load every relevant read-only module", () => {
  const plan = getLiveContextQueryPlan("Analyse my business and connect invoices, payments, expenses, clients, leads, stock and cash-flow forecast.");
  for (const key of ["invoices", "clients", "expenses", "leads", "quotations", "stock", "inventory", "purchasing", "businessProfile", "bankStatements", "operationsReview"]) {
    assert.equal(plan[key], true, key);
  }
});

test("Roman Hinglish reverse-order business review phrasing loads analytics", () => {
  const plan = getLiveContextQueryPlan("Mere business ko ek intelligent business analyst ki tarah analyse karo. Available invoices, payments, expenses, clients aur leads ko connect karo.");
  for (const key of ["invoices", "clients", "expenses", "leads", "services", "businessProfile", "stock", "inventory", "purchasing", "bankStatements", "operationsReview"]) {
    assert.equal(plan[key], true, key);
  }
});

test("hyphenated cash-flow forecast loads bank statement history", () => {
  const plan = getLiveContextQueryPlan("Prepare a cash-flow forecast for the next 30 days.");
  assert.equal(plan.bankStatements, true);
  assert.equal(plan.invoices, true);
  assert.equal(plan.expenses, true);
});
