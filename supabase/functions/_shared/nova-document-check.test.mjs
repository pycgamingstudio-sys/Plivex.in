import test from "node:test";
import assert from "node:assert/strict";
import {checkDocumentTotal,documentWarning} from "./nova-document-check.mjs";
for(const qty of [1,2,3,5,13,25,42,100,500,1000])
 for(const rate of [1,99,125,6000,13099])
  for(const [tax,shipping,discount] of [[0,0,0],[5,0,0],[0,100,0],[0,5,1],[10,20,30]])
   for(const error of [0,1])test("supplier bill "+[qty,rate,tax,shipping,discount,error].join("/"),()=>{
    const actual=qty*rate+200+tax+shipping-discount;
    const result=checkDocumentTotal({kind:"supplier_bill",amount:(actual+error)/100,breakdown:{
     lines:[{quantity:qty,price:rate/100},{quantity:2,price:1}],tax:tax/100,shipping:shipping/100,discount:discount/100}});
    assert.equal(result.expected,actual);
    assert.equal(result.status,error?"mismatch":"match");
    assert.equal(!!documentWarning(result,"GBP"),!!error);
   });
test("missing amounts cannot become a verified match",()=>{
 assert.equal(checkDocumentTotal({kind:"payment"}).status,"unverified");
 assert.equal(checkDocumentTotal({kind:"supplier_bill",amount:15,breakdown:{lines:[]}}).status,"incomplete");
});
