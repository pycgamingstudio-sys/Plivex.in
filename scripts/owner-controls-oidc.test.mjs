import test from "node:test";
import assert from "node:assert/strict";
import {
  isTrustedOwnerControlsWorkflowClaims,
  OWNER_CONTROLS_OIDC_REPOSITORY,
  OWNER_CONTROLS_OIDC_REF,
  OWNER_CONTROLS_OIDC_WORKFLOW
} from "../supabase/functions/_shared/owner-controls-oidc.mjs";

const trusted = {
  repository: OWNER_CONTROLS_OIDC_REPOSITORY,
  ref: OWNER_CONTROLS_OIDC_REF,
  workflow_ref: OWNER_CONTROLS_OIDC_WORKFLOW,
  event_name: "schedule"
};

test("accepts only the exact repository, main ref and scanner workflow", () => {
  assert.equal(isTrustedOwnerControlsWorkflowClaims(trusted), true);
  assert.equal(isTrustedOwnerControlsWorkflowClaims({ ...trusted, event_name: "workflow_dispatch" }), true);
  assert.equal(isTrustedOwnerControlsWorkflowClaims({ ...trusted, event_name: "push" }), true);
  assert.equal(isTrustedOwnerControlsWorkflowClaims({
    ...trusted,
    workflow_ref: "pycgamingstudio-sys/Plivex.in/.github/workflows/owner-browser-scan.yml@refs/heads/main"
  }), true);
  assert.equal(isTrustedOwnerControlsWorkflowClaims({
    ...trusted,
    workflow_ref: "pycgamingstudio-sys/Plivex.in/.github/workflows/owner-country-operations.yml@refs/heads/main"
  }), true);
  assert.equal(isTrustedOwnerControlsWorkflowClaims({
    ...trusted,
    workflow_ref: "pycgamingstudio-sys/Plivex.in/.github/workflows/owner-deployment-center.yml@refs/heads/main"
  }), true);
});

test("rejects another repository, branch, workflow or event", () => {
  for (const claims of [
    { ...trusted, repository: "attacker/other" },
    { ...trusted, ref: "refs/heads/feature" },
    { ...trusted, workflow_ref: "pycgamingstudio-sys/Plivex.in/.github/workflows/other.yml@refs/heads/main" },
    { ...trusted, event_name: "pull_request" },
    null,
    []
  ]) assert.equal(isTrustedOwnerControlsWorkflowClaims(claims), false);
});
