import test from "node:test";
import assert from "node:assert/strict";
import { ApiError, createApiTransport, toKebabCase } from "./transport.js";

function makeSupabase(token = "test-access-token") {
  return {
    auth: {
      async getSession() {
        return { data: { session: token ? { access_token: token } : null } };
      },
    },
  };
}

test("transport sends a normalized endpoint, JSON body, and current bearer token", async () => {
  let request;
  const transport = createApiTransport({
    supabase: makeSupabase(),
    apiBase: "https://api.plivex.in///",
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, status: 200, async json() { return { ok: true }; } };
    },
  });

  const result = await transport.callEndpoint("getWorkspaceTeam", { workspaceId: "w-1" });

  assert.deepEqual(result, { ok: true });
  assert.equal(request.url, "https://api.plivex.in/api/public/get-workspace-team");
  assert.equal(request.options.method, "POST");
  assert.equal(request.options.headers.Authorization, "Bearer test-access-token");
  assert.deepEqual(JSON.parse(request.options.body), { workspaceId: "w-1" });
});

test("transport omits authorization when there is no active session", async () => {
  let request;
  const transport = createApiTransport({
    supabase: makeSupabase(null),
    fetchImpl: async (_url, options) => {
      request = options;
      return { ok: true, status: 200, async json() { return {}; } };
    },
  });

  await transport.callEndpoint("publicStatus");
  assert.equal("Authorization" in request.headers, false);
});

test("transport normalizes network failures with the operation name", async () => {
  const transport = createApiTransport({
    supabase: makeSupabase(),
    fetchImpl: async () => { throw new Error("socket details must not leak"); },
  });

  await assert.rejects(
    transport.callEndpoint("saveInvoice"),
    (error) => error instanceof ApiError
      && error.status === 0
      && error.operation === "saveInvoice"
      && !error.message.includes("socket details"),
  );
});

test("transport preserves server status, request ID, and plan-lock notification", async () => {
  const notifications = [];
  const transport = createApiTransport({
    supabase: makeSupabase(),
    onPlanError: (message) => notifications.push(message),
    fetchImpl: async () => ({
      ok: false,
      status: 403,
      async json() {
        return {
          error: "PLAN_FEATURE_LOCKED|multi_currency",
          operation: "saveInvoice",
          requestId: "req-123",
        };
      },
    }),
  });

  await assert.rejects(
    transport.callEndpoint("saveInvoice"),
    (error) => error instanceof ApiError
      && error.status === 403
      && error.operation === "saveInvoice"
      && error.requestId === "req-123",
  );
  assert.deepEqual(notifications, ["PLAN_FEATURE_LOCKED|multi_currency"]);
});

test("transport tolerates an empty successful response body", async () => {
  const transport = createApiTransport({
    supabase: makeSupabase(),
    fetchImpl: async () => ({ ok: true, status: 204, async json() { throw new Error("empty"); } }),
  });

  assert.deepEqual(await transport.callEndpoint("ping"), {});
});

test("transport validates required dependencies at construction", () => {
  assert.throws(() => createApiTransport({}), /Supabase client/);
  assert.throws(
    () => createApiTransport({ supabase: makeSupabase(), fetchImpl: null }),
    /fetch implementation/,
  );
});


test("shared function-name normalizer converts camelCase Edge Function names", () => {
  assert.equal(toKebabCase("ensureOwnerRole"), "ensure-owner-role");
  assert.equal(toKebabCase("getWorkspaceTeam"), "get-workspace-team");
  assert.equal(toKebabCase("saveInvoice"), "save-invoice");
  assert.equal(toKebabCase("already-kebab-case"), "already-kebab-case");
});
