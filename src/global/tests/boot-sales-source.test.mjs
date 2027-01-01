import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { emptyOrder, switchOrderSource } from "../../components/workspace/salesOrderSource.js";

const html = readFileSync(new URL("../../../index.html", import.meta.url), "utf8");
const script = html.split("<script>").find(part => part.includes("function recoverStartup")).split("</script>")[0];
function boot(options = {}) {
  const events = {};
  const timers = {};
  const store = new Map();
  let retries = 0;
  const location = { pathname: "/workspace/reports", reload: () => retries++, ...options };
  const navigator = { onLine: true };
  const window = {
    addEventListener: (key, fn) => { events[key] = fn; },
    setTimeout: (fn, delay) => { timers[delay] = fn; }
  };
  const start = () => runInNewContext(script, {
    document: { getElementById: () => !options.mounted },
    sessionStorage: { getItem: k => store.get(k), setItem: (k, v) => store.set(k, v) },
    window, navigator, location
  });
  start();
  return { start, events, navigator, timeout: () => timers[25000](), retries: () => retries };
}
test("stalled boot gets one recovery even if a module also fails", () => {
  const b = boot();
  b.timeout();
  b.start();
  b.events.error({target:{tagName:"SCRIPT", type:"module"}});
  b.timeout();
  assert.equal(b.retries(), 1);
});
test("never reload active forms, callbacks, invite paths or offline sessions", () => {
  for (const opt of [{mounted:true},{search:"?code=test"},{hash:"#session"},{pathname:"/invite/a"}]) {
    const b = boot(opt);
    b.timeout();
    assert.equal(b.retries(), 0);
  }
  const b = boot();
  b.navigator.onLine = false;
  b.timeout();
  assert.equal(b.retries(), 0);
  b.navigator.onLine = true;
  b.events.online();
  assert.equal(b.retries(), 1);
});
test("two quotations cannot leak addresses or lines into the original manual order", () => {
  const manual = {...emptyOrder(), billingAddress:"Manual", clientName:"Original"};
  const first = switchOrderSource(manual,{id:"a", client_name:"A",items:[{quantity:20,rate:50}]},"GBP");
  assert.equal(first.billingAddress, "");
  assert.equal(first.items[0].unitPrice, "50");
  const next = switchOrderSource({...first, shippingAddress:"A"}, {id:"b"},"GBP");
  assert.equal(next.clientName, "");
  assert.equal(next.shippingAddress, "");
  assert.deepEqual(next.items, emptyOrder().items);
  assert.deepEqual(switchOrderSource(next, null, "GBP"), manual);
  assert.equal(switchOrderSource(manual, {id:"c", currency_code:"USD"}, "GBP"), manual);
});
