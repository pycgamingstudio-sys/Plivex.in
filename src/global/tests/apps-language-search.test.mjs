import test from "node:test";
import assert from "node:assert/strict";
import { findModules, visibleModules } from "../../lib/moduleRegistry.js";

const directory = country => visibleModules({
  country, role:"admin", canAccessRoute:()=>true, canAccessTab:()=>true,
});
const includes = (word, id, list) => findModules(word, list).some(item=>item.id===id);

test("All Apps finds common Hindi terms, HR duties and spaced or compact GST returns", () => {
  for (const [term,id] of [["कर्मचारी","hr"],["employee shifts","hr"],["हाजिरी","hr"],["वेतन","payroll"],["बिल","invoices"],["GSTR-1","gst"],["gstr2b","gst"],["GSTR 3B","gst"],["GSTR_3B","gst"]]) {
    assert.ok(includes(term,id,directory("IN")),term);
  }
});

test("search stays inside the authorized country directory", () => {
  for(const country of ["US","CA","GB","AE","SG","AU"]) {
    assert.equal(includes("GSTR2B","gst",directory(country)),false);
  }
  const limited=directory("IN").filter(item=>item.id!=="hr");
  assert.equal(includes("कर्मचारी","hr",limited),false);
  assert.deepEqual(findModules("  ",limited),limited);
  assert.deepEqual(findModules("unlistedxyz",limited),[]);
});
