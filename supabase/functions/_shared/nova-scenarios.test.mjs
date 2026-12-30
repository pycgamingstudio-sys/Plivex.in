import test from "node:test";
import assert from "node:assert/strict";
import {scenarioReply as answer} from "./nova-scenarios.mjs";
test("discount and loss boundary",()=>{
  assert.match(answer("INR price 1000 cost 700 discount 10%"),/300.00 → INR 200.00.*\n.*50%/);
  assert.match(answer("₹ daam १००० lagat ७०० chhoot ३०%"),/zero/);
});
test("no guessing units, commands, currencies or missing numbers",()=>{
  for(const x of ["$ price 100 cost 70 discount 10%","INR price 100 cost 70 discount 10% send it","USD cash 1 payments 2 collections 3","INR reported 500 GBP matched 480 pending 5"])assert.equal(answer(x),null);
});
test("blueprint examples",()=>{
  assert.match(answer("INR cash 200000 payments 160000 collections 40000/80000/120000"),/80,000.00\n.*1,20,000.00\n.*1,60,000.00/);
  assert.match(answer("INR daava 500000 matched 420000 pending 50000"),/30,000.00/);
  assert.match(answer("daily demand 8 lead time 5 days buffer 10 available 42"),/= 50\nCheck/);
});
for(let i=1;i<=250;i++){
  const unit=["USD","GBP","INR","CAD","AUD","AED","SGD"][i%7];
  test("cash shortfall "+i,()=>assert.ok(answer(unit+" cash 0 payments "+i+" collections 0 1 2").endsWith(unit+" "+i+".00")));
  test("claim residual "+i,()=>assert.ok(answer(unit+" reported 600 matched "+(550-i)+" pending 50").includes("Unexplained "+unit+" "+i+".00")));
  test("stock threshold "+i,()=>assert.ok(answer("daily demand "+i+" lead time 3 days buffer 4 available 1").includes("= "+(i+i+i+4)+"\nCheck")));
  test("unit margin "+i,()=>assert.ok(answer(unit+" price "+i*2+" cost 0 discount 50%").includes("→ "+unit+" "+i+".00\nExtra unit volume to maintain contribution 100%")));
}
