import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
const stock = readFileSync(new URL("../../components/dashboard/StockTab.jsx", import.meta.url), "utf8");
const records = readFileSync(new URL("../../lib/stores.js", import.meta.url), "utf8");
const workspaceRecords = readFileSync(new URL("../../../supabase/functions/workspace-records/index.ts", import.meta.url), "utf8");
const warehouse = readFileSync(new URL("../../components/global/GlobalPart4Panel.jsx", import.meta.url), "utf8");
const migration = readFileSync(new URL("../../../supabase/migrations/20261215140000_stock_images_and_uuid_workspace_compat.sql", import.meta.url), "utf8");
const supplier = readFileSync(new URL("../../../supabase/functions/workspace-supplier-portal/index.ts", import.meta.url), "utf8");
const crm = readFileSync(new URL("../../components/workspace/WorkspaceCRMPanel.jsx", import.meta.url), "utf8");
const quotations = readFileSync(new URL("../../components/global/GlobalQuotationsPanel.jsx", import.meta.url), "utf8");
test("product photos persist in private workspace-scoped storage", () => {
  assert.match(stock, /product-images/); assert.match(stock, /imagePath/);
  assert.match(records, /image_path/); assert.match(workspaceRecords, /image_path/);
  assert.match(migration, /product_images_workspace_read/); assert.match(migration, /file_size_limit/);
});
test("stock summary and warehouse stock use readable mobile cards", () => {
  assert.match(stock, /unitTotals\.slice\(0, 8\)/); assert.doesNotMatch(stock, /totalUnits/); assert.match(stock, /xl:hidden/);
  assert.match(warehouse, /Stock by location/); assert.match(warehouse, /xl:hidden/);
});
test("bank UUID consumers strip WS prefix before UUID casts", () => {
  assert.match(migration, /regexp_replace\(p_workspace_id, '\^WS-', '', 'i'\)::uuid/);
  assert.match(migration, /main_workspace_list_bank_allocation_invoices/);
  assert.match(migration, /main_workspace_list_bank_allocation_bills/);
});
test("supplier CORS allows Supabase client-info header", () => { assert.match(supplier, /Access-Control-Allow-Headers.*x-client-info/); });
test("CRM customer fallback and quotation labels remain readable", () => {
  assert.match(crm, /c\.name\?\.trim\(\) \|\| c\.company/);
  assert.match(quotations, /clientName\(entry\)/); assert.match(quotations, /whitespace-nowrap/);
});
