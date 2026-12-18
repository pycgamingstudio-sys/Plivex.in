import {
  createClient,
  type SupabaseClient,
} from "npm:@supabase/supabase-js@2.109.0";
import {
  type Country,
  currencies,
  type Domain,
  Fault,
  type Obj,
  object,
  type Payload,
  type Plan,
  prepare,
  upper,
  workspace,
} from "./domain.ts";
import {
  audit,
  envelope,
  execute,
  identity,
  metadata,
  type Vault,
} from "./gateway.ts";
import {
  AvatcadoRatesAdapter,
  AvatcadoValidationAdapter,
  RelTaxAdapter,
  TaxAutomatorAdapter,
} from "./providers.ts";
import { resolveSupabaseTaxRule } from "../_shared/tax/supabase-tax-rule-resolver.ts";
const ORIGINS = new Set([
  "https://plivex.in",
  "https://www.plivex.in",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);
const allowedOrigin = (origin: string | null) =>
  !origin || ORIGINS.has(origin) ||
  /^https:\/\/(?:[a-z0-9-]+\.)?[a-z0-9-]+\.(?:workers|pages)\.dev$/.test(
    origin,
  );
const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && allowedOrigin(origin)
    ? origin
    : "https://plivex.in",
  "Vary": "Origin",
  "Access-Control-Allow-Headers":
    "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
});
const json = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...cors(origin),
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
function adapter(p: Plan) {
  switch (p.provider) {
    case "taxautomator":
      return TaxAutomatorAdapter(
        p,
        Deno.env.get("TAXAUTOMATOR_API_KEY"),
        Deno.env.get("TAXAUTOMATOR_PROJECT_ID"),
      );
    case "avatcado":
      return AvatcadoRatesAdapter(p, Deno.env.get("AVATCADO_API_KEY"));
    case "avatcado_validation":
      return AvatcadoValidationAdapter(p, Deno.env.get("AVATCADO_API_KEY"));
    case "rel_tax":
      return RelTaxAdapter(p);
    default:
      throw new Fault("UNSUPPORTED_PROVIDER");
  }
}
async function localRule(db: SupabaseClient, p: Plan): Promise<Payload> {
  const code = p.c === "IN" ? p.code : p.c === "AE" ? "VAT_STD" : "GST_STD";
  const result = await resolveSupabaseTaxRule(db, {
    countryCode: p.c,
    invoiceDate: p.date,
    taxCode: code,
    treatment: code === "GST_0"
      ? "zero-rated"
      : code === "GST_5"
      ? "reduced"
      : "standard",
  }, false);
  if (!result.ok || result.mode !== "verified") {
    throw new Fault("RULE_UNVERIFIED", 422);
  }
  const rate = result.rule.components.reduce((n, x) => n + x.rateBps, 0) / 100;
  if (rate !== (p.c === "IN" ? Number(code.slice(4)) : p.c === "AE" ? 5 : 9)) {
    throw new Fault("RULE_UNVERIFIED", 422);
  }
  return { rate_percent: rate, tax_code: code };
}
function vault(db: SupabaseClient, id: string, p: Plan, key: string): Vault {
  const token = crypto.randomUUID();
  const filter = () =>
    db.from("api_cache_vault").select(
      "workspace_id,response_payload,fetched_at,expires_at,value_changed",
    ).eq("main_workspace_id", id).eq("cache_key", key);
  async function rpc(name: string, args: Obj) {
    const { error, data } = await db.rpc(name, args);
    if (error) throw new Fault("VAULT_FAILURE", 503);
    return data;
  }
  async function read() {
    const { data, error } = await filter().maybeSingle();
    if (error) throw new Fault("CACHE_READ_FAILED", 503);
    return data;
  }
  const lease = async () => ({
    p_workspace_id: (await read())?.workspace_id,
    p_cache_key: key,
    p_provider_key: p.provider,
    p_refresh_token: token,
  });
  return {
    read,
    hit: () => rpc("increment_cache_hit", { p_cache_key: key }),
    claim: (seen, force) =>
      rpc("tax_vault_claim", {
        p_workspace: id,
        p_provider: p.provider,
        p_domain: p.domain,
        p_country: p.c,
        p_token: token,
        p_key: key,
        p_seen: seen,
        p_force: force,
      }),
    async save(payload, hash) {
      const rows = await rpc("api_cache_vault_store", {
        ...await lease(),
        p_input_hash: key,
        p_response_payload: payload,
        p_payload_hash: hash,
      });
      if (!rows?.length) throw new Fault("LEASE_LOST", 503);
      const saved = await read();
      if (!saved?.response_payload) throw new Fault("CACHE_WRITE_FAILED", 503);
      return saved;
    },
    async release() {
      try {
        await rpc("api_cache_vault_release_refresh", await lease());
      } catch {
        console.error("LEASE_RELEASE_FAILED");
      }
    },
    async reserve(cap) {
      return (await rpc("increment_api_usage", {
        p_provider: p.provider,
        p_month_bucket: new Date().toISOString().slice(0, 7),
        p_quota_cap: cap,
      }))[0];
    },
  };
}
const actions = new Map<string, Domain>([
  ["rate", "rate"],
  ["tax_rate", "rate"],
  ["calculate", "calculation"],
  ["payroll_calculation", "calculation"],
  ["validate", "validation"],
]);
Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: allowedOrigin(origin) ? 204 : 403,
      headers: cors(origin),
    });
  }
  const start = performance.now(), meta = metadata();
  let status = 200,
    error: string | null = null,
    id: string | null = null,
    c: Country | null = null,
    domain: Domain | null = null,
    data: Payload | null = null;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const db = createClient(Deno.env.get("SUPABASE_URL")!, service, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  try {
    if (!allowedOrigin(origin)) throw new Fault("ORIGIN_DENIED", 403);
    if (req.method !== "POST") throw new Fault("POST_REQUIRED", 405);
    const token = req.headers.get("authorization")?.match(/^Bearer (\S+)$/i)
      ?.[1];
    if (!token) throw new Fault("AUTH_REQUIRED", 401);
    const { data: { user }, error: authError } = await db.auth.getUser(token);
    if (authError || !user) throw new Fault("AUTH_REQUIRED", 401);
    const { data: profile } = await db.from("profiles").select("workspace_id")
      .eq("id", user.id).single();
    if (!profile?.workspace_id) throw new Fault("WORKSPACE_REQUIRED", 403);
    const [{ data: member }, { data: settings }] = await Promise.all([
      db.from("workspace_members").select("role").eq(
        "workspace_id",
        profile.workspace_id,
      ).eq("user_id", user.id).eq("status", "active").single(),
      db.from("workspaces").select("country_code,currency_code,is_verified").eq(
        "id",
        profile.workspace_id,
      ).single(),
    ]);
    if (
      !member ||
      !["owner", "admin", "manager", "accountant"].includes(member.role)
    ) throw new Fault("ACCESS_DENIED", 403);
    id = String(profile.workspace_id);
    c = workspace(settings?.country_code, settings?.currency_code);
    let raw = "";
    let bytes = 0;
    const decoder = new TextDecoder();
    if (req.body) {
      for await (const chunk of req.body) {
        bytes += chunk.length;
        if (bytes > 32768) throw new Fault("TOO_LARGE", 413);
        raw += decoder.decode(chunk, { stream: true });
      }
    }
    raw += decoder.decode();
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      throw new Fault("INVALID_JSON");
    }
    if (!object(body) || typeof body.action !== "string") {
      throw new Fault("INVALID_ACTION");
    }
    domain = actions.get(body.action) ?? null;
    if (!domain) throw new Fault("INVALID_ACTION");
    const input = body.input ?? body;
    if (!object(input)) throw new Fault("INVALID_INPUT");
    for (const o of [body, input]) {
      for (const k of ["countryCode", "country_code"]) {
        if (k in o && upper(o[k]) !== c) {
          throw new Fault("COUNTRY_MISMATCH", 409);
        }
      }
      for (const k of ["currencyCode", "currency_code", "currency"]) {
        if (k in o && upper(o[k]) !== currencies[c]) {
          throw new Fault("CURRENCY_MISMATCH", 409);
        }
      }
      for (const k of ["workspace_id", "workspaceId"]) {
        if (k in o && o[k] !== id) throw new Fault("WORKSPACE_MISMATCH", 409);
      }
    }
    const force = input.force_refresh === true || body.force_refresh === true;
    if (force && !["owner", "admin"].includes(member.role)) {
      throw new Fault("ADMIN_REQUIRED", 403);
    }
    if (domain !== "validation" && !settings?.is_verified) {
      throw new Fault("RULE_UNVERIFIED", 422);
    }
    const p = prepare(domain, c, input);
    meta.provider = p.provider;
    meta.cache_key = await identity(p, id, service);
    data = await execute(
      p,
      vault(db, id, p, meta.cache_key),
      force,
      meta,
      () => adapter(p),
      () => localRule(db, p),
    );
  } catch (e) {
    error = e instanceof Fault ? e.message : "SERVICE_UNAVAILABLE";
    status = e instanceof Fault ? (e.status >= 500 ? 503 : e.status) : 503;
  }
  meta.latency_ms = Math.round(performance.now() - start);
  try {
    const result = await db.from("audit_logs").insert(
      audit(id, domain, c, meta, error),
    );
    if (result.error) throw new Error();
  } catch {
    return json(
      envelope(domain, c, null, meta, "AUDIT_UNAVAILABLE"),
      503,
      origin,
    );
  }
  return json(envelope(domain, c, data, meta, error), status, origin);
});
