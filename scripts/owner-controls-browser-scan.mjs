import { performance } from "node:perf_hooks";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const BROWSER_SCAN_ORIGIN = "https://plivex.in";
export const BROWSER_SCAN_PATHS = Object.freeze([
  "/", "/pricing", "/features", "/about", "/login", "/register",
  "/privacy-policy", "/terms-of-service", "/contact-us"
]);
export const BROWSER_SCAN_VIEWPORTS = Object.freeze([
  { name: "desktop", width: 1365, height: 900 },
  { name: "mobile", width: 390, height: 844 }
]);

export async function scanPublicBrowser({ chromium, origin = BROWSER_SCAN_ORIGIN, paths = BROWSER_SCAN_PATHS, viewports = BROWSER_SCAN_VIEWPORTS, checkedAt = new Date().toISOString() } = {}) {
  if (!chromium?.launch) throw new Error("Playwright Chromium is required for the browser scan.");
  if (paths.length !== BROWSER_SCAN_PATHS.length || BROWSER_SCAN_PATHS.some((path) => !paths.includes(path))) {
    throw new Error("Browser scan route set does not match the approved public route inventory.");
  }
  const browser = await chromium.launch({ headless: true });
  const results = [];
  try {
    for (const viewport of viewports) {
      for (const path of paths) {
        const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height }, deviceScaleFactor: 1 });
        let pageErrors = 0;
        let failedAssets = 0;
        page.on("pageerror", () => { pageErrors += 1; });
        page.on("response", (response) => {
          const type = response.request().resourceType();
          let sameOrigin = false;
          try { sameOrigin = new URL(response.url()).origin === new URL(origin).origin; } catch { /* ignore malformed resource URLs */ }
          if (sameOrigin && ["script", "stylesheet", "image", "font"].includes(type) && response.status() >= 400) failedAssets += 1;
        });
        const started = performance.now();
        let httpStatus = 599;
        let titlePresent = false;
        let bodyVisible = false;
        let horizontalOverflow = false;
        let reason = null;
        try {
          const response = await page.goto(new URL(path, origin).toString(), { waitUntil: "networkidle", timeout: 25000 });
          httpStatus = response?.status() ?? 599;
          await page.locator("body").waitFor({ state: "visible", timeout: 5000 });
          bodyVisible = await page.locator("body").isVisible();
          titlePresent = (await page.title()).trim().length > 0;
          horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2);
        } catch {
          reason = "navigation_or_render_timeout";
        }
        const durationMs = Math.min(60000, Math.max(0, Math.round(performance.now() - started)));
        const passed = httpStatus >= 200 && httpStatus < 400 && bodyVisible && titlePresent
          && pageErrors === 0 && failedAssets === 0 && !horizontalOverflow && reason === null;
        results.push({
          path, viewport: viewport.name, status: passed ? "passed" : "failed",
          httpStatus, durationMs, titlePresent, bodyVisible, pageErrors,
          failedAssets, horizontalOverflow, reason
        });
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
  return {
    checkedAt,
    scope: "public browser rendering and asset checks",
    browser: "chromium",
    results
  };
}

export async function writeBrowserReport(report, outputDirectory = "health-reports") {
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(resolve(outputDirectory, "browser.json"), JSON.stringify(report, null, 2));
}

const isDirectExecution = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isDirectExecution) {
  const { chromium } = await import("playwright");
  const report = await scanPublicBrowser({ chromium });
  await writeBrowserReport(report);
  console.log(JSON.stringify({
    checkedAt: report.checkedAt,
    total: report.results.length,
    passed: report.results.filter((item) => item.status === "passed").length,
    failed: report.results.filter((item) => item.status === "failed").length
  }));
  if (report.results.some((item) => item.status === "failed")) process.exitCode = 1;
}
