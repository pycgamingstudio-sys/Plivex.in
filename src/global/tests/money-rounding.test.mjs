import test from "node:test";
import assert from "node:assert/strict";
import { divideRoundHalfUp, calculateLineTaxMinor, calculateInvoiceRoundOff } from "../money/rounding-policy.js";

test("half-up rounding is exact for positive and negative values", () => {
  assert.equal(divideRoundHalfUp(5, 2), 3);
  assert.equal(divideRoundHalfUp(4, 2), 2);
  assert.equal(divideRoundHalfUp(-5, 2), -3);
  assert.equal(divideRoundHalfUp(Number.MAX_SAFE_INTEGER, 2), 4503599627370496);
});

test("tax is rounded at line level using integer rate units", () => {
  assert.equal(calculateLineTaxMinor({ taxableMinor: 10001, rateUnits: 5000 }), 500);
  assert.equal(calculateLineTaxMinor({ taxableMinor: 1, rateUnits: 50000 }), 1);
});

test("invoice round-off remains an explicit signed reconciliation amount", () => {
  assert.deepEqual(calculateInvoiceRoundOff({ lineTotalsMinor: [333, 333, 333], invoiceTotalMinor: 1000 }), {
    amountMinor: 1, accountCode: "ROUND_OFF",
  });
  assert.deepEqual(calculateInvoiceRoundOff({ lineTotalsMinor: [1001], invoiceTotalMinor: 1000 }), {
    amountMinor: -1, accountCode: "ROUND_OFF",
  });
});
