import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { buildTaxCacheIdentity, normalizeProviderResponse, normalizeTaxRequest, sha256Hex } from "../_shared/tax-api-integration-core.mjs";

type ProviderKey = "taxautomator" | "avatcado" | "rel_tax";
type NormalizedInput = ReturnType<typeof normalizeTaxRequest>;
type ProviderResult = Record<string, unknown>;
type TaxRateProvider = { providerKey: ProviderKey; fetchRate(input: NormalizedInput): Promise<ProviderResult> };
type PayrollTaxProvider = { providerKey: "rel_tax"; calculate(input: NormalizedInput): Promise<ProviderResult> };

const ORIGINS = new Set(["https://plivex.in","https://www.plivex.in","http://localhost:5173","http://127.0.0.1:5173"]);
const allowedOrigin = (origin: string | null) => !origin || ORIGINS.has(origin) || /^https:\/\/(?:[a-z0-9-]+\.)?[a-z0-9-]+\.(?:workers|pages)\.dev$/.test(origin);
const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && allowedOrigin(origin) ? origin : "https://plivex.in",
  "Vary": "Origin", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
});
const json = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json", "Cache-Control": "no-store" } });
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const timeoutMs = 8_000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const statusCode = (error: unknown) => Number((error as { status?: number })?.status || 0);

class ProviderError extends Error {
  status: number;
  code: string;
  constructor(code: string, status = 0) { super(code); this.code = code; this.status = status; }
}

async function requestJson(url: string, init: RequestInit, retries = 2): Promise<Record<string, unknown>> {
  let lastError: unknown = new ProviderError("UPSTREAM_UNAVAILABLE");
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...init, signal: controller.signal, headers: { Accept: "application/json", ...(init.headers || {}) } });
      if (!response.ok) {
        const retryable = response.status === 429 || response.status >= 500;
        lastError = new ProviderError(response.status === 429 ? "UPSTREAM_RATE_LIMITED" : "UPSTREAM_HTTP_ERROR", response.status);
        if (!retryable || attempt === retries) throw lastError;
        const retryAfter = Number(response.headers.get("retry-after") || 0);
        await sleep(Math.min(1500, retryAfter > 0 ? retryAfter * 1000 : 250 * (2 ** attempt)));
        continue;
      }
      const body: unknown = await response.json();
      if (!isObject(body)) throw new ProviderError("INVALID_PROVIDER_RESPONSE", response.status);
      return body;
    } catch (error) {
      if (error instanceof ProviderError && error.code === "UPSTREAM_HTTP_ERROR" && error.status < 500) throw error;
      lastError = error instanceof ProviderError ? error : new ProviderError(error instanceof DOMException && error.name === "AbortError" ? "UPSTREAM_TIMEOUT" : "UPSTREAM_UNAVAILABLE");
      if (attempt === retries) break;
      await sleep(250 * (2 ** attempt));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}

class TaxAutomatorProvider implements TaxRateProvider {
  providerKey: ProviderKey = "taxautomator";
  async fetchRate(input: NormalizedInput): Promise<ProviderResult> {
    const apiKey = Deno.env.get("TAXAUTOMATOR_API_KEY");
    const projectId = Deno.env.get("TAXAUTOMATOR_PROJECT_ID");
    if (!apiKey || !projectId) throw new ProviderError("TAXAUTOMATOR_NOT_CONFIGURED");
    if (!input.postalCode) throw new ProviderError("POSTAL_CODE_REQUIRED");
    const url = new URL("https://taxautomator.net/api/v1/rates");
    url.searchParams.set("zip", input.postalCode);
    if (input.effectiveDate) url.searchParams.set("date", input.effectiveDate);
    // TODO(provider-contract): confirm the project identifier header name with the
    // TaxAutomator account's current OpenAPI contract before enabling live traffic.
    return await requestJson(url.toString(), {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}`, "X-Project-ID": projectId },
    });
  }
}

class AvatcadoProvider implements TaxRateProvider {
  providerKey: ProviderKey = "avatcado";
  async fetchRate(input: NormalizedInput): Promise<ProviderResult> {
    const apiKey = Deno.env.get("AVATCADO_API_KEY");
    if (!apiKey) throw new ProviderError("AVATCADO_NOT_CONFIGURED");
    const url = `https://api.avatcado.com/v1/rates/${encodeURIComponent(input.countryCode)}`;
    return await requestJson(url, { method: "GET", headers: { Authorization: `Bearer ${apiKey}` } });
  }
}

class RelTaxProvider implements PayrollTaxProvider {
  providerKey = "rel_tax" as const;
  async calculate(input: NormalizedInput): Promise<ProviderResult> {
    if (!input.income) throw new ProviderError("INCOME_REQUIRED");
    const body = { income: Number(input.income), ...(input.calculation || {}) };
    return await requestJson(`https://rel.tax/v1/calculate/${input.countryCode.toLowerCase()}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
  }
}

class CacheVaultService {
  constructor(private admin: ReturnType<typeof createClient>) {}

  private async recordIncident(workspaceId: string, provider: ProviderKey, cacheKey: string, code: string, status: number | null = null) {
    const { error } = await this.admin.from("api_cache_incidents").insert({
      workspace_id: workspaceId, provider_key: provider, cache_key: cacheKey,
      incident_code: code.slice(0,64), http_status: status,
    });
    if (error) console.error("tax_api_incident_write_failed", { code: error.code });
  }

  private async readRow(workspaceId: string, provider: ProviderKey, cacheKey: string) {
    const { data, error } = await this.admin.from("api_cache_vault").select(
      "response_payload,previous_payload,payload_hash,previous_hash,value_changed,unchanged_refresh_count,fetched_at,last_verified_at,expires_at,hit_count"
    ).eq("workspace_id", workspaceId).eq("provider_key", provider).eq("cache_key", cacheKey).maybeSingle();
    if (error) throw new ProviderError("CACHE_READ_FAILED");
    return data;
  }

  private async staleOrError(row: any, code: string, provider: ProviderKey, workspaceId: string, cacheKey: string, status = 0) {
    await this.recordIncident(workspaceId, provider, cacheKey, code, status || null);
    if (row?.response_payload) return {
      ok: true, data: row.response_payload, cache_status: "FALLBACK_STALE",
      degraded: true, stale_since: row.expires_at, fetched_at: row.fetched_at,
      last_verified_at: row.last_verified_at, provider, warning_code: code,
    };
    throw new ProviderError(code, status);
  }

  async execute(workspaceId: string, provider: ProviderKey, input: NormalizedInput, fetcher: () => Promise<ProviderResult>) {
    const { cacheKey, inputHash } = await buildTaxCacheIdentity(workspaceId, provider, input);
    const row = await this.readRow(workspaceId, provider, cacheKey);
    if (row?.response_payload && row.expires_at && new Date(row.expires_at).getTime() > Date.now()) {
      const { error } = await this.admin.rpc("api_cache_vault_increment_hit", {
        p_workspace_id: workspaceId, p_provider_key: provider, p_cache_key: cacheKey,
      });
      if (error) throw new ProviderError("CACHE_HIT_UPDATE_FAILED");
      return { ok: true, data: row.response_payload, cache_status: "HIT_FRESH", degraded: false, fetched_at: row.fetched_at, last_verified_at: row.last_verified_at, provider };
    }

    const refreshToken = crypto.randomUUID();
    const { data: claimed, error: claimError } = await this.admin.rpc("api_cache_vault_claim_refresh", {
      p_workspace_id: workspaceId, p_provider_key: provider, p_cache_key: cacheKey,
      p_input_hash: inputHash, p_refresh_token: refreshToken, p_lease_seconds: 30,
    });
    if (claimError) return await this.staleOrError(row, "CACHE_REFRESH_CLAIM_FAILED", provider, workspaceId, cacheKey);
    if (claimed !== true) {
      for (let i = 0; i < 4; i++) {
        await sleep(200);
        const latest = await this.readRow(workspaceId, provider, cacheKey);
        if (latest?.response_payload && new Date(latest.expires_at).getTime() > Date.now()) {
          return { ok: true, data: latest.response_payload, cache_status: "HIT_FRESH", degraded: false, fetched_at: latest.fetched_at, last_verified_at: latest.last_verified_at, provider };
        }
      }
      return await this.staleOrError(row, "REFRESH_IN_PROGRESS", provider, workspaceId, cacheKey);
    }

    try {
      const monthlyLimit = Number(Deno.env.get(`TAX_API_MONTHLY_LIMIT_${provider.toUpperCase()}`) || (provider === "rel_tax" ? 2000 : 5000));
      const { data: reserved, error: quotaError } = await this.admin.rpc("api_usage_monthly_reserve", {
        p_workspace_id: workspaceId, p_provider_key: provider, p_monthly_limit: monthlyLimit,
      });
      if (quotaError || reserved !== true) return await this.staleOrError(row, "MONTHLY_QUOTA_LIMIT_REACHED", provider, workspaceId, cacheKey);

      const raw = await fetcher();
      const normalized = normalizeProviderResponse(provider, input.countryCode, raw);
      const payloadHash = await sha256Hex(normalized);
      const { data: stored, error: storeError } = await this.admin.rpc("api_cache_vault_store", {
        p_workspace_id: workspaceId, p_provider_key: provider, p_cache_key: cacheKey,
        p_input_hash: inputHash, p_response_payload: normalized, p_payload_hash: payloadHash,
        p_refresh_token: refreshToken,
      });
      if (storeError || !Array.isArray(stored) || !stored[0]) throw new ProviderError("CACHE_WRITE_FAILED");
      return {
        ok: true, data: normalized, cache_status: "MISS_REFRESHED", degraded: false,
        value_changed: stored[0].value_changed, unchanged_refresh_count: stored[0].unchanged_refresh_count,
        fetched_at: new Date().toISOString(), last_verified_at: new Date().toISOString(), provider,
      };
    } catch (error) {
      const code = error instanceof ProviderError ? error.code : "UPSTREAM_UNAVAILABLE";
      const status = statusCode(error);
      return await this.staleOrError(row, code, provider, workspaceId, cacheKey, status);
    } finally {
      await this.admin.rpc("api_cache_vault_release_refresh", {
        p_workspace_id: workspaceId, p_provider_key: provider, p_cache_key: cacheKey, p_refresh_token: refreshToken,
      });
    }
  }
}

async function authenticate(req: Request) {
  const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) throw new ProviderError("SERVICE_NOT_CONFIGURED");
  const authorization = req.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) throw new ProviderError("AUTH_REQUIRED");
  const authClient = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession:false, autoRefreshToken:false } });
  const { data: { user }, error } = await authClient.auth.getUser();
  if (error || !user) throw new ProviderError("AUTH_REQUIRED");
  const admin = createClient(url, service, { auth: { persistSession:false, autoRefreshToken:false } });
  const { data: profile, error: profileError } = await admin.from("profiles").select("workspace_id").eq("id", user.id).maybeSingle();
  if (profileError || !profile?.workspace_id) throw new ProviderError("WORKSPACE_NOT_FOUND");
  const { data: membership, error: memberError } = await admin.from("workspace_members").select("role,status")
    .eq("workspace_id", profile.workspace_id).eq("user_id", user.id).eq("status", "active").maybeSingle();
  if (memberError || !membership) throw new ProviderError("WORKSPACE_MEMBERSHIP_REQUIRED");
  if (!["owner","admin","manager","accountant"].includes(String(membership.role))) throw new ProviderError("ACCESS_DENIED");
  return { admin, user, workspaceId: String(profile.workspace_id) };
}

function providerFor(action: string, country: string): { key: ProviderKey; fetcher: (input: NormalizedInput) => Promise<ProviderResult> } {
  if (action === "payroll_calculation") {
    const provider: PayrollTaxProvider = new RelTaxProvider();
    return { key: provider.providerKey, fetcher: (input) => provider.calculate(input) };
  }
  if (action !== "tax_rate") throw new ProviderError("UNSUPPORTED_ACTION");
  if (["US","CA"].includes(country)) {
    const provider: TaxRateProvider = new TaxAutomatorProvider();
    return { key: provider.providerKey, fetcher: (input) => provider.fetchRate(input) };
  }
  if (["GB","AU"].includes(country)) {
    const provider: TaxRateProvider = new AvatcadoProvider();
    return { key: provider.providerKey, fetcher: (input) => provider.fetchRate(input) };
  }
  throw new ProviderError("TAX_RATE_PROVIDER_NOT_CONFIGURED_FOR_COUNTRY");
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (!allowedOrigin(origin)) return json({ error: "Origin not allowed" }, 403, origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, origin);
  try {
    const raw = await req.text();
    if (new TextEncoder().encode(raw).byteLength > 32_768) return json({ error: "Request too large." }, 413, origin);
    let body: unknown;
    try { body = JSON.parse(raw); } catch { return json({ error: "Invalid JSON request." }, 400, origin); }
    if (!isObject(body) || !["tax_rate","payroll_calculation"].includes(String(body.action))) return json({ error: "A supported action is required." }, 400, origin);
    const context = await authenticate(req);
    const input = normalizeTaxRequest(isObject(body.input) ? body.input : {});
    const selected = providerFor(String(body.action), input.countryCode);
    const cache = new CacheVaultService(context.admin);
    const result = await cache.execute(context.workspaceId, selected.key, input, () => selected.fetcher(input));
    return json(result, 200, origin);
  } catch (error) {
    const code = error instanceof ProviderError ? error.code : (error instanceof Error ? error.message : "REQUEST_FAILED");
    const status = code === "AUTH_REQUIRED" ? 401 : code === "ACCESS_DENIED" || code === "WORKSPACE_MEMBERSHIP_REQUIRED" ? 403 :
      code === "WORKSPACE_NOT_FOUND" ? 404 : code === "SERVICE_NOT_CONFIGURED" ? 503 : 400;
    console.error("tax_api_integration_request_failed", { code });
    return json({ ok: false, error: code, degraded: false }, status, origin);
  }
});
