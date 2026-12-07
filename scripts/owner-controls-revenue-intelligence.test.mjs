import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../supabase/migrations/20261207140000_owner_controls_revenue_intelligence.sql", import.meta.url), "utf8");
const handler = await readFile(new URL("../supabase/functions/owner-controls/index.ts", import.meta.url), "utf8");
const controls = await readFile(new URL("../src/pages/Controls.jsx", import.meta.url), "utf8");

test("revenue reporting uses subscription and payment ledgers without exposing identifiers or raw payloads", () => {
  assert.match(migration, /public\.subscriptions/);
  assert.match(migration, /public\.payment_logs/);
  assert.match(migration, /outcome::text='applied'/);
  assert.match(migration, /hash_verified IS DISTINCT FROM true/);
  assert.doesNotMatch(migration, /user_email|user_id|txnid|provider_payment_id|\.raw/);
  assert.match(migration, /Currency totals remain separate/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.owner_controls_revenue_overview\(\) TO service_role/);
});

test("revenue overview action is restricted to verified owner access", () => {
  const ownerCheck = handler.indexOf("const access = evaluateOwnerControlsAccess");
  const dispatch = handler.indexOf('body.action === "revenue_overview"');
  const rpc = handler.indexOf('admin.rpc("owner_controls_revenue_overview")');
  assert.ok(ownerCheck >= 0 && dispatch > ownerCheck && rpc > dispatch);
});

test("revenue UI separates currency totals and billing periods without inventing MRR or FX conversions", () => {
  for (const phrase of ["Revenue & Subscription Intelligence", "Applied payments", "Active subscriptions", "Billing period", "Amounts are grouped by currency", "No MRR/ARR conversion is inferred"]) {
    assert.ok(controls.includes(phrase), `missing UI phrase: ${phrase}`);
  }
});
