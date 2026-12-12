import test from "node:test";
import assert from "node:assert/strict";
import { runOwnerPublicAvailabilityScan } from "./publicAvailability.js";

test("owner public scan records a successful HTML response", async () => {
  const report = await runOwnerPublicAvailabilityScan({
    origin: "https://plivex.test",
    paths: ["/"],
    checkedAt: "2026-12-05T00:00:00.000Z",
    fetchImpl: async () => new Response("<html/>", {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" }
    })
  });
  assert.equal(report.results[0].status, "passed");
  assert.equal(report.scope, "browser-triggered public HTTP availability only");
});

test("owner public scan rejects HTTP errors and non-HTML content", async () => {
  const responses = [
    new Response("error", { status: 503 }),
    new Response("{}", { status: 200, headers: { "content-type": "application/json" } })
  ];
  const report = await runOwnerPublicAvailabilityScan({
    origin: "https://plivex.test",
    paths: ["/bad-status", "/wrong-type"],
    fetchImpl: async () => responses.shift()
  });
  assert.deepEqual(report.results.map((item) => item.status), ["failed", "failed"]);
});

test("owner public scan hides transport exception details", async () => {
  const report = await runOwnerPublicAvailabilityScan({
    origin: "https://plivex.test",
    paths: ["/network-error"],
    fetchImpl: async () => { throw new Error("sensitive request details"); }
  });
  assert.equal(report.results[0].reason, "network_or_timeout");
  assert.equal(JSON.stringify(report).includes("sensitive request details"), false);
});

test("owner public scan requires an explicit origin", async () => {
  await assert.rejects(
    () => runOwnerPublicAvailabilityScan({ paths: [] }),
    /scan origin is required/
  );
});
