import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { isIsoCalendarDate } from "./validation.mjs";
const ORIGINS = new Set(["https://plivex.in", "https://www.plivex.in", "https://plivex.netlify.app"]);
const allowed = (o: string | null) => !o || ORIGINS.has(o) || /^https:\/\/(?:[a-z0-9-]+\.)?[a-z0-9-]+\.(?:pages|workers)\.dev$/.test(o);
const cors = (o: string | null) => ({ "Access-Control-Allow-Origin": o && allowed(o) ? o : "https://plivex.in", "Vary": "Origin", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" });
const json = (b: unknown, s: number, o: string | null) => new Response(JSON.stringify(b), { status: s, headers: { ...cors(o), "Content-Type": "application/json", "Cache-Control": "no-store" } });
const FIELDS: Record<string, string[]> = {
  clients: ["name","company","email","phone","gstin","address"],
  expenses: ["vendor","category","amount","date","status","method","notes"],
  stock: ["name","sku","quantity","unit","price","low_stock","image_path"],
  services: ["name","rate","gst_rate","description"],
  leads: ["name","phone","requirement","value","stage","company","email","source","score","next_follow_up_at","owner_id","lost_reason","activity_timeline"],
  quotations: ["number","client_name","client_email","business_name","date","total","status","tax_rate","shipping","flat_discount","pct_discount","payment_instructions","terms","notes","attachment_name","signature","design","tax_context","items","tax_estimate"],
  templates: ["name","tax_rate","display_currency","notes","terms"],
  business_profile: ["name","email","phone","gstin","address","logo_url","upi_id","country_code","locale_code","tax_registration_number","tax_registration_type","tax_registration_status","tax_registration_effective_from","tax_jurisdiction_code"],
};
const TABLE_NAMES: Record<string,string> = { templates: "workspace_invoice_templates" };
const CURRENCY_TABLES = new Set(["expenses", "stock", "services", "leads", "quotations"]);
const COUNTRY_LOCALES: Record<string, string[]> = {
  IN: ["en-IN", "hi-IN"], US: ["en-US", "es-US"], GB: ["en-GB"],
  AE: ["en-AE", "ar-AE"], CA: ["en-CA", "fr-CA"], AU: ["en-AU"],
  SG: ["en-SG", "zh-SG", "ms-SG", "ta-SG"],
};
const isId = (v: unknown) => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
const pick = (value: unknown, fields: string[]) => {
  const input = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  return Object.fromEntries(fields.filter((f) => Object.prototype.hasOwnProperty.call(input, f)).map((f) => [f, input[f]]));
};

const validateQuotationValues = (value: unknown) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "Invalid quotation payload.";
  const row = value as Record<string, unknown>;
  const textLimits: Record<string, number> = {
    number: 80, client_name: 200, client_email: 254, business_name: 200,
    payment_instructions: 240, terms: 4000, notes: 4000,
    attachment_name: 255, signature: 120,
  };
  for (const [field, max] of Object.entries(textLimits)) {
    if (row[field] !== undefined && (typeof row[field] !== "string" || row[field].length > max)) return `Invalid quotation field: ${field}.`;
  }
  for (const field of ["total", "tax_rate", "shipping", "flat_discount", "pct_discount"]) {
    if (row[field] !== undefined && (!Number.isFinite(Number(row[field])) || Number(row[field]) < 0)) return `Invalid quotation amount: ${field}.`;
  }
  if (row.pct_discount !== undefined && Number(row.pct_discount) > 100) return "Quotation percentage discount cannot exceed 100%.";
  if (row.status !== undefined && !["draft", "sent", "accepted", "rejected", "expired", "converted"].includes(String(row.status))) return "Invalid quotation status.";
  if (row.design !== undefined && !["classic", "modern", "minimal", "executive", "elegant"].includes(String(row.design))) return "Unsupported quotation design.";
  for (const field of ["tax_context", "tax_estimate"]) {
    const maxBytes = field === "tax_estimate" ? 12000 : 16000;
    if (row[field] !== undefined && row[field] !== null &&
      (typeof row[field] !== "object" || Array.isArray(row[field]) || new TextEncoder().encode(JSON.stringify(row[field])).length > maxBytes)) {
      return `Invalid quotation ${field.replace("_", " ")}.`;
    }
  }
  if (row.items !== undefined && (!Array.isArray(row.items) || row.items.length < 1 || row.items.length > 100 ||
    new TextEncoder().encode(JSON.stringify(row.items)).length > 48000)) return "Invalid quotation items.";
  return null;
};

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (!allowed(origin)) return json({ error: "Origin not allowed" }, 403, origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, origin);
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "Please sign in." }, 401, origin);
  const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !anon) return json({ error: "Workspace records service is not configured." }, 503, origin);
  try {
    const db = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await db.auth.getUser();
    if (authError || !user) return json({ error: "Your session expired. Please sign in again." }, 401, origin);
    const { data: profile, error: pErr } = await db.from("profiles").select("workspace_id").eq("id", user.id).maybeSingle();
    if (pErr) return json({ error: "Could not load workspace." }, 500, origin);
    if (!profile?.workspace_id) return json({ error: "Workspace not found." }, 403, origin);
    const body = await req.json().catch(() => ({}));
    const table = typeof body?.table === "string" ? body.table : "";
    const action = typeof body?.action === "string" ? body.action : "";
    if (!Object.hasOwn(FIELDS, table)) return json({ error: "Unsupported table." }, 400, origin);
    const fields = FIELDS[table];
    if (table === "quotations" && ["create", "update"].includes(action)) {
      const validationError = validateQuotationValues(body.values);
      if (validationError) return json({ error: validationError }, 400, origin);
    }
    const tableName = TABLE_NAMES[table] || table;
    let workspaceCurrencyCode = "";
    if (CURRENCY_TABLES.has(table)) {
      const { data: settings, error: settingsError } = await db.from("workspace_settings")
        .select("currency_code").eq("workspace_id", profile.workspace_id).maybeSingle();
      if (settingsError) return json({ error: "Workspace currency could not be verified." }, 500, origin);
      workspaceCurrencyCode = String(settings?.currency_code || "").trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(workspaceCurrencyCode)) {
        return json({ error: "Choose and save your Workspace country before recording monetary values. No currency default is assumed." }, 409, origin);
      }
    }
    if (table === "business_profile") {
      if (action === "get") {
        const { data, error } = await db.from(tableName).select("*").eq("workspace_id", profile.workspace_id).maybeSingle();
        if (error) return json({ error: "Could not load business profile." }, error.code === "42501" ? 403 : 400, origin);
        return json({ record: data || null }, 200, origin);
      }
      if (action === "upsert") {
        const incoming = body.values && typeof body.values === "object" && !Array.isArray(body.values) ? body.values : {};
        if (Object.hasOwn(incoming, "country_code") || Object.hasOwn(incoming, "locale_code")) {
          const countryCode = incoming.country_code;
          const localeCode = incoming.locale_code;
          if (typeof countryCode !== "string" || !Object.hasOwn(COUNTRY_LOCALES, countryCode)
            || typeof localeCode !== "string" || !COUNTRY_LOCALES[countryCode].includes(localeCode)) {
            return json({ error: "Choose a supported country and matching locale." }, 400, origin);
          }
        }
        if (Object.hasOwn(incoming, "tax_registration_status")) {
          const allowedStatuses = ["unregistered", "pending", "registered", "deregistered"];
          if (typeof incoming.tax_registration_status !== "string" || !allowedStatuses.includes(incoming.tax_registration_status)) {
            return json({ error: "Choose a valid tax registration status." }, 400, origin);
          }
          if (incoming.tax_registration_status === "registered"
            && (typeof incoming.tax_registration_number !== "string" || !incoming.tax_registration_number.trim()
              || typeof incoming.tax_registration_effective_from !== "string"
              || !isIsoCalendarDate(incoming.tax_registration_effective_from))) {
            return json({ error: "Registered businesses must provide a registration number and effective date." }, 400, origin);
          }
        }
        if (Object.hasOwn(incoming, "tax_registration_number")
          && (typeof incoming.tax_registration_number !== "string" || incoming.tax_registration_number.length > 80)) {
          return json({ error: "Tax registration number must be 80 characters or fewer." }, 400, origin);
        }
        if (Object.hasOwn(incoming, "tax_jurisdiction_code")
          && incoming.tax_jurisdiction_code !== null
          && (typeof incoming.tax_jurisdiction_code !== "string" || incoming.tax_jurisdiction_code.length > 32)) {
          return json({ error: "Tax jurisdiction code must be 32 characters or fewer." }, 400, origin);
        }
        const values: Record<string, unknown> = { ...pick(body.values, fields), workspace_id: profile.workspace_id };
        const { data: existing, error: readError } = await db.from(tableName).select("id,country_code,locale_code").eq("workspace_id", profile.workspace_id).maybeSingle();
        if (readError) return json({ error: "Could not load business profile." }, readError.code === "42501" ? 403 : 400, origin);
        if (existing?.country_code
          && (Object.hasOwn(incoming, "country_code") || Object.hasOwn(incoming, "locale_code"))
          && (incoming.country_code !== existing.country_code || incoming.locale_code !== existing.locale_code)) {
          return json({ error: "Country identity changes must be submitted as an audited migration request." }, 409, origin);
        }
        const result = existing
          ? await db.from(tableName).update(values).eq("workspace_id", profile.workspace_id).select("*").single()
          : await db.from(tableName).insert(values).select("*").single();
        if (result.error) return json({ error: "Could not save business profile." }, result.error.code === "42501" ? 403 : 400, origin);
        return json({ record: result.data }, 200, origin);
      }
      return json({ error: "Unsupported business profile action." }, 400, origin);
    }
    if (action === "list") {
      const { data, error } = await db.from(tableName).select("*").eq("workspace_id", profile.workspace_id).order("created_at", { ascending: false }).limit(1000);
      if (error) return json({ error: "Could not load workspace records." }, error.code === "42501" ? 403 : 400, origin);
      return json({ records: data || [] }, 200, origin);
    }
    if (action === "create") {
      const values: Record<string, unknown> = { ...pick(body.values, fields), workspace_id: profile.workspace_id };
      if (CURRENCY_TABLES.has(table)) values.currency_code = workspaceCurrencyCode;
      const { data, error } = await db.from(tableName).insert(values).select("*").single();
      if (error) {
        const message = typeof error.message === "string" && (error.message.startsWith("PLAN_LIMIT_REACHED|") || error.message.startsWith("PLAN_FEATURE_LOCKED|"))
          ? error.message
          : "Could not create record.";
        return json({ error: message }, error.code === "42501" ? 403 : 400, origin);
      }
      return json({ record: data }, 200, origin);
    }
    if (!isId(body.id)) return json({ error: "Invalid record id." }, 400, origin);
    if (action === "update") {
      const values: Record<string, unknown> = pick(body.values, fields);
      if (CURRENCY_TABLES.has(table)) values.currency_code = workspaceCurrencyCode;
      const { data, error } = await db.from(tableName).update(values).eq("id", body.id).eq("workspace_id", profile.workspace_id).select("*").maybeSingle();
      if (error) {
        const message = typeof error.message === "string" && (error.message.startsWith("PLAN_LIMIT_REACHED|") || error.message.startsWith("PLAN_FEATURE_LOCKED|"))
          ? error.message : "Could not update record.";
        return json({ error: message }, error.code === "42501" ? 403 : 400, origin);
      }
      if (!data) return json({ error: "Record not found or access denied." }, 404, origin);
      return json({ record: data }, 200, origin);
    }
    if (action === "delete") {
      const { data, error } = await db.from(tableName).delete().eq("id", body.id).eq("workspace_id", profile.workspace_id).select("id").maybeSingle();
      if (error) {
        const message = typeof error.message === "string" && (error.message.startsWith("PLAN_LIMIT_REACHED|") || error.message.startsWith("PLAN_FEATURE_LOCKED|"))
          ? error.message : "Could not delete record.";
        return json({ error: message }, error.code === "42501" ? 403 : 400, origin);
      }
      if (!data) return json({ error: "Record not found or access denied." }, 404, origin);
      return json({ ok: true, id: data.id }, 200, origin);
    }
    return json({ error: "Unsupported action." }, 400, origin);
  } catch (error) {
    console.error("workspace-records failed", error);
    return json({ error: "Something went wrong with workspace records." }, 500, origin);
  }
});
