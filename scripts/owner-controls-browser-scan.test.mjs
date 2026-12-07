import test from "node:test";
import assert from "node:assert/strict";
import { scanPublicBrowser, BROWSER_SCAN_PATHS, BROWSER_SCAN_VIEWPORTS } from "./owner-controls-browser-scan.mjs";

test("browser scanner covers the approved public routes at desktop and mobile sizes", async () => {
  const pages = [];
  const chromium = {
    async launch() {
      return {
        async newPage({ viewport }) {
          const page = {
            errors: [],
            on(event, callback) { if (event === "pageerror") this.onError = callback; },
            async goto(url) { pages.push({ url, viewport }); return { status: () => 200 }; },
            locator() { return { waitFor: async () => {}, isVisible: async () => true }; },
            title: async () => "Plivex",
            evaluate: async () => false,
            close: async () => {}
          };
          return page;
        },
        close: async () => {}
      };
    }
  };
  const report = await scanPublicBrowser({ chromium, checkedAt: "2026-12-07T00:00:00.000Z" });
  assert.equal(report.scope, "public browser rendering and asset checks");
  assert.equal(report.results.length, BROWSER_SCAN_PATHS.length * BROWSER_SCAN_VIEWPORTS.length);
  assert.equal(pages.length, 18);
  assert.ok(report.results.every((item) => item.status === "passed"));
  assert.deepEqual(new Set(report.results.map((item) => item.viewport)), new Set(["desktop", "mobile"]));
});

test("browser scanner rejects an incomplete or altered route inventory", async () => {
  await assert.rejects(() => scanPublicBrowser({
    chromium: { launch: async () => { throw new Error("should not launch"); } },
    paths: ["/"]
  }), /approved public route inventory/);
});
