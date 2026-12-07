const REQUIRED_WORKFLOWS = Object.freeze([
  ["CI", "CI"],
  ["CodeQL Security Analysis", "CodeQL"],
  ["Deploy Plivex to Cloudflare Worker", "Cloudflare deployment"]
]);

function validSha(value) {
  return typeof value === "string" && /^[0-9a-f]{40}$/i.test(value);
}

/**
 * @param {{
 *   commit?: { sha?: string },
 *   workflowRuns?: Array<{
 *     name?: string, head_branch?: string, head_sha?: string, status?: string,
 *     conclusion?: string | null, created_at?: string, html_url?: string
 *   }>,
 *   checkedAt?: string
 * }} [input]
 */
export function summarizeGitHubDeploymentEvidence({ commit, workflowRuns, checkedAt = new Date().toISOString() } = {}) {
  if (!validSha(commit?.sha) || !Array.isArray(workflowRuns)) {
    return { status: "Unavailable", checkedAt, summary: "GitHub deployment evidence is unavailable or incomplete." };
  }

  const mainRuns = workflowRuns.filter((run) => run && run.head_branch === "main" && typeof run.name === "string");
  const workflows = REQUIRED_WORKFLOWS.map(([name, label]) => {
    const run = mainRuns
      .filter((item) => item.name === name)
      .sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0))[0];
    if (!run) return { name, label, status: "missing", conclusion: null, headSha: null, url: null };
    return {
      name,
      label,
      status: run.status || "unknown",
      conclusion: run.conclusion || null,
      headSha: validSha(run.head_sha) ? run.head_sha : null,
      url: typeof run.html_url === "string" ? run.html_url : null
    };
  });

  const missing = workflows.filter((item) => item.status === "missing");
  const failed = workflows.filter((item) => item.headSha === commit.sha && item.status === "completed" && item.conclusion !== "success");
  const outdated = workflows.filter((item) => item.headSha !== commit.sha);
  const pending = workflows.filter((item) => item.status !== "completed");

  let status = "Verified healthy";
  if (failed.length) status = "Failed";
  else if (missing.length || outdated.length || pending.length) status = "Degraded";

  const shortSha = commit.sha.slice(0, 7);
  const details = workflows.map((item) => {
    if (item.status === "missing") return `${item.label}: no run found`;
    if (item.headSha !== commit.sha) return `${item.label}: not verified against current main commit`;
    if (item.status !== "completed") return `${item.label}: ${item.status}`;
    return `${item.label}: ${item.conclusion || "unknown"}`;
  });
  const summary = status === "Verified healthy"
    ? `Main commit ${shortSha}: CI, CodeQL and Cloudflare deployment all completed successfully for this exact commit.`
    : `Main commit ${shortSha}: ${details.join("; ")}. A green state requires all three checks to succeed on the current main commit.`;

  return { status, checkedAt, mainSha: commit.sha, workflows, summary };
}
