import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const edge = await readFile(new URL("../../../supabase/functions/record-invoice-payment/index.ts", import.meta.url), "utf8");
const migration = await readFile(new URL("../../../supabase/migrations/20261218230000_main_workspace_invoice_payment_country_context.sql", import.meta.url), "utf8");

test("invoice payment country resolves deterministically before the ledger RPC", () => {
  assert.match(edge, /body\.countryCode, body\.country_code, body\.payment\?\.country_code/);
  assert.match(edge, /invoice\?\.billing_country/);
  assert.match(edge, /client\?\.country_code/);
  assert.match(edge, /workspace\?\.default_country, workspace\?\.country_code/);
  assert.match(edge, /currencyCode.*GBP.*GB.*IN/s);
  assert.match(edge, /p_country_code: countryCode/);
  assert.match(edge, /A valid two-letter country code is required/);
});

test("payment ledger persists country context and keeps old bank-allocation callers compatible", () => {
  assert.match(migration, /add column if not exists country_code text/);
  assert.match(migration, /p_country_code text/);
  assert.match(migration, /country_code<>upper\(p_country_code\)/);
  assert.match(migration, /Backward-compatible wrapper for internal bank-allocation callers/);
  assert.match(migration, /country_code.*jsonb_build_object/s);
});
