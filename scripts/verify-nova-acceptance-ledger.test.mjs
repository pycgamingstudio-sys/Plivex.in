import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verifyNovaAcceptanceLedger } from "./verify-nova-acceptance-ledger.mjs";

const source = readFileSync(new URL("../docs/PLIVEX-NOVA-FINAL-COMPLETE-21-ACCEPTANCE.md", import.meta.url), "utf8");

test("master Nova ledger contains exactly the 21 original roadmap items", () => {
  const result = verifyNovaAcceptanceLedger(source);
  assert.equal(result.ok, true, result.errors.join("\n"));
  assert.equal(result.count, 21);
});

test("ledger rejects duplicate or missing roadmap items", () => {
  const altered = source.replace("| 21 | #39 Seven-country tax and currency |", "| 21 | #38 Usage limits and cost controls |");
  const result = verifyNovaAcceptanceLedger(altered);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => /Duplicate/.test(error)));
  assert.ok(result.errors.some((error) => /Missing/.test(error)));
});

test("ledger never accepts PASS without CI, runtime evidence and reviewer", () => {
  const altered = source.replace("PARTIAL — metric table", "PASS — metric table");
  const result = verifyNovaAcceptanceLedger(altered);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => /requires CI, runtime evidence and reviewer/.test(error)));
});
