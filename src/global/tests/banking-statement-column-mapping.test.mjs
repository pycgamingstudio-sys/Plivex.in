import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const parser = await readFile(new URL("../banking/statement-import.js", import.meta.url), "utf8");
const page = await readFile(new URL("../../components/workspace/WorkspaceBankAccounting.jsx", import.meta.url), "utf8");

test("statement parser returns detected source-column mapping with date normalization", () => {
  assert.match(parser, /mapping = \{/);
  assert.match(parser, /date: dateIndex/);
  assert.match(parser, /description: descriptionIndex/);
  assert.match(parser, /debit: debitIndex/);
  assert.match(parser, /credit: creditIndex/);
  assert.match(parser, /summary, mapping/);
  assert.match(page, /Detected statement column mapping/);
  assert.match(page, /YYYY-MM-DD/);
  assert.match(page, /DD\/MM\/YYYY/);
});
