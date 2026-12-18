import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../../../supabase/migrations/20261218140000_sell_part_15_shipping_tracking.sql", import.meta.url), "utf8");
const component = readFileSync(new URL("../../components/workspace/WorkspaceFulfilment.jsx", import.meta.url), "utf8");

test("fulfilment stores carrier, tracking, label and separate delivery exception state", () => {
  assert.match(migration, /carrier_name text/);
  assert.match(migration, /tracking_number text/);
  assert.match(migration, /tracking_url text/);
  assert.match(migration, /shipping_label_url text/);
  assert.match(migration, /delivery_state text/);
  assert.match(migration, /sales_fulfilment_tracking_events/);
});

test("carrier details require safe HTTPS links and workspace role checks", () => {
  assert.match(migration, /main_workspace_set_fulfilment_carrier/);
  assert.match(migration, /has_ws_role\(p_workspace_id,array\['admin'::app_role,'manager'::app_role,'storekeeper'::app_role\]\)/);
  assert.match(migration, /p_tracking_url !~ '\^https:\/\//);
  assert.match(migration, /p_shipping_label_url !~ '\^https:\/\//);
});

test("tracking events are workspace-scoped, audited and idempotent", () => {
  assert.match(migration, /foreign key \(workspace_id,fulfilment_id\)/);
  assert.match(migration, /unique \(workspace_id,idempotency_key\)/);
  assert.match(migration, /request_fingerprint/);
  assert.match(migration, /fulfilment\.tracking_event_recorded/);
  assert.match(migration, /main_workspace_record_fulfilment_tracking_event/);
});

test("delivery failure and RT0 never silently restore dispatched inventory", () => {
  assert.match(migration, /'delivery_failed'/);
  assert.match(migration, /'return_to_sender'/);
  assert.doesNotMatch(migration, /main_workspace_post_inventory_movement/);
  assert.match(component, /no automatic stock increase occurs/);
});

test("fulfilment UI exposes carrier links, tracking events and delivery proof handoff", () => {
  assert.match(component, /main_workspace_set_fulfilment_carrier/);
  assert.match(component, /main_workspace_record_fulfilment_tracking_event/);
  assert.match(component, /Track shipment/);
  assert.match(component, /Open shipping label/);
  assert.match(component, /Record proof of delivery below/);
});
