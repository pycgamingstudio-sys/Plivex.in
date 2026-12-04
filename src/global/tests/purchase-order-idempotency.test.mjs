import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../../../supabase/migrations/20261128200000_stage2_purchase_order_idempotency.sql", import.meta.url), "utf8");
const edge = await readFile(new URL("../../../supabase/functions/global-part4/index.ts", import.meta.url), "utf8");
const panel = await readFile(new URL("../../components/global/GlobalPart4Panel.jsx", import.meta.url), "utf8");

test("purchase order creation is serialized and rejects idempotency-key payload changes", () => {
  assert.match(migration, /unique index if not exists global_purchase_orders_workspace_idempotency_uidx/i);
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /request_fingerprint/);
  assert.match(migration, /idempotency_conflict/);
  assert.match(migration, /created_by is distinct from p_user_id/);
});

test("purchase order writes validate workspace membership, role and product ownership server-side", () => {
  assert.match(migration, /status = 'active'/);
  assert.match(migration, /v_role not in \('owner','admin','manager'\)/);
  assert.match(migration, /global\.products[\s\S]*workspace_id = p_workspace_id and id = v_product_id/);
  assert.match(migration, /revoke all on function public\.global_part4_create_purchase_order[\s\S]*from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function public\.global_part4_create_purchase_order[\s\S]*to service_role/i);
});

test("the API and UI keep one purchase-order request key through retry and rotate it only after success", () => {
  assert.match(edge, /typeof values\.idempotency_key !== "string" \|\| !UUID\.test\(values\.idempotency_key\)/);
  assert.match(edge, /global_part4_create_purchase_order/);
  assert.match(panel, /const \[orderKey, setOrderKey\] = useState\(uid\(\)\)/);
  assert.match(panel, /idempotency_key: orderKey/);
  assert.match(panel, /idempotency_key: orderKey[\s\S]*setOrderKey\(uid\(\)\)/);
});
