import test from "node:test";
import assert from "node:assert/strict";
import { validateIndianGstin } from "../tax/gstin.js";

test("validates GSTIN PAN entity character and local base-36 checksum", () => {
  const valid = validateIndianGstin("09AAACB1234C1ZD");
  assert.equal(valid.ok, true);
  assert.equal(valid.stateCode, "09");
  assert.equal(valid.verification, "local_structure_and_checksum");
  assert.match(valid.warning, /not verified/i);
  assert.equal(validateIndianGstin("09AAACB1234C1Z5").code, "INVALID_GSTIN_CHECKSUM");
});

test("rejects invalid PAN entity type and malformed GSTIN", () => {
  assert.equal(validateIndianGstin("09AAAXB1234C1Z0").code, "INVALID_GSTIN_PAN_ENTITY");
  assert.equal(validateIndianGstin("not-a-gstin").ok, false);
});
