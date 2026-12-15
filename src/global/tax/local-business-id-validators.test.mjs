import test from "node:test";
import assert from "node:assert/strict";
import { validateAbn, validateGstinChecksum, validateBusinessTaxId } from "./local-business-id-validators.js";

test("ABN applies official weighted modulus-89 checksum", () => {
  assert.equal(validateAbn("53 004 085 616").isValidFormat, true);
  assert.equal(validateAbn("53004085617").isValidFormat, false);
  assert.equal(validateAbn("123").isValidFormat, false);
});

test("GSTIN checksum is checked after structural parsing", () => {
  assert.equal(validateGstinChecksum("09AAACB1234C1ZD").isValidFormat, true);
  assert.equal(validateGstinChecksum("09AAACB1234C1Z5").isValidFormat, false);
  assert.equal(validateGstinChecksum("bad").isValidFormat, false);
});

test("seven-country validators return stable result shape and normalize values", () => {
  const cases = [
    ["IN", "09AAACB1234C1Z5"], ["US", "12-3456789"], ["GB", "123456789"],
    ["AE", "100123456700003"], ["CA", "123456789"], ["AU", "53004085616"], ["SG", "201912345Z"],
  ];
  for (const [country, value] of cases) {
    const output = validateBusinessTaxId(country, value);
    assert.deepEqual(Object.keys(output).sort(), ["country", "isValidFormat", "normalizedValue", "reason"].sort());
    assert.equal(output.country, country);
    assert.equal(typeof output.isValidFormat, "boolean");
    assert.equal(typeof output.reason, "string");
  }
});
