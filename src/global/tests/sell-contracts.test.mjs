import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const contractsUi = read("../../components/workspace/WorkspaceContracts.jsx");
const publicSigner = read("../../pages/PublicContractSignature.jsx");
const platform = read("../../../supabase/functions/workspace-platform/index.ts");
const signing = read("../../../supabase/functions/workspace-platform/contracts.ts");
const migration = read("../../../supabase/migrations/20261206111919_business_os_contracts.sql");

test("signing links are released only for pending requests after separate approval", () => {
  assert.match(contractsUi, /status==="awaiting_approval"/);
  assert.match(contractsUi, /status==="pending"/);
  assert.match(contractsUi, /Get approved signing link/);
  assert.match(migration, /main_workspace_release_contract_signature/);
  assert.match(migration, /status='approved'/);
  assert.match(migration, /prevent_self_approval/);
  assert.match(migration, /signature_approval_mismatch/);
});

test("public signer sees identity, expiry, legal scope and supported-script limits", () => {
  assert.match(signing, /signingNotice/);
  assert.match(signing, /not a qualified eIDAS/);
  assert.match(publicSigner, /doc\.signerEmail/);
  assert.match(publicSigner, /doc\.expiresAt/);
  assert.match(publicSigner, /doc\.signingNotice/);
  assert.match(publicSigner, /asciiReady/);
  assert.match(publicSigner, /SIGNATURE_FONT_UNAVAILABLE/);
});

test("signed contract certificates are accessible only through audited, short-lived workspace links", () => {
  assert.match(contractsUi, /action:"contract\.certificate"/);
  assert.match(contractsUi, /Download signed certificate/);
  assert.match(platform, /async function contractCertificate/);
  assert.match(platform, /requirePermission\(ctx, "document\.read"\)/);
  assert.match(platform, /eq\("workspace_id", ctx\.workspaceId\)/);
  assert.match(platform, /eq\("status", "signed"\)/);
  assert.match(platform, /eq\("legal_hold", true\)/);
  assert.match(platform, /createSignedUrl\(document\.storage_path, 60/);
  assert.match(platform, /contract\.certificate_download_link_issued/);
  assert.match(migration, /Signed contract and consent certificate/);
});

test("contract templates never expose internal workspace identifiers to signers", () => {
  assert.doesNotMatch(contractsUi, /replaceAll\("\{\{workspace_id\}\}"/);
  assert.match(contractsUi, /Internal workspace identifiers are not inserted/);
});
