import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { buildAvatcadoRatesUrl, buildCanadaSalesTaxRatesUrl, buildTaxAutomatorRatesUrl, buildRelTaxRequest, executeWithCache, normalizeTaxRequest, validateTaxApiAction } from "../_shared/tax-api-integration-core.mjs";

type ProviderKey = "taxautomator" | "avatcado" | "rel_tax" | "canada_sales_tax";
type AdminClient = SupabaseClient<any, "public", any>;
type RefreshClaim = { workspaceId: string; providerKey: ProviderKey; cacheKey: string; inputHash: string; refreshToken: string; leaseSeconds: number };
type CacheStore = { workspaceId: string; providerKey: ProviderKey; cacheKey: string; inputHash: string; responsePayload: ProviderResult; payloadHash: string; refreshToken: string };
type CacheRelease = { workspaceId: string; providerKey: ProviderKey; cacheKey: string; refreshToken: string };
type IncidentRecord = { workspaceId: string; providerKey: ProviderKey; cacheKey: string; code: string; status: number | null };
type NormalizedInput = ReturnType<typeof normalizeTaxRequest>;
type ProviderResult = Record<string, unknown>;
type TaxRateProvider = { providerKey: ProviderKey; fetchRate(input: NormalizedInput, beforeRetry: () => Promise<void>): Promise<ProviderResult> };
type PayrollTaxProvider = { providerKey: "rel_tax"; calculate(input: NormalizedInput, beforeRetry: () => Promise<void>): Promise<ProviderResult> };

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

class ProviderError extends Error {
  status: number;
  code: string;
  constructor(code: string, status = 0) { super(code); this.code = code; this.status = status; }
}

async function requestJson(url: string, init: RequestInit, retries = 2, beforeRetry?: () => Promise<void>): Promise<Record<string, unknown>> {
  let lastError: unknown = new ProviderError("UPSTREAM_UNAVAILABLE");
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0 && beforeRetry) await beforeRetry();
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
      if (Array.isArray(body)) return { rates: body };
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
  async fetchRate(input: NormalizedInput, beforeRetry: () => Promise<void>): Promise<ProviderResult> {
    const apiKey = Deno.env.get("TAXAUTOMATOR_API_KEY");
    if (!apiKey) throw new ProviderError("TAXAUTOMATOR_NOT_CONFIGURED");
    const postalCode = String(input.postalCode || "").trim();
    if (!postalCode) throw new ProviderError("POSTAL_CODE_REQUIRED");
    let url: string;
    try { url = buildTaxAutomatorRatesUrl(postalCode, input.effectiveDate); }
    catch (error) { throw new ProviderError(error instanceof Error ? error.message : "INVALID_TAX_AUTOMATOR_REQUEST"); }
    // TaxAutomator documents API-key or Bearer authentication. Its public
    // contract does not document a project-ID header, so do not send one.
    return await requestJson(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}` },
    }, 2, beforeRetry);
  }
}

class AvatcadoProvider implements TaxRateProvider {
  providerKey: ProviderKey = "avatcado";
  async fetchRate(input: NormalizedInput, beforeRetry: () => Promise<void>): Promise<ProviderResult> {
    const apiKey = Deno.env.get("AVATCADO_API_KEY");
    if (!apiKey) throw new ProviderError("AVATCADO_NOT_CONFIGURED");
    // Official Avatcado contract: GET /v1/rates/{countryCode}, Bearer API key.
    // The endpoint returns current country rates; it does not classify product taxability.
    let url: string;
    try { url = buildAvatcadoRatesUrl(input.countryCode); }
    catch (error) { throw new ProviderError(error instanceof Error ? error.message : "UNSUPPORTED_AVATCADO_COUNTRY"); }
    return await requestJson(url, { method: "GET", headers: { Authorization: `Bearer ${apiKey}` } }, 2, beforeRetry);
  }
}

class CanadaSalesTaxProvider implements TaxRateProvider {
  providerKey: ProviderKey = "canada_sales_tax";
  async fetchRate(input: NormalizedInput, beforeRetry: () => Promise<void>): Promise<ProviderResult> {
    const token = Deno.env.get("CANADA_SALES_TAX_API_TOKEN");
    if (!token) throw new ProviderError("CANADA_SALES_TAX_NOT_CONFIGURED");
    let url: string;
    try { url = buildCanadaSalesTaxRatesUrl(input.region); }
    catch (error) { throw new ProviderError(error instanceof Error ? error.message : "INVALID_CANADIAN_PROVINCE"); }
    // The provider documents a province historical endpoint and Bearer token.
    // Its historical coverage is community-maintained, so consumers must keep
    // these results classified as baseline estimates rather than legal verification.
    return await requestJson(url, { method: "GET", headers: { Authorization: `Bearer ${token}` } }, 2, beforeRetry);
  }
}

class RelTaxProvider implements PayrollTaxProvider {
  providerKey = "rel_tax" as const;
  async calculate(input: NormalizedInput, beforeRetry: () => Promise<void>): Promise<ProviderResult> {
    if (!input.income) throw new ProviderError("INCOME_REQUIRED");
    let request: ReturnType<typeof buildRelTaxRequest>;
    try { request = buildRelTaxRequest(input); }
    catch (error) {
      const code = error instanceof Error ? error.message : "INVALID_REL_TAX_REQUEST";
      throw new ProviderError(code);
    }
    return await requestJson(request.url, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request.body),
    }, 2, beforeRetry);
  }
}

class CacheVaultService {
  constructor(private admin: AdminClient) {}
  async execute(workspaceId: string, provider: ProviderKey, input: NormalizedInput, fetcher: (beforeRetry: () => Promise<void>) => Promise<ProviderResult>) {
    const admin = this.admin;
    const repository = {
      async read(workspaceId: string, providerKey: ProviderKey, cacheKey: string) {
        const { data, error } = await admin.from("api_cache_vault").select("response_payload,previous_payload,payload_hash,previous_hash,value_changed,unchanged_refresh_count,fetched_at,last_verified_at,expires_at,hit_count").eq("workspace_id",workspaceId).eq("provider_key",providerKey).eq("cache_key",cacheKey).maybeSingle();
        if (error) throw new ProviderError("CACHE_READ_FAILED");
        return data;
      },
      async incrementHit(workspaceId: string, providerKey: ProviderKey, cacheKey: string) {
        const { data, error } = await admin.rpc("api_cache_vault_increment_hit",{p_workspace_id:workspaceId,p_provider_key:providerKey,p_cache_key:cacheKey});
        if (error) throw new ProviderError("CACHE_HIT_UPDATE_FAILED");
        return data === true;
      },
      async claim(args: RefreshClaim) {
        const { data,error } = await admin.rpc("api_cache_vault_claim_refresh",{p_workspace_id:args.workspaceId,p_provider_key:args.providerKey,p_cache_key:args.cacheKey,p_input_hash:args.inputHash,p_refresh_token:args.refreshToken,p_lease_seconds:args.leaseSeconds});
        if (error) throw new ProviderError("CACHE_REFRESH_CLAIM_FAILED");
        return data === true;
      },
      async reserveQuota(workspaceId: string, providerKey: ProviderKey, quotaLimit: number) {
        const { data,error } = await admin.rpc("api_usage_monthly_reserve",{p_workspace_id:workspaceId,p_provider_key:providerKey,p_monthly_limit:quotaLimit});
        if (error) throw new ProviderError("QUOTA_GUARD_FAILED");
        return data === true;
      },
      async store(args: CacheStore) {
        const { data,error } = await admin.rpc("api_cache_vault_store",{p_workspace_id:args.workspaceId,p_provider_key:args.providerKey,p_cache_key:args.cacheKey,p_input_hash:args.inputHash,p_response_payload:args.responsePayload,p_payload_hash:args.payloadHash,p_refresh_token:args.refreshToken});
        if (error || !Array.isArray(data) || !data[0]) throw new ProviderError("CACHE_WRITE_FAILED");
        return data[0];
      },
      async release(args: CacheRelease) {
        await admin.rpc("api_cache_vault_release_refresh",{p_workspace_id:args.workspaceId,p_provider_key:args.providerKey,p_cache_key:args.cacheKey,p_refresh_token:args.refreshToken});
      },
      async recordIncident(args: IncidentRecord) {
        const { error } = await admin.from("api_cache_incidents").insert({workspace_id:args.workspaceId,provider_key:args.providerKey,cache_key:args.cacheKey,incident_code:args.code.slice(0,64),http_status:args.status});
        if (error) console.error("tax_api_incident_write_failed",{code:error.code});
      },
    };
    const monthlyLimit = Number(Deno.env.get(`TAX_API_MONTHLY_LIMIT_${provider.toUpperCase()}`) || (provider === "rel_tax" ? 2000 : 5000));
    return await executeWithCache({workspaceId,providerKey:provider,normalizedInput:input,repository,fetcher:(beforeRetry: () => Promise<void>) => fetcher(beforeRetry),quotaLimit:monthlyLimit});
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

function providerFor(action: string, country: string): { key: ProviderKey; fetcher: (input: NormalizedInput, beforeRetry: () => Promise<void>) => Promise<ProviderResult> } {
  if (action === "payroll_calculation") {
    const provider: PayrollTaxProvider = new RelTaxProvider();
    return { key: provider.providerKey, fetcher: (input, beforeRetry) => provider.calculate(input, beforeRetry) };
  }
  if (action !== "tax_rate") throw new ProviderError("UNSUPPORTED_ACTION");
  if (country === "US") {
    const provider: TaxRateProvider = new TaxAutomatorProvider();
    return { key: provider.providerKey, fetcher: (input, beforeRetry) => provider.fetchRate(input, beforeRetry) };
  }
  if (country === "CA") {
    const provider: TaxRateProvider = new CanadaSalesTaxProvider();
    return { key: provider.providerKey, fetcher: (input, beforeRetry) => provider.fetchRate(input, beforeRetry) };
  }
  if (["GB","AU"].includes(country)) {
    const provider: TaxRateProvider = new AvatcadoProvider();
    return { key: provider.providerKey, fetcher: (input, beforeRetry) => provider.fetchRate(input, beforeRetry) };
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
    const action = String(body.action);
    const input = normalizeTaxRequest(isObject(body.input) ? body.input : {});
    try { validateTaxApiAction(action, input); }
    catch (error) { throw new ProviderError(error instanceof Error ? error.message : "INVALID_TAX_API_ACTION"); }
    const selected = providerFor(action, input.countryCode);
    const cache = new CacheVaultService(context.admin);
    const result = await cache.execute(context.workspaceId, selected.key, input, (beforeRetry) => selected.fetcher(input, beforeRetry));
    return json(result, 200, origin);
  } catch (error) {
    const code = error instanceof ProviderError ? error.code : (error instanceof Error ? error.message : "REQUEST_FAILED");
    const status = code === "AUTH_REQUIRED" ? 401 : code === "ACCESS_DENIED" || code === "WORKSPACE_MEMBERSHIP_REQUIRED" ? 403 :
      code === "WORKSPACE_NOT_FOUND" ? 404 : code === "MONTHLY_QUOTA_LIMIT_REACHED" || code === "UPSTREAM_RATE_LIMITED" ? 429 :
      code === "SERVICE_NOT_CONFIGURED" || code === "REFRESH_IN_PROGRESS" || code.endsWith("_NOT_CONFIGURED") || code.startsWith("UPSTREAM_") || code.startsWith("CACHE_") || code.startsWith("QUOTA_") ? 503 : 400;
    console.error("tax_api_integration_request_failed", { code });
    return json({ ok: false, error: code, degraded: false }, status, origin);
  }
});
