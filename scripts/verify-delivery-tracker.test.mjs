import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("tracker has 52 unique workstreams and allowed statuses", () => {
 const md=readFileSync(new URL("../docs/PART-4-MASTER-DELIVERY-TRACKER.md",import.meta.url),"utf8");
 const rows=md.split(/\r?\n/).filter(x=>/^\|\s*\d+\s*\|/.test(x));
 const ids=rows.map(x=>Number(x.split("|")[1].trim()));
 assert.equal(rows.length,52);
 assert.deepEqual([...ids].sort((a,b)=>a-b),Array.from({length:52},(_,i)=>i+1));
 for(const row of rows){const c=row.split("|").map(x=>x.trim());assert.ok(["Pending","In progress","Implemented","Automated tests passed","Production verified"].includes(c[3]));assert.ok(c[4].length>=12);}
});
test("tracker does not falsely claim production verification",()=>{
 const md=readFileSync(new URL("../docs/PART-4-MASTER-DELIVERY-TRACKER.md",import.meta.url),"utf8");
 assert.doesNotMatch(md,/^\|\s*\d+\s*\|[^\n]*\|\s*Production verified\s*\|/m);
});
