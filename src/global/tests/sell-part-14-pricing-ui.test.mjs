import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const pricing = readFileSync(new URL("../../components/workspace/WorkspaceSalesPricing.jsx", import.meta.url), "utf8");
const salesDocuments = readFileSync(new URL("../../components/workspace/WorkspaceSalesDocuments.jsx", import.meta.url), "utf8");

test("sales pricing workspace exposes customer price lists, tiers, discounts and bundles", () => {
  for (const rpc of [
    "main_workspace_create_sales_price_list",
    "main_workspace_create_sales_price_discount",
    "main_workspace_create_sales_bundle",
    "main_workspace_list_sales_price_lists",
    "main_workspace_list_sales_bundles",
    "main_workspace_resolve_sales_price",
  ]) assert.ok(pricing.includes(rpc), "missing pricing workflow: " + rpc);
  assert.ok(pricing.includes("Add quantity tier"));
  assert.ok(pricing.includes("Create product bundle"));
});

test("margin policy changes remain admin-only and pricing is mounted in Sales Documents", () => {
  assert.ok(pricing.includes("isAdmin = false"));
  assert.ok(pricing.includes("disabled={busy || !isAdmin}"));
  assert.ok(salesDocuments.includes('import WorkspaceSalesPricing from "./WorkspaceSalesPricing.jsx";'));
  assert.ok(salesDocuments.includes("<WorkspaceSalesPricing"));
});

test("price preview clearly separates pre-tax commercial price from tax calculation", () => {
  assert.ok(pricing.includes("Prices are commercial inputs before tax."));
  assert.ok(pricing.includes("main_workspace_resolve_sales_price"));
  assert.ok(!pricing.includes("tax_rate"));
});
