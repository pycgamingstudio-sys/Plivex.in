import test from "node:test";
import assert from "node:assert/strict";
import { calculateInvoiceLineTotalsMinor, calculateInvoiceTaxMinor } from "./quotation-tax-math.mjs";

test("line totals use exact minor-unit rounding for fractional quantities", () => {
  const result = calculateInvoiceLineTotalsMinor([
    { quantity: 0.3333, unit_price_minor: 10001, discount_minor: 0 },
    { quantity: 2.5, unit_price_minor: 199, discount_minor: 25 },
  ]);
  assert.equal(result.ok, true);
  assert.equal(result.subtotalMinor, 3831);
  assert.equal(result.discountMinor, 25);
  assert.equal(result.taxableMinor, 3806);
});

test("line discounts cannot exceed their own rounded line amount", () => {
  assert.equal(calculateInvoiceLineTotalsMinor([
    { quantity: 1, unit_price_minor: 100, discount_minor: 101 },
  ]).code, "INVALID_ITEM_DISCOUNT");
});

test("large intermediate products are calculated with BigInt or rejected only at the safe output boundary", () => {
  const result = calculateInvoiceLineTotalsMinor([
    { quantity: 1_000_000, unit_price_minor: 9_100_000_000, discount_minor: 0 },
  ]);
  assert.equal(result.code, "AMOUNT_OUT_OF_RANGE");
});

test("exclusive GST components round independently and reconcile to the combined tax", () => {
  const result = calculateInvoiceTaxMinor({
    taxableMinor: 10001,
    components: [
      { id: "CGST", rateBps: 9000 },
      { id: "SGST", rateBps: 9000 },
    ],
    priceMode: "exclusive",
  });
  assert.equal(result.ok, true);
  assert.equal(result.taxMinor, 1800);
  assert.equal(result.totalMinor, 11801);
});

test("inclusive GST preserves the entered gross amount exactly", () => {
  const result = calculateInvoiceTaxMinor({
    taxableMinor: 12000,
    components: [{ id: "VAT", rateBps: 2000 }],
    priceMode: "inclusive",
  });
  assert.equal(result.ok, true);
  assert.equal(result.taxableMinor, 10000);
  assert.equal(result.taxMinor, 2000);
  assert.equal(result.totalMinor, 12000);
});

test("fractional QST basis points are retained without floating-point multiplication", () => {
  const result = calculateInvoiceTaxMinor({
    taxableMinor: 10000,
    components: [
      { id: "GST", rateBps: 500 },
      { id: "QST", rateBps: 997.5 },
    ],
    priceMode: "exclusive",
  });
  assert.equal(result.ok, true);
  assert.equal(result.taxMinor, 1498);
  assert.equal(result.totalRateBps, 1497.5);
});

test("rejects duplicate components, excessive combined rates and unsupported precision", () => {
  assert.equal(calculateInvoiceTaxMinor({
    taxableMinor: 10000,
    components: [{ id: "GST", rateBps: 500 }, { id: "GST", rateBps: 500 }],
  }).code, "INVALID_TAX_COMPONENT");
  assert.equal(calculateInvoiceTaxMinor({
    taxableMinor: 10000,
    components: [{ id: "A", rateBps: 6000 }, { id: "B", rateBps: 5000 }],
  }).code, "COMBINED_RATE_OUT_OF_RANGE");
  assert.equal(calculateInvoiceTaxMinor({
    taxableMinor: 10000,
    components: [{ id: "GST", rateBps: 500.25 }],
  }).code, "INVALID_TAX_COMPONENT");
});
