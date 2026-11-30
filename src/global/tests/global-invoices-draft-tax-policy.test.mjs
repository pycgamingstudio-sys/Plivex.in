import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isDraftTaxRulesAllowed } from "../../../supabase/functions/_shared/tax/draft-tax-policy.mjs";

const edge = readFileSync(new URL("../../../supabase/functions/global-invoices/index.ts", import.meta.url), "utf8");

test("Global invoice draft tax resolution uses the shared explicit opt-in policy", () => {
  assert.match(edge, /import \{ isDraftTaxRulesAllowed \} from ["']\.\.\/\.\.\/\_shared\/tax\/draft-tax-policy\.mjs["']/);
  assert.match(edge, /isDraftTaxRulesAllowed\(Deno\.env\.get\(["']ALLOW_DRAFT_TAX_RULES["']\)\)/);
  assert.doesNotMatch(edge, /Deno\.env\.get\(["']ALLOW_DRAFT_TAX_RULES["']\)\s*!==\s*["']false["']/);
});

test("missing or non-exact production configuration cannot enable draft tax rules", () => {
  assert.equal(isDraftTaxRulesAllowed(undefined), false);
  assert.equal(isDraftTaxRulesAllowed(""), false);
  assert.equal(isDraftTaxRulesAllowed("false"), false);
  assert.equal(isDraftTaxRulesAllowed("draft_test"), false);
  assert.equal(isDraftTaxRulesAllowed("true"), true);
});
