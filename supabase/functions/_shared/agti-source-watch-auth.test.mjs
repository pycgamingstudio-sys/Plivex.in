import test from "node:test";
import assert from "node:assert/strict";
import {
  AGTI_SOURCE_WATCH_OIDC_REF,
  AGTI_SOURCE_WATCH_OIDC_REPOSITORY,
  AGTI_SOURCE_WATCH_OIDC_WORKFLOW,
  isTrustedAgtiSourceWatchClaims
} from "./agti-source-watch-auth.mjs";

const trusted = {
  repository: AGTI_SOURCE_WATCH_OIDC_REPOSITORY,
  ref: AGTI_SOURCE_WATCH_OIDC_REF,
  workflow_ref: AGTI_SOURCE_WATCH_OIDC_WORKFLOW,
  event_name: "schedule"
};

test("accepts only the scheduled or manually dispatched main-branch AGTI workflow", () => {
  assert.equal(isTrustedAgtiSourceWatchClaims(trusted), true);
  assert.equal(isTrustedAgtiSourceWatchClaims({ ...trusted, event_name: "workflow_dispatch" }), true);
  assert.equal(isTrustedAgtiSourceWatchClaims({ ...trusted, event_name: "push" }), true);
});

test("rejects other repositories, refs, workflows and event types", () => {
  assert.equal(isTrustedAgtiSourceWatchClaims({ ...trusted, repository: "attacker/repo" }), false);
  assert.equal(isTrustedAgtiSourceWatchClaims({ ...trusted, ref: "refs/heads/feature" }), false);
  assert.equal(isTrustedAgtiSourceWatchClaims({ ...trusted, workflow_ref: "attacker.yml" }), false);
  assert.equal(isTrustedAgtiSourceWatchClaims({ ...trusted, event_name: "workflow_run" }), false);
  assert.equal(isTrustedAgtiSourceWatchClaims(null), false);
});
