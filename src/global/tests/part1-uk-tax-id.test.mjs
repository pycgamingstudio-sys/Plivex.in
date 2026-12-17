import test from "node:test";
import assert from "node:assert/strict";
import { validateBusinessTaxId } from "../tax/local-business-id-validators.js";

test("UK VAT identifiers use GB structural validation rather than Indian GSTIN rules", () => {
  assert.equal(validateBusinessTaxId("GB", "123456789").isValidFormat, true);
  assert.equal(validateBusinessTaxId("UK", "123456789").isValidFormat, true);
  assert.equal(validateBusinessTaxId("GB", "09AAACB1234C1ZD").isValidFormat, false);
  assert.equal(validateBusinessTaxId("IN", "22AAAAA0000A1Z5").isValidFormat, true);
});
