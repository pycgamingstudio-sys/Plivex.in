import test from "node:test";
import assert from "node:assert/strict";
import { parseCsv, prepareImportRows } from "../../components/workspace/imports/file.mjs";

test("CSV preview identifies the missing name without losing quoted commas or phone prefixes", () => {
  const [, ...rows] = parseCsv('Name,Phone\n"QA, Preview",07001\n,07002');
  const mapping = {0:"name", 1:"phone"};
  assert.throws(() => prepareImportRows(rows, mapping, 2), /Data row 2 is missing a name/);
  assert.deepEqual(prepareImportRows([rows[0]], mapping, 2), [{name:"QA, Preview", phone:"07001"}]);
});

test("import preview preserves zero stock and refuses ambiguous columns", () => {
  const map = {0:"name",1:"quantity"};
  assert.deepEqual(prepareImportRows([["Item",0]], map, 2), [{name:"Item", quantity:"0"}]);
  assert.throws(() => prepareImportRows([["Item","4","5"]], map, 2), /more values/);
  assert.throws(() => prepareImportRows([], {0:"name",1:"name"}, 2), /only once/);
});
