import test from "node:test";
import assert from "node:assert/strict";
import {campaignComparison,growthExperiment} from "./nova-growth-test.mjs";
for(const n of [5,10,20,50,100])for(const mult of [1,2,3,4,5])
 for(const margin of [-350,0,50,500,2000])for(const spend of [0,250,1000,5000]){
  test("campaign "+[n,mult,margin,spend].join("/"),()=>{
    const control={size:n,buyers:1,contribution:n*100};
    const sample={size:n*mult,buyers:2*mult,contribution:n*mult*(100+margin)};
    const result=campaignComparison(sample,control,spend);
    assert.equal(result.net,n*mult*margin-spend);
    assert.ok(Math.abs(result.points-100/n)<0.00001);
  });
 }
test("reject impossible buyer counts, avoid sending, preserve currency",()=>{
 assert.match(growthExperiment("GBP test 50 12 3000 control 50 8 2100 spend 400"),/GBP 500.00/);
 assert.match(growthExperiment("GBP test 5 12 3000 control 50 8 2100 spend 400"),/Check/);
 assert.equal(growthExperiment("growth experiment and send messages"),null);
});
