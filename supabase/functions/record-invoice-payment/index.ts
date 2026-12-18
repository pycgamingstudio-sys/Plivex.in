import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const ORIGINS = new Set(["https://plivex.in","https://www.plivex.in","https://plivex.netlify.app"]);
const allowed = (origin: string | null) => !origin || ORIGINS.has(origin) || /^https:\/\/(?:[a-z0-9-]+\.)?[a-z0-9-]+\.(?:pages|workers)\.dev$/.test(origin);
const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && allowed(origin) ? origin : "https://plivex.in",
  "Vary": "Origin",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
});
const json = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json", "Cache-Control": "no-store" } });

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (!allowed(origin)) return json({ error: "Origin not allowed" }, 403, origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, origin);
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "Please sign in." }, 401, origin);
  const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !anon) return json({ error: "Payment service is not configured." }, 503, origin);

  try {
    const db = createClient(url, anon, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await db.auth.getUser();
    if (authError || !user) return json({ error: "Your session expired. Please sign in again." }, 401, origin);
    const { data: profile, error: profileError } = await db.from("profiles")
      .select("workspace_id,role,country_code").eq("id", user.id).maybeSingle();
    if (profileError || !profile?.workspace_id) return json({ error: "Workspace not found." }, 403, origin);
    if (!["admin","manager","accountant"].includes(String(profile.role || ""))) {
      return json({ error: "You do not have permission to record invoice payments." }, 403, origin);
    }

    const body = await req.json().catch(() => ({}));
    const invoiceId = body?.invoiceId;
    const idempotencyKey = body?.idempotencyKey;
    if (typeof invoiceId !== "string" || !/^[0-9a-f-]{36}$/i.test(invoiceId)
      || typeof idempotencyKey !== "string" || !/^[0-9a-f-]{36}$/i.test(idempotencyKey)) {
      return json({ error: "Invalid invoice payment request." }, 400, origin);
    }
    const [{ data: workspace }, { data: invoice }] = await Promise.all([
      db.from("workspace_settings").select("*").eq("workspace_id", profile.workspace_id).maybeSingle(),
      db.from("invoices").select("*").eq("workspace_id", profile.workspace_id).eq("id", invoiceId).maybeSingle(),
    ]);
    let client: Record<string, unknown> | null = null;
    const clientId = invoice?.client_id || invoice?.customer_id;
    if (typeof clientId === "string") {
      const { data } = await db.from("clients").select("*").eq("workspace_id", profile.workspace_id).eq("id", clientId).maybeSingle();
      client = data || null;
    }
    const validCountry = (value: unknown): value is string =>
      typeof value === "string" && /^[A-Z]{2}$/i.test(value.trim());
    const countryCandidates = [
      body.countryCode, body.country_code, body.payment?.country_code,
      invoice?.billing_country, invoice?.country_code,
      client?.country_code, workspace?.default_country, workspace?.country_code,
      profile.country_code,
    ];
    const countryCode = String(countryCandidates.find(validCountry)
      || (String(body.currencyCode || "").toUpperCase() === "GBP" ? "GB" : "IN")).trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(countryCode)) {
      return json({ error: "A valid two-letter country code is required to record this payment." }, 422, origin);
    }

    const { data, error } = await db.rpc("main_workspace_record_invoice_payment", {
      p_workspace_id: profile.workspace_id,
      p_invoice_id: invoiceId,
      p_amount: body.amount,
      p_currency_code: body.currencyCode,
      p_country_code: countryCode,
      p_payment_date: body.paymentDate,
      p_method: body.method,
      p_reference: body.reference || "",
      p_notes: body.notes || "",
      p_idempotency_key: idempotencyKey,
    });
    if (error) {
      console.error("record-invoice-payment RPC failed", error);
      return json({ error: "Payment could not be recorded. Please review the invoice and try again." }, error.code === "42501" ? 403 : 400, origin);
    }
    if (!data?.ok) {
      const messages: Record<string,string> = {
        forbidden: "You do not have permission to record payments in this workspace.",
        invalid_payment: "Check the payment amount, date, method and reference.",
        invoice_not_found: "Invoice not found in this workspace.",
        invoice_not_payable: "Draft, cancelled or void invoices cannot receive payments.",
        currency_mismatch: "Payment currency must match the invoice currency.",
        invoice_already_paid: "This invoice has no outstanding balance.",
        payment_exceeds_outstanding: "Payment exceeds the remaining invoice balance.",
        idempotency_conflict: "This payment request key was already used for different payment details.",
      };
      return json({ error: messages[data?.reason] || "Payment could not be recorded.", reason: data?.reason,
        outstandingAmount: data?.outstanding_amount }, data?.reason === "forbidden" ? 403 : 409, origin);
    }
    return json(data, 200, origin);
  } catch (error) {
    console.error("record-invoice-payment failed", error);
    return json({ error: "Something went wrong while recording the payment." }, 500, origin);
  }
});
