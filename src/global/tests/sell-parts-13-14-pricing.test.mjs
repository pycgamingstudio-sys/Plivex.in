import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../../../supabase/migrations/20261218090000_sell_parts_13_14_customer_price_lists.sql", import.meta.url), "utf8");

test("customer price lists are workspace-scoped and cannot be accessed directly by clients", () => {
  assert.match(migration, /create table if not exists public\.sales_price_lists/);
  assert.match(migration, /create table if not exists public\.sales_price_list_tiers/);
  assert.match(migration, /foreign key \(workspace_id,client_id\) references public\.clients\(workspace_id,id\)/);
  assert.match(migration, /foreign key \(workspace_id,stock_id\) references public\.stock\(workspace_id,id\)/);
  assert.match(migration, /enable row level security/);
  assert.match(migration, /using \(false\) with check \(false\)/);
});

test("price list creation validates roles, workspace ownership, currencies, dates and tier values", () => {
  assert.match(migration, /main_workspace_create_sales_price_list/);
  assert.match(migration, /has_ws_role\(p_workspace_id,array\['admin'::app_role,'manager'::app_role\]\)/);
  assert.match(migration, /client_not_found/);
  assert.match(migration, /invalid_price_tier/);
  assert.match(migration, /duplicate_price_tier/);
  assert.match(migration, /sales_price_list\.created/);
});

test("price resolution prefers customer-specific lists and the highest applicable quantity tier", () => {
  assert.match(migration, /main_workspace_resolve_sales_price/);
  assert.match(migration, /l\.client_id=p_client_id or l\.client_id is null/);
  assert.match(migration, /p_effective_date between l\.valid_from/);
  assert.match(migration, /t\.minimum_quantity<=p_quantity/);
  assert.match(migration, /order by \(l\.client_id is not null\) desc,l\.priority desc,t\.minimum_quantity desc/);
  assert.match(migration, /price_not_found/);
});

test("commercial pricing stays separate from the Tax Engine", () => {
  assert.match(migration, /pre-tax commercial inputs/);
  assert.doesNotMatch(migration, /alter table public\.(invoices|invoice_items|tax_rules)/i);
  assert.doesNotMatch(migration, /tax_rate\s*=/i);
});

test("numeric tier validation accepts decimals using a single escaped decimal point", () => {
  assert.ok(migration.includes("'^[0-9]{1,14}(\\.[0-9]{1,4})?$'"));
  assert.doesNotMatch(migration, /\\\\\\\\\./);
});

test("pricing supports discounts, product bundles and margin approval policies", () => {
  assert.match(migration, /create table if not exists public\\.sales_price_list_discounts/);
  assert.match(migration, /main_workspace_create_sales_price_discount/);
  assert.match(migration, /create table if not exists public\\.sales_product_bundles/);
  assert.match(migration, /main_workspace_create_sales_bundle/);
  assert.match(migration, /create table if not exists public\\.sales_product_bundle_items/);
  assert.match(migration, /create table if not exists public\\.sales_pricing_policies/);
  assert.match(migration, /main_workspace_set_sales_pricing_policy/);
  assert.match(migration, /requires_approval/);
  assert.match(migration, /margin_percent/);
});

test("price list UI APIs are workspace-scoped and return saved tiers and discounts", () => {
  assert.match(migration, /main_workspace_list_sales_price_lists/);
  assert.match(migration, /main_workspace_list_sales_bundles/);
  assert.match(migration, /where l\\.workspace_id=p_workspace_id/);
  assert.match(migration, /where d\\.workspace_id=l\\.workspace_id and d\\.price_list_id=l\\.id/);
});
