import { test } from "node:test";
import assert from "node:assert/strict";
import { pageRanges } from "../../lib/documentPages.js";

test("A4 pages preserve rows, totals and payment codes without skipping pixels", () => {
  const blocks = [{top:1740,bottom:1920},{top:900,bottom:1100}];
  assert.deepEqual(pageRanges(2200,1000,blocks), [
    {top:0,height:900},{top:900,height:840},{top:1740,height:460},
  ]);
  assert.deepEqual(pageRanges(1200,1000,[{top:0,bottom:1200}]), [
    {top:0,height:1000},{top:1000,height:200},
  ]);
});
