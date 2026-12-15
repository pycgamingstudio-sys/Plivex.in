import test from "node:test";
import assert from "node:assert/strict";
import { validateAbn, validateBusinessTaxId } from "../tax/local-business-id-validators.js";

test("ABN uses official weighted modulus-89 check", () => {
  assert.equal(validateAbn("53 004 085 616").isValidFormat, true);
  assert.equal(validateAbn("53004085617").isValidFormat, false);
  assert.equal(validateAbn("123").isValidFormat, false);
});

test("country names and ISO codes resolve to stable local result contract", () => {
  const cases = [
    ["India", "09AAACB1234C1ZD", "IN"], ["USA", "12-3456789", "US"],
    ["UK", "123456789", "GB"], ["UAE", "100123456700003", "AE"],
    ["Canada", "123456789", "CA"], ["Australia", "53004085616", "AU"],
    ["Singapore", "201912345Z", "SG"],
  ];
  for (const [country, value, expectedCode] of cases) {
    const result = validateBusinessTaxId(country, value);
    assert.equal(result.country, expectedCode);
    assert.equal(typeof result.isValidFormat, "boolean");
    assert.equal(typeof result.normalizedValue, "string");
    assert.equal(typeof result.reason, "string");
  }
});
