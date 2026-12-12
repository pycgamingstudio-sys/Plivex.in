import test from "node:test";
import assert from "node:assert/strict";
import {
  scanPublicAvailability,
  UNVERIFIED_AREAS
} from "./owner-health-scan.mjs";

test("public scan marks successful HTML pages as passed and follows redirects", async () => {
  let redirectMode;
  const report = await scanPublicAvailability({
    origin: "https://example.test",
    paths: ["/"],
    checkedAt: "2026-12-05T00:00:00.000Z",
    fetchImpl: async (_url, options) => {
      redirectMode = options.redirect;
      return new Response("<html></html>", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" }
      });
    }
  });

  assert.equal(report.results.length, 1);
  assert.equal(report.results[0].status, "passed");
  assert.equal(report.results[0].httpStatus, 200);
  assert.equal(report.scope, "public HTTP availability only");
  assert.equal(redirectMode, "follow");
});

test("public scan marks HTTP errors and non-HTML responses as failed", async () => {
  const responses = [
    new Response("unavailable", { status: 503 }),
    new Response("not html", {
      status: 200,
      headers: { "content-type": "application/json" }
    })
  ];
  const report = await scanPublicAvailability({
    origin: "https://example.test",
    paths: ["/down", "/wrong-content-type"],
    fetchImpl: async () => responses.shift()
  });

  assert.deepEqual(report.results.map((item) => item.status), ["failed", "failed"]);
});

test("network errors are reported without leaking exception details", async () => {
  const report = await scanPublicAvailability({
    origin: "https://example.test",
    paths: ["/timeout"],
    fetchImpl: async () => { throw new Error("private network detail"); }
  });

  assert.equal(report.results[0].status, "failed");
  assert.equal(report.results[0].reason, "network_or_timeout");
  assert.equal(JSON.stringify(report).includes("private network detail"), false);
});

test("scan explicitly lists workflows it does not verify", () => {
  assert.ok(UNVERIFIED_AREAS.includes("authenticated workflows"));
  assert.ok(UNVERIFIED_AREAS.includes("invoice correctness"));
  assert.ok(UNVERIFIED_AREAS.includes("tenant isolation"));
});
