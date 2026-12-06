import { performance } from "node:perf_hooks";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const DEFAULT_ORIGIN = "https://plivex.in";
export const DEFAULT_PATHS = [
  "/", "/pricing", "/features", "/about", "/login", "/register",
  "/privacy-policy", "/terms-of-service", "/contact-us"
];
export const UNVERIFIED_AREAS = [
  "browser rendering", "buttons", "authenticated workflows",
  "invoice correctness", "payments", "tenant isolation"
];

export async function scanPublicAvailability({
  fetchImpl = fetch,
  origin = DEFAULT_ORIGIN,
  paths = DEFAULT_PATHS,
  timeoutMs = 15000,
  checkedAt = new Date().toISOString()
} = {}) {
  const results = await Promise.all(paths.map(async (path) => {
    const start = performance.now();
    try {
      const response = await fetchImpl(new URL(path, origin), {
        signal: AbortSignal.timeout(timeoutMs),
        // Follow canonical-host and trailing-slash redirects, then verify
        // the final response instead of incorrectly flagging every 301/308.
        redirect: "follow"
      });
      const contentType = response.headers.get("content-type") || "";
      const ok = response.ok && contentType.includes("text/html");
      return {
        path,
        status: ok ? "passed" : "failed",
        httpStatus: response.status,
        durationMs: Math.round(performance.now() - start)
      };
    } catch {
      return {
        path,
        status: "failed",
        reason: "network_or_timeout",
        durationMs: Math.round(performance.now() - start)
      };
    }
  }));

  return {
    checkedAt,
    scope: "public HTTP availability only",
    results,
    unverified: UNVERIFIED_AREAS
  };
}

export async function writeHealthReport(report, outputDirectory = "health-reports") {
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(
    resolve(outputDirectory, "public.json"),
    JSON.stringify(report, null, 2)
  );
}

const isDirectExecution = process.argv[1]
  && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isDirectExecution) {
  const report = await scanPublicAvailability();
  await writeHealthReport(report);
  console.log(JSON.stringify(report));
  // A route failure is health evidence, not a scanner execution failure.
  // Persist the report so Controls can record the failed checks and incidents.
}
