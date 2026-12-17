import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

const userId = "66666666-6666-4666-8666-666666666661";
let memberRole = "admin";
let rpcResult: Record<string, unknown> = {
  ok: true,
  duplicate: false,
  payment: { id: "payment-1", amount_minor: 2500, currency_code: "GBP" },
  invoice: { id: "77777777-7777-4777-8777-777777777771", status: "Pending", amount_paid_minor: 2500 },
};
let rpcCalls = 0;
let lastRpcArgs: Record<string, unknown> | null = null;

const originalFetch = globalThis.fetch;
const originalEnvGet = Deno.env.get;
const originalServe = Deno.serve;
let handler: ((req: Request) => Promise<Response>) | null = null;

Deno.env.get = (key: string) => ({
  SUPABASE_URL: "https://fixture.supabase.co",
  SUPABASE_ANON_KEY: "fixture-anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "fixture-service-key",
}[key] || "");

Deno.serve = ((callback: (req: Request) => Promise<Response>) => {
  handler = callback;
}) as typeof Deno.serve;

globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const request = input instanceof Request ? input : null;
  const url = new URL(request?.url || String(input));
  const method = String(init?.method || request?.method || "GET").toUpperCase();

  if (url.pathname.endsWith("/auth/v1/user")) {
    return Response.json({ id: userId, email: "payment-test@example.test" });
  }
  if (url.pathname === "/rest/v1/profiles") {
    return Response.json({ workspace_id: "workspace-payment-test", role: memberRole });
  }
  if (url.pathname === "/rest/v1/rpc/main_workspace_record_invoice_payment" && method === "POST") {
    const rawBody = init?.body ?? (request ? await request.clone().text() : "{}");
    lastRpcArgs = JSON.parse(String(rawBody));
    rpcCalls += 1;
    return Response.json(rpcResult);
  }
  return Response.json({ message: "unexpected fixture request", path: url.pathname }, { status: 404 });
};

const { handleRequest } = await import("./index.ts");

function request(body: Record<string, unknown>, authorization = "Bearer fixture-user-token") {
  return new Request("https://fixture.supabase.co/functions/v1/record-invoice-payment", {
    method: "POST",
    headers: { Authorization: authorization, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const validBody = {
  workspace_id: "workspace-payment-test",
  invoice_id: "77777777-7777-4777-8777-777777777771",
  amount_minor: 2500,
  currency_code: "GBP",
  payment_date: "2026-12-16",
  method: "bank_transfer",
  reference: "UTR-123",
  notes: "Part payment",
  idempotency_key: "88888888-8888-4888-8888-888888888881",
};

Deno.test("payment recording requires a valid bearer token", async () => {
  const response = await handleRequest(request(validBody, ""));
  assertEquals(response.status, 401);
  assertEquals((await response.json()).error, "AUTH_REQUIRED");
});

Deno.test("payment recording denies employee and read-only accountant roles before RPC", async () => {
  const before = rpcCalls;
  for (const role of ["employee", "accountant"]) {
    memberRole = role;
    const response = await handleRequest(request(validBody));
    assertEquals(response.status, 403);
    assertEquals((await response.json()).error, "PAYMENT_PERMISSION_REQUIRED");
  }
  assertEquals(rpcCalls, before);
  memberRole = "admin";
});

Deno.test("payment recording sends authenticated workspace identity to the idempotent RPC", async () => {
  rpcResult = {
    ok: true,
    duplicate: false,
    payment: { id: "payment-1", amount_minor: 2500, currency_code: "GBP" },
    invoice: { id: validBody.invoice_id, status: "Pending", amount_paid_minor: 2500 },
  };
  const response = await handleRequest(request(validBody));
  const body = await response.json();
  assertEquals(response.status, 200);
  assertEquals(body.ok, true);
  assertEquals(body.duplicate, false);
  assertEquals(lastRpcArgs?.p_user_id, userId);
  assertEquals(lastRpcArgs?.p_workspace_id, "workspace-payment-test");
  assertEquals(lastRpcArgs?.p_amount_minor, 2500);
  assertEquals(lastRpcArgs?.p_currency_code, "GBP");
});

Deno.test("payment recording preserves duplicate response from the RPC", async () => {
  rpcResult = { ok: true, duplicate: true, payment: { id: "payment-1" }, invoice: { id: validBody.invoice_id } };
  const response = await handleRequest(request(validBody));
  assertEquals(response.status, 200);
  assertEquals((await response.json()).duplicate, true);
});

Deno.test("payment recording maps overpayment and idempotency conflicts", async () => {
  rpcResult = { ok: false, reason: "overpayment", remaining_minor: 100 };
  const overpayment = await handleRequest(request(validBody));
  assertEquals(overpayment.status, 422);
  assertEquals((await overpayment.json()).error, "OVERPAYMENT");

  rpcResult = { ok: false, reason: "idempotency_conflict" };
  const conflict = await handleRequest(request(validBody));
  assertEquals(conflict.status, 409);
  assertEquals((await conflict.json()).error, "IDEMPOTENCY_CONFLICT");
});

Deno.test("payment recording rejects malformed amounts and workspace mismatch", async () => {
  const before = rpcCalls;
  const invalid = await handleRequest(request({ ...validBody, amount_minor: 0 }));
  assertEquals(invalid.status, 400);
  assertEquals((await invalid.json()).error, "INVALID_PAYMENT");

  const mismatch = await handleRequest(request({ ...validBody, workspace_id: "another-workspace" }));
  assertEquals(mismatch.status, 403);
  assertEquals((await mismatch.json()).error, "WORKSPACE_MISMATCH");
  assertEquals(rpcCalls, before);
});

Deno.test("payment recording restricts cross-origin requests to Plivex origins", async () => {
  const allowed = await handleRequest(new Request("https://fixture.supabase.co/functions/v1/record-invoice-payment", {
    method: "OPTIONS", headers: { Origin: "https://plivex.in" },
  }));
  assertEquals(allowed.headers.get("Access-Control-Allow-Origin"), "https://plivex.in");
  const denied = await handleRequest(new Request("https://fixture.supabase.co/functions/v1/record-invoice-payment", {
    method: "POST", headers: { Origin: "https://untrusted.example", "Content-Type": "application/json" },
    body: JSON.stringify(validBody),
  }));
  assertEquals(denied.status, 403);
  assertEquals((await denied.json()).error, "ORIGIN_NOT_ALLOWED");
});

Deno.test("payment recording handles OPTIONS preflight", async () => {
  const response = await handleRequest(new Request("https://fixture.supabase.co/functions/v1/record-invoice-payment", { method: "OPTIONS" }));
  assertEquals(response.status, 200);
});

Deno.test("payment recording fixture restores global fetch and environment", () => {
  globalThis.fetch = originalFetch;
  Deno.env.get = originalEnvGet;
  Deno.serve = originalServe;
});
