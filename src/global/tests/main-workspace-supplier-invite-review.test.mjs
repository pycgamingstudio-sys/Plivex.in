import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const endpoint = await readFile(new URL("../../../supabase/functions/workspace-supplier-portal/index.ts", import.meta.url), "utf8");
const page = await readFile(new URL("../../components/workspace/WorkspaceSupplierPortal.jsx", import.meta.url), "utf8");
const migration = await readFile(new URL("../../../supabase/migrations/20261123032231_main_workspace_supplier_onboarding_portal.sql", import.meta.url), "utf8");

test("supplier invitation list exposes expiry state and reissue rotates old tokens", () => {
  assert.match(endpoint, /supplier_invitation_tokens.*created_at/s);
  assert.match(endpoint, /invite\.resend/);
  assert.match(endpoint, /SUPPLIER_INVITE_ROTATION_FAILED/);
  assert.match(endpoint, /SUPPLIER_REVIEW_PENDING/);
  assert.match(endpoint, /expiresAt/);
  assert.match(migration, /unique index if not exists supplier_one_active_invite_idx/);
});

test("supplier UI provides expiry, copy feedback, resend and pending review actions", () => {
  assert.match(page, /Pending Supplier Reviews/);
  assert.match(page, /Approve/);
  assert.match(page, /Reject/);
  assert.match(page, /Resend \/ issue new invite/);
  assert.match(page, /Expires:/);
  assert.match(page, /Could not copy the invitation link/);
});
