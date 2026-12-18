import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../../../supabase/migrations/20261218150000_sell_part_16_sales_automation.sql", import.meta.url), "utf8");
const pricingMigration = readFileSync(new URL("../../../supabase/migrations/20261218130000_sell_part_14_order_pricing_snapshots.sql", import.meta.url), "utf8");
const ui = readFileSync(new URL("../../components/workspace/WorkspaceSalesAutomation.jsx", import.meta.url), "utf8");
const salesDocuments = readFileSync(new URL("../../components/workspace/WorkspaceSalesDocuments.jsx", import.meta.url), "utf8");

test("sales lifecycle event types are accepted by the existing workspace outbox and rule engine", () => {
  for (const event of ["sales.order_created","sales.order_confirmed","sales.price_approval_required","sales.fulfilment_created","sales.delivery_failed","sales.return_to_sender","sales.return_recorded","sales.quote_created","sales.quote_status_changed"]) {
    assert.ok(migration.includes(event), "missing sales event " + event);
  }
  assert.ok(migration.includes("workspace_automation_rules_event_type_check"));
  assert.ok(migration.includes("workspace_event_outbox_event_type_check"));
});

test("sales order, fulfilment, return and quotation changes publish outbox events", () => {
  assert.ok(migration.includes("publish_main_workspace_sales_automation_event"));
  for (const trigger of ["sales_orders_automation_outbox","sales_fulfilments_automation_outbox","sales_fulfilment_returns_automation_outbox","quotations_automation_outbox"]) {
    assert.ok(migration.includes(trigger), "missing trigger " + trigger);
  }
  assert.ok(pricingMigration.includes("sales.price_approval_required"));
});

test("automation rules are role-gated, workspace-scoped and create internal tasks only", () => {
  assert.ok(migration.includes("main_workspace_create_sales_automation_rule"));
  assert.ok(migration.includes("main_workspace_list_sales_automation_rules"));
  assert.ok(migration.includes("main_workspace_set_sales_automation_rule_active"));
  assert.ok(migration.includes("'create_task'"));
  assert.ok(migration.includes("has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role])"));
  assert.ok(migration.includes("process_main_workspace_automation_events"));
});

test("sales automation UI supports rules, run counts, failed runs and pause/resume", () => {
  for (const rpc of ["main_workspace_create_sales_automation_rule","main_workspace_list_sales_automation_rules","main_workspace_set_sales_automation_rule_active"]) {
    assert.ok(ui.includes(rpc));
  }
  assert.ok(ui.includes("failed_runs"));
  assert.ok(ui.includes("Pause"));
  assert.ok(ui.includes("Activate"));
  assert.ok(salesDocuments.includes("<WorkspaceSalesAutomation"));
});

test("automation does not perform autonomous financial actions", () => {
  assert.ok(ui.includes("Financial actions are never automated here."));
  assert.doesNotMatch(migration, /main_workspace_post_inventory_movement/);
});
