import test from "node:test";
import assert from "node:assert/strict";
import { isExplicitExpenseCreateRequest } from "./assistant-expense-command-intent.mjs";

test("recognizes explicit English and Hinglish expense creation commands", () => {
  assert.equal(isExplicitExpenseCreateRequest("Please record a new expense for salary of 5000"), true);
  assert.equal(isExplicitExpenseCreateRequest("Add expense: salary 5000"), true);
  assert.equal(isExplicitExpenseCreateRequest("Expense add karo: salary 5000"), true);
  assert.equal(isExplicitExpenseCreateRequest("Kharcha jod do: office rent 12000"), true);
  assert.equal(isExplicitExpenseCreateRequest("खर्च जोड़ो: ऑफिस किराया 12000"), true);
});

test("does not mistake analytics requests or plural historical records for expense creation", () => {
  assert.equal(isExplicitExpenseCreateRequest("Available invoices, payments, expenses, clients, leads and historical records"), false);
  assert.equal(isExplicitExpenseCreateRequest("Review expenses and cash flow for my business"), false);
  assert.equal(isExplicitExpenseCreateRequest("Create a business performance report including expenses"), false);
});
