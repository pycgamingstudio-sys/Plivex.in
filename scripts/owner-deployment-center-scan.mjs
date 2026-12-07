import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const WORKFLOWS = Object.freeze([
  { name: "CI", freshnessMinutes: null, requiredMainSha: true },
  { name: "CodeQL Security Analysis", freshnessMinutes: null, requiredMainSha: true },
  { name: "Deploy Plivex to Cloudflare Worker", freshnessMinutes: null, requiredMainSha: true },
  { name: "Owner health scan", freshnessMinutes: 20, requiredMainSha: false },
  { name: "Owner browser rendering scan", freshnessMinutes: 120, requiredMainSha: false },
  { name: "Owner seven-country tax and currency regression", freshnessMinutes: 1560, requiredMainSha: false },
  { name: "AGTI official tax source watch", freshnessMinutes: 1560, requiredMainSha: false }
]);

async function getJson(url, headers, fetcher = fetch) {
  const response = await fetcher(url, { headers });
  if (!response.ok) throw new Error(`Read-only monitor request failed: HTTP ${response.status}`);
  return response.json();
}

function workflowStatus(run, freshnessMinutes, now) {
  if (!run) return "Not configured";
  if (run.status !== "completed") return "Degraded";
  if (run.conclusion !== "success") return "Failed";
  if (freshnessMinutes !== null && now - Date.parse(run.updated_at) > freshnessMinutes * 60_000) return "Stale";
  return "Verified healthy";
}

export async function collectDeploymentReport({
  repository = process.env.GITHUB_REPOSITORY || "pycgamingstudio-sys/Plivex.in",
  githubToken = process.env.GITHUB_TOKEN,
  cloudflareToken = process.env.CLOUDFLARE_API_TOKEN,
  cloudflareAccountId = process.env.CLOUDFLARE_ACCOUNT_ID,
  workerName = "plivex-in",
  now = Date.now(),
  fetcher = fetch
} = {}) {
  if (!githubToken || !cloudflareToken || !cloudflareAccountId) {
    throw new Error("Deployment monitor credentials are not configured.");
  }
  const githubHeaders = {
    authorization: `Bearer ${githubToken}`,
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28"
  };
  const cloudflareHeaders = {
    authorization: `Bearer ${cloudflareToken}`,
    accept: "application/json"
  };
  const githubBase = `https://api.github.com/repos/${repository}`;
  const [commit, workflowList] = await Promise.all([
    getJson(`${githubBase}/commits/main`, githubHeaders, fetcher),
    getJson(`${githubBase}/actions/workflows?per_page=100`, githubHeaders, fetcher)
  ]);
  const mainSha = commit.sha;
  const workflowResults = [];
  for (const expected of WORKFLOWS) {
    const workflow = (workflowList.workflows || []).find((item) => item.name === expected.name);
    if (!workflow) {
      workflowResults.push({
        name: expected.name, status: "Not configured", conclusion: null,
        headSha: null, runId: null, runUrl: null, createdAt: null, updatedAt: null,
        requiredMainSha: expected.requiredMainSha
      });
      continue;
    }
    const runs = await getJson(`${githubBase}/actions/workflows/${workflow.id}/runs?branch=main&per_page=1`, githubHeaders, fetcher);
    const run = runs.workflow_runs?.[0] || null;
    let status = workflowStatus(run, expected.freshnessMinutes, now);
    if (run && expected.requiredMainSha && run.head_sha !== mainSha && status === "Verified healthy") status = "Degraded";
    workflowResults.push({
      name: expected.name, status, conclusion: run?.conclusion || null,
      headSha: run?.head_sha || null, runId: run?.id || null,
      runUrl: run?.html_url || null, createdAt: run?.created_at || null,
      updatedAt: run?.updated_at || null, requiredMainSha: expected.requiredMainSha
    });
  }

  const deployments = await getJson(
    `https://api.cloudflare.com/client/v4/accounts/${cloudflareAccountId}/workers/scripts/${workerName}/deployments?per_page=1`,
    cloudflareHeaders, fetcher
  );
  const deployment = deployments.result?.deployments?.[0] || null;
  const activeVersions = deployment?.versions || [];
  const trafficPercentage = activeVersions.reduce((sum, item) => sum + Number(item.percentage || 0), 0);
  const activeVersion = activeVersions.length === 1 && Number(activeVersions[0].percentage) === 100
    ? activeVersions[0] : null;
  let versionDetails = null;
  if (activeVersion?.version_id) {
    const versionResponse = await getJson(
      `https://api.cloudflare.com/client/v4/accounts/${cloudflareAccountId}/workers/scripts/${workerName}/versions/${activeVersion.version_id}`,
      cloudflareHeaders, fetcher
    );
    versionDetails = versionResponse.result || null;
  }
  const cloudflareStatus = !deployment ? "Failed"
    : activeVersion ? "Verified healthy" : "Degraded";

  let liveHttpStatus = 599;
  let liveDurationMs = 0;
  const liveStarted = now;
  try {
    const liveResponse = await fetcher("https://plivex.in", { method: "GET", redirect: "follow" });
    liveHttpStatus = liveResponse.status;
    liveDurationMs = Math.max(0, Date.now() - liveStarted);
  } catch {
    liveHttpStatus = 599;
    liveDurationMs = Math.max(0, Date.now() - liveStarted);
  }
  const liveStatus = liveHttpStatus >= 200 && liveHttpStatus < 400 ? "Verified healthy" : "Failed";

  const failedWorkflows = workflowResults.filter((item) => item.status === "Failed").length;
  const staleWorkflows = workflowResults.filter((item) => ["Stale","Not configured","Degraded"].includes(item.status)).length;
  const mainShaWorkflow = workflowResults.find((item) => item.name === "Deploy Plivex to Cloudflare Worker");
  const deploymentRunStartedAt = mainShaWorkflow?.createdAt ? Date.parse(mainShaWorkflow.createdAt) : NaN;
  const deploymentCreatedAt = deployment?.created_on ? Date.parse(deployment.created_on) : NaN;
  const deploymentAfterRunStarted = Number.isFinite(deploymentRunStartedAt)
    && Number.isFinite(deploymentCreatedAt) && deploymentCreatedAt >= deploymentRunStartedAt;
  const failed = failedWorkflows > 0 || cloudflareStatus === "Failed" || liveStatus === "Failed";
  const degraded = staleWorkflows > 0 || cloudflareStatus !== "Verified healthy"
    || liveStatus !== "Verified healthy" || !deploymentAfterRunStarted;
  const status = failed ? "Failed" : degraded ? "Degraded" : "Verified healthy";

  return {
    checkedAt: new Date(now).toISOString(),
    scope: "GitHub and Cloudflare deployment center",
    status,
    mainSha,
    workflowResults,
    cloudflare: {
      status: cloudflareStatus,
      workerName,
      deploymentId: deployment?.id || null,
      deploymentCreatedAt: deployment?.created_on || null,
      source: deployment?.source || null,
      strategy: deployment?.strategy || null,
      activeVersionId: activeVersion?.version_id || null,
      activeVersionNumber: versionDetails?.number ?? null,
      activeVersionCreatedAt: versionDetails?.metadata?.created_on || null,
      trafficPercentage,
      activeVersionCount: activeVersions.length,
      deploymentAfterRunStarted
    },
    live: { status: liveStatus, httpStatus: liveHttpStatus, durationMs: liveDurationMs },
    summary: {
      workflowsTotal: workflowResults.length,
      healthyWorkflows: workflowResults.filter((item) => item.status === "Verified healthy").length,
      failedWorkflows, staleOrPendingWorkflows: staleWorkflows,
      mainSha, deployWorkflowSha: mainShaWorkflow?.headSha || null,
      cloudflareVersionNumber: versionDetails?.number ?? null,
      cloudflareTrafficPercentage: trafficPercentage,
      liveHttpStatus
    },
    limitation: "Cloudflare's version metadata does not expose a source Git SHA. The GitHub deploy workflow SHA and Cloudflare active version are reported separately; their timestamps are compared, not represented as a cryptographic commit-to-version binding."
  };
}

export async function writeDeploymentReport(report, outputDirectory = "health-reports") {
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(resolve(outputDirectory, "deployment-center.json"), JSON.stringify(report, null, 2));
}

const direct = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (direct) {
  const report = await collectDeploymentReport();
  await writeDeploymentReport(report);
  console.log(JSON.stringify({ checkedAt: report.checkedAt, status: report.status, summary: report.summary }));
  if (report.status === "Failed") process.exitCode = 1;
}
