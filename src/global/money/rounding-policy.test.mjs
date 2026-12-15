import test from "node:test";
import assert from "node:assert/strict";
import { divideRoundHalfUp, calculateRoundOff } from "./rounding-policy.js";

test("rounds integer ratios half-up without floating point", () => {
  assert.equal(divideRoundHalfUp(5, 2), 3);
  assert.equal(divideRoundHalfUp(4, 2), 2);
  assert.equal(divideRoundHalfUp(-5, 2), -3);
});

test("exposes invoice reconciliation as a separate round-off posting amount", () => {
  assert.deepEqual(calculateRoundOff({ lineTotalMinor: 10001, invoiceTotalMinor: 10000 }), {
    amountMinor: -1, accountCode: "ROUND_OFF",
  });
});
