import test from "node:test";
import assert from "node:assert/strict";
import { OWNER_DIAGNOSTIC_PROTECTED_FUNCTIONS, runProtectedApiDiagnostics } from "./owner-controls-diagnostics.mjs";

test("scheduled API diagnostics probe exactly the six protected functions without customer credentials", async () => {
  const calls = [];
  const report = await runProtectedApiDiagnostics({
    supabaseUrl: "https://example.supabase.co/",
    anonKey: "public-anon-key",
    checkedAt: "2026-12-07T00:00:00.000Z",
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options });
      return new Response("unauthorized", { status: 401 });
    }
  });
  assert.equal(report.results.length, 6);
  assert.equal(report.results.every((item) => item.status === "passed" && item.responseClass === "gateway_auth_rejection"), true);
  assert.deepEqual(calls.map((item) => item.url), OWNER_DIAGNOSTIC_PROTECTED_FUNCTIONS.map((name) => `https://example.supabase.co/functions/v1/${name}`));
  assert.ok(calls.every(({ options }) => options.method === "POST" && options.headers.apikey === "public-anon-key" && !("Authorization" in options.headers)));
});

test("unexpected successful responses fail the unauthenticated boundary probe", async () => {
  const report = await runProtectedApiDiagnostics({
    supabaseUrl: "https://example.supabase.co",
    anonKey: "public-anon-key",
    fetchImpl: async () => new Response("unexpected", { status: 200 })
  });
  assert.equal(report.results.every((item) => item.status === "failed" && item.responseClass === "unexpected_response"), true);
});

test("network failures are recorded without leaking exception details", async () => {
  const report = await runProtectedApiDiagnostics({
    supabaseUrl: "https://example.supabase.co",
    anonKey: "public-anon-key",
    fetchImpl: async () => { throw new Error("private network detail"); }
  });
  assert.equal(report.results.every((item) => item.status === "failed" && item.httpStatus === 599), true);
  assert.equal(JSON.stringify(report).includes("private network detail"), false);
});

test("diagnostics require the public Supabase endpoint configuration", async () => {
  await assert.rejects(() => runProtectedApiDiagnostics({ supabaseUrl: "", anonKey: "key" }), /required/);
  await assert.rejects(() => runProtectedApiDiagnostics({ supabaseUrl: "https://example.supabase.co", anonKey: "" }), /required/);
});
