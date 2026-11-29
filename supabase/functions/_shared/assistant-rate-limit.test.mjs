import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { buildNovaRateLimitKey, consumeNovaRequestQuota, NOVA_REQUEST_LIMITS } from "./assistant-rate-limit.mjs";

test("Nova rate-limit keys are deterministic, workspace-scoped and do not contain raw IDs", async () => {
  const first = await buildNovaRateLimitKey("workspace-a", "user-a", webcrypto);
  const repeat = await buildNovaRateLimitKey("workspace-a", "user-a", webcrypto);
  const otherWorkspace = await buildNovaRateLimitKey("workspace-b", "user-a", webcrypto);
  assert.equal(first, repeat);
  assert.notEqual(first, otherWorkspace);
  assert.match(first, /^nova:[a-f0-9]{64}$/);
  assert.equal(first.includes("workspace-a"), false);
  assert.equal(first.includes("user-a"), false);
});

test("Nova quota consumes hourly and burst windows through the server-only RPC", async () => {
  const calls = [];
  const admin = { async rpc(name, args) { calls.push({ name, args }); return { data: true, error: null }; } };
  const result = await consumeNovaRequestQuota(admin, { workspaceId: "workspace-a", userId: "user-a", cryptoApi: webcrypto });
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(calls.map((call) => call.args.p_window_seconds), [3600, 60]);
  assert.deepEqual(calls.map((call) => call.args.p_limit), [120, 15]);
  assert.ok(calls.every((call) => call.name === "global_consume_enterprise_rate_limit"));
  assert.notEqual(calls[0].args.p_key, calls[1].args.p_key);
});

test("Nova quota stops when either window is exhausted", async () => {
  const calls = [];
  const admin = { async rpc(name, args) { calls.push(args); return { data: calls.length === 1, error: null }; } };
  const result = await consumeNovaRequestQuota(admin, { workspaceId: "workspace-a", userId: "user-a", cryptoApi: webcrypto });
  assert.deepEqual(result, { ok: false, reason: "rate_limited", retryAfterSeconds: 60 });
  assert.equal(calls.length, 2);
});

test("Nova quota fails closed when its server-side limiter is unavailable", async () => {
  const result = await consumeNovaRequestQuota({ rpc: async () => ({ data: null, error: new Error("offline") }) }, {
    workspaceId: "workspace-a", userId: "user-a", cryptoApi: webcrypto,
  });
  assert.deepEqual(result, { ok: false, reason: "rate_limit_unavailable" });
  assert.deepEqual(await consumeNovaRequestQuota(null, { workspaceId: "workspace-a", userId: "user-a", cryptoApi: webcrypto }), {
    ok: false, reason: "rate_limit_unavailable",
  });
});

test("Nova quota policy stays within the database rate-limit RPC bounds", () => {
  for (const policy of Object.values(NOVA_REQUEST_LIMITS)) {
    assert.ok(policy.limit >= 1 && policy.limit <= 1000);
    assert.ok(policy.windowSeconds >= 1 && policy.windowSeconds <= 3600);
  }
});
