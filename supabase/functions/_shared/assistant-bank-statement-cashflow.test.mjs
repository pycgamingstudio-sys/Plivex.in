import test from "node:test";
import assert from "node:assert/strict";
import { buildNovaBankStatementCashMovements } from "./assistant-bank-statement-cashflow.mjs";

test("aggregates credits and debits by month and currency without mixing currencies", () => {
  const result = buildNovaBankStatementCashMovements([
    { transaction_date: "2026-06-03", amount: 1000, direction: "credit", currency_code: "inr", status: "matched" },
    { transaction_date: "2026-06-04", amount: 250, direction: "debit", currency_code: "INR", status: "unmatched" },
    { transaction_date: "2026-06-05", amount: 50, direction: "credit", currency_code: "USD", status: "matched" },
  ]);
  assert.deepEqual(result, [
    { month: "2026-06", currency: "INR", net_movement: 750, transaction_count: 2, unmatched_count: 1 },
    { month: "2026-06", currency: "USD", net_movement: 50, transaction_count: 1, unmatched_count: 0 },
  ]);
});

test("excluded, malformed, invalid-direction and non-positive transactions do not affect forecasts", () => {
  const result = buildNovaBankStatementCashMovements([
    { transaction_date: "2026-06-03", amount: 500, direction: "credit", currency_code: "INR", status: "excluded" },
    { transaction_date: "not-a-date", amount: 500, direction: "credit", currency_code: "INR", status: "matched" },
    { transaction_date: "2026-06-03", amount: 500, direction: "transfer", currency_code: "INR", status: "matched" },
    { transaction_date: "2026-06-03", amount: -500, direction: "debit", currency_code: "INR", status: "matched" },
  ]);
  assert.deepEqual(result, []);
});

test("non-matched suggested transactions are counted as unmatched evidence", () => {
  const result = buildNovaBankStatementCashMovements([
    { transaction_date: "2026-06-03", amount: 100, direction: "debit", currency_code: "INR", status: "suggested" },
    { transaction_date: "2026-06-04", amount: 200, direction: "credit", currency_code: "INR", status: "matched" },
  ]);
  assert.deepEqual(result, [
    { month: "2026-06", currency: "INR", net_movement: 100, transaction_count: 2, unmatched_count: 1 },
  ]);
});
