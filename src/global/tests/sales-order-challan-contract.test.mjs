import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sales = await readFile(new URL("../../components/workspace/WorkspaceSalesDocuments.jsx", import.meta.url), "utf8");
const contracts = await readFile(new URL("../../components/workspace/WorkspaceContracts.jsx", import.meta.url), "utf8");
const approvals = await readFile(new URL("../../../supabase/migrations/20261206111919_business_os_contracts.sql", import.meta.url), "utf8");

test("sales orders keep identifiers and status badges intact and offer an actionable challan empty state", () => {
  assert.match(sales, /min-w-fit shrink-0 whitespace-nowrap/);
  assert.match(sales, /\+ Create Challan/);
  assert.match(sales, /Sales order for new challan/);
  assert.match(sales, /Create or confirm a Sales Order first/);
  assert.match(sales, /quotation_number/);
  assert.match(sales, /expected_date/);
});

test("contract templates are searchable and signature requests are versioned", () => {
  assert.match(contracts, /role="combobox"/);
  assert.match(contracts, /contract-template-options/);
  assert.match(contracts, /Save New Version/);
  assert.match(contracts, /defaultValue=\{7\}/);
  assert.match(contracts, /replaceAll\("_",\s*" "\)/);
  assert.match(contracts, /awaiting_approval/);
  assert.match(approvals, /contract\.send/);
});
