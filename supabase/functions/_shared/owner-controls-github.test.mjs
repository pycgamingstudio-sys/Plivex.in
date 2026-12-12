import test from "node:test";
import assert from "node:assert/strict";
import { summarizeGitHubDeploymentEvidence } from "./owner-controls-github.mjs";

const sha = "a".repeat(40);
const commit = { sha };
const workflowRuns = (overrides = {}) => [
  { name: "CI", head_branch: "main", head_sha: sha, status: "completed", conclusion: "success", created_at: "2026-12-07T01:00:00Z", ...overrides.ci },
  { name: "CodeQL Security Analysis", head_branch: "main", head_sha: sha, status: "completed", conclusion: "success", created_at: "2026-12-07T01:01:00Z", ...overrides.codeql },
  { name: "Deploy Plivex to Cloudflare Worker", head_branch: "main", head_sha: sha, status: "completed", conclusion: "success", created_at: "2026-12-07T01:02:00Z", ...overrides.deploy }
];

test("deployment center verifies only CI, CodeQL and deployment for the exact main SHA", () => {
  const result = summarizeGitHubDeploymentEvidence({ commit, workflowRuns: workflowRuns(), checkedAt: "2026-12-07T01:03:00Z" });
  assert.equal(result.status, "Verified healthy");
  assert.equal(result.mainSha, sha);
  assert.equal(result.workflows.length, 3);
});

test("a failed required workflow fails deployment health", () => {
  const result = summarizeGitHubDeploymentEvidence({
    commit, workflowRuns: workflowRuns({ deploy: { conclusion: "failure" } })
  });
  assert.equal(result.status, "Failed");
});

test("successful checks from an older commit cannot mark current main healthy", () => {
  const result = summarizeGitHubDeploymentEvidence({
    commit, workflowRuns: workflowRuns({ ci: { head_sha: "b".repeat(40) } })
  });
  assert.equal(result.status, "Degraded");
  assert.match(result.summary, /not verified against current main commit/);
});

test("a failure from an older SHA is stale evidence, not a current deployment failure", () => {
  const result = summarizeGitHubDeploymentEvidence({
    commit, workflowRuns: workflowRuns({ deploy: { head_sha: "b".repeat(40), conclusion: "failure" } })
  });
  assert.equal(result.status, "Degraded");
});

test("missing or running workflows remain degraded, never healthy", () => {
  const missing = summarizeGitHubDeploymentEvidence({ commit, workflowRuns: workflowRuns().slice(0, 2) });
  assert.equal(missing.status, "Degraded");
  const running = summarizeGitHubDeploymentEvidence({
    commit, workflowRuns: workflowRuns({ deploy: { status: "in_progress", conclusion: null } })
  });
  assert.equal(running.status, "Degraded");
});

test("malformed GitHub API responses are unavailable", () => {
  assert.equal(summarizeGitHubDeploymentEvidence({ commit: {}, workflowRuns: [] }).status, "Unavailable");
  assert.equal(summarizeGitHubDeploymentEvidence({ commit, workflowRuns: null }).status, "Unavailable");
});
