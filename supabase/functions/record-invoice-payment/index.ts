import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const ORIGINS = new Set(["https://plivex.in", "https://www.plivex.in", "https://plivex.netlify.app"]);
const allowedOrigin = (origin: string | null) => !origin || ORIGINS.has(origin)
  || /^https:\/\/(?:[a-z0-9-]+\.)?[a-z0-9-]+\.(?:pages|workers)\.dev$/.test(origin);
const corsHeaders = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && allowedOrigin(origin) ? origin : "https://plivex.in",
  "Vary": "Origin",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isValidDate = (value: string) => DATE_RE.test(value) && !Number.isNaN(Date.parse(value)) && new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;
const json = (status: number, body: Record<string, unknown>, origin: string | null = null) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

function errorStatus(code: string) {
  if (["AUTH_REQUIRED", "AUTH_INVALID"].includes(code)) return 401;
  if (["WORKSPACE_ACCESS_UNAVAILABLE"].includes(code)) return 503;
  if (["WORKSPACE_MEMBERSHIP_REQUIRED", "PAYMENT_PERMISSION_REQUIRED", "WORKSPACE_MISMATCH"].includes(code)) return 403;
  if (code === "INVOICE_NOT_FOUND") return 404;
  if (["INVOICE_NOT_PAYABLE", "IDEMPOTENCY_CONFLICT"].includes(code)) return 409;
  if (["INVALID_CURRENCY", "INVALID_PAYMENT_DATE", "OVERPAYMENT", "INVALID_INVOICE_AMOUNT"].includes(code)) return 422;
  if (code === "INVALID_PAYMENT") return 400;
  return 500;
}

async function authenticate(req: Request, body: Record<string, unknown>) {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_ANON_PUBLIC_KEY") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const authorization = req.headers.get("Authorization") || "";
  if (!/^Bearer\s+\S+$/i.test(authorization)) throw new Error("AUTH_REQUIRED");
  if (!url || !anonKey || !serviceKey) throw new Error("WORKSPACE_ACCESS_UNAVAILABLE");

  const authClient = createClient(url, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser();
  if (authError || !authData?.user?.id) throw new Error("AUTH_INVALID");

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("workspace_id,role")
    .eq("id", authData.user.id)
    .maybeSingle();
  if (profileError) throw new Error("WORKSPACE_ACCESS_UNAVAILABLE");

  const workspaceId = String(profile?.workspace_id || "").trim();
  if (!workspaceId) throw new Error("WORKSPACE_MEMBERSHIP_REQUIRED");
  if (body.workspace_id !== undefined && String(body.workspace_id) !== workspaceId) {
    throw new Error("WORKSPACE_MISMATCH");
  }

  const role = String(profile?.role || "");
  if (!["admin", "manager"].includes(role)) {
    throw new Error("PAYMENT_PERMISSION_REQUIRED");
  }
  return { admin, user: authData.user, workspaceId };
}

export async function handleRequest(req: Request) {
  const origin = req.headers.get("origin");
  if (!allowedOrigin(origin)) return json(403, { ok: false, error: "ORIGIN_NOT_ALLOWED" }, origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return json(405, { ok: false, error: "METHOD_NOT_ALLOWED" }, origin);

  let body: Record<string, unknown>;
  try {
    const value = await req.json();
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return json(400, { ok: false, error: "INVALID_PAYMENT" }, origin);
    }
    body = value as Record<string, unknown>;
  } catch {
    return json(400, { ok: false, error: "INVALID_PAYMENT" }, origin);
  }

  const invoiceId = String(body.invoice_id || "");
  const amountMinor = Number(body.amount_minor);
  const currencyCode = String(body.currency_code || "").trim().toUpperCase();
  const paymentDate = String(body.payment_date || "");
  const method = String(body.method || "").trim();
  const reference = String(body.reference || "").trim();
  const notes = String(body.notes || "").trim();
  const idempotencyKey = String(body.idempotency_key || "");

  if (!UUID_RE.test(invoiceId) || !Number.isSafeInteger(amountMinor) || amountMinor <= 0
    || amountMinor > 9000000000000000 || !/^[A-Z]{3}$/.test(currencyCode)
    || !isValidDate(paymentDate)
    || !method || method.length > 80 || reference.length > 160
    || notes.length > 1000 || !UUID_RE.test(idempotencyKey)) {
    return json(400, { ok: false, error: "INVALID_PAYMENT" }, origin);
  }

  try {
    const { admin, user, workspaceId } = await authenticate(req, body);
    const { data, error } = await admin.rpc("main_workspace_record_invoice_payment", {
      p_user_id: user.id,
      p_workspace_id: workspaceId,
      p_invoice_id: invoiceId,
      p_amount_minor: amountMinor,
      p_currency_code: currencyCode,
      p_payment_date: paymentDate,
      p_method: method,
      p_reference: reference || null,
      p_notes: notes || null,
      p_idempotency_key: idempotencyKey,
    });
    if (error) throw new Error("PAYMENT_RECORDING_FAILED");
    if (!data || data.ok !== true) {
      const reason = String(data?.reason || "PAYMENT_RECORDING_FAILED").toUpperCase();
      const code = ({
        ACCESS_DENIED: "WORKSPACE_MEMBERSHIP_REQUIRED",
        FORBIDDEN: "PAYMENT_PERMISSION_REQUIRED",
        INVOICE_NOT_FOUND: "INVOICE_NOT_FOUND",
        INVOICE_NOT_PAYABLE: "INVOICE_NOT_PAYABLE",
        INVALID_CURRENCY: "INVALID_CURRENCY",
        INVALID_PAYMENT_DATE: "INVALID_PAYMENT_DATE",
        OVERPAYMENT: "OVERPAYMENT",
        INVALID_INVOICE_AMOUNT: "INVALID_INVOICE_AMOUNT",
        IDEMPOTENCY_CONFLICT: "IDEMPOTENCY_CONFLICT",
        INVALID_PAYMENT: "INVALID_PAYMENT",
      } as Record<string, string>)[reason] || "PAYMENT_RECORDING_FAILED";
      return json(errorStatus(code), { ok: false, error: code, details: data }, origin);
    }
    return json(200, data as Record<string, unknown>, origin);
  } catch (error) {
    const code = error instanceof Error ? error.message : "PAYMENT_RECORDING_FAILED";
    return json(errorStatus(code), { ok: false, error: code }, origin);
  }
}

Deno.serve(handleRequest);
