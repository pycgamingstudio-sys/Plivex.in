import test from "node:test";
import assert from "node:assert/strict";
import { reportCurrencyNotice } from "../analytics/business-insights.js";

const group = (codes, unknownCurrencyCount = 0) => ({
  totals: new Map(codes.map(code => [code, 100])), unknownCurrencyCount
});
const empty = group([]);

test("valid GBP and INR sales and INR expenses do not trigger a missing currency warning", () => {
  const text = reportCurrencyNotice("GBP", group(["GBP", "INR"]), group(["INR"]));
  assert.match(text, /only GBP/);
  assert.doesNotMatch(text, /no valid/);
  assert.equal(reportCurrencyNotice("GBP", group(["GBP"]), empty), "");
});

test("foreign-only records and missing currencies are independent", () => {
  assert.match(reportCurrencyNotice("GBP", empty, group(["INR"])), /not converted/);
  assert.match(reportCurrencyNotice("GBP", group(["GBP"], 1), empty), /no valid/);
  assert.match(reportCurrencyNotice("GBP", group(["INR"]), group([], 1)), /not converted.*no valid/);
});
