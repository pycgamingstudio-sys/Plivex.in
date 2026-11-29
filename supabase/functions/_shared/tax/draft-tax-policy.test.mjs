import test from "node:test";
import assert from "node:assert/strict";
import { isDraftTaxRulesAllowed } from "./draft-tax-policy.mjs";

test("draft tax rules are disabled when production configuration is missing", () => {
  assert.equal(isDraftTaxRulesAllowed(undefined), false);
  assert.equal(isDraftTaxRulesAllowed(null), false);
  assert.equal(isDraftTaxRulesAllowed(""), false);
});

test("only the exact explicit test flag enables draft tax rules", () => {
  assert.equal(isDraftTaxRulesAllowed("true"), true);
  for (const value of ["TRUE", "True", "1", "yes", "false", "draft_test"]) {
    assert.equal(isDraftTaxRulesAllowed(value), false, String(value));
  }
});
