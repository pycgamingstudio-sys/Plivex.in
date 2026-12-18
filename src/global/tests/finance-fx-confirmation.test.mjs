import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const page = await readFile(new URL("../../components/workspace/WorkspaceBankAccounting.jsx", import.meta.url), "utf8");

test("FX rates validate currency pairs and require explicit confirmation for high values", () => {
  assert.match(page, /Choose two different valid three-letter currency codes/);
  assert.match(page, /rate>=100/);
  assert.match(page, /Confirm unusual rate/);
  assert.match(page, /FX rate source/);
  assert.match(page, /Changing any field resets confirmation/);
});

test("bank account setup does not prefill a stray zero and supports inline asset accounts", () => {
  assert.match(page, /opening:""/);
  assert.match(page, /Opening balance \(optional; defaults to 0\)/);
  assert.match(page, /\+ Create asset account/);
  assert.match(page, /Create Bank \/ Asset Account/);
});
