import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const claimsMigration = await readFile(new URL("../../../supabase/migrations/20261218200000_main_workspace_expense_claim_reimbursement.sql", import.meta.url), "utf8");
const assetsMigration = await readFile(new URL("../../../supabase/migrations/20261218210000_main_workspace_fixed_asset_account_links.sql", import.meta.url), "utf8");
const claimsPage = await readFile(new URL("../../components/workspace/WorkspaceExpenseClaims.jsx", import.meta.url), "utf8");
const assetsPage = await readFile(new URL("../../components/workspace/WorkspaceFixedAssets.jsx", import.meta.url), "utf8");

test("expense claims validate currency/category and enforce submit, review and reimbursement states", () => {
  assert.match(claimsMigration, /'submitted','approved','rejected','reimbursed'/);
  assert.match(claimsMigration, /unsupported_claim_currency/);
  assert.match(claimsMigration, /claim_must_be_approved_before_reimbursement/);
  assert.match(claimsMigration, /reimbursed_by/);
  assert.match(claimsPage, /name="currency"/);
  assert.match(claimsPage, /name="category"/);
  assert.match(claimsPage, /Mark reimbursed/);
});

test("fixed assets link a posted acquisition journal, asset accounts and received purchase orders", () => {
  assert.match(assetsMigration, /asset_account uuid/);
  assert.match(assetsMigration, /purchase_order_id uuid/);
  assert.match(assetsMigration, /asset_cost_must_match_selected_acquisition_account_journal/);
  assert.match(assetsPage, /\+ Add Fixed Asset/);
  assert.match(assetsPage, /Select posted Books journal/);
  assert.match(assetsPage, /Purchase order \(optional\)/);
  assert.match(assetsPage, /Select contra-asset account/);
});
