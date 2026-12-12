import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { createRemoteJWKSet, jwtVerify } from "https://esm.sh/jose@5.9.6";
import { analyzeAgtiSourceChange } from "../_shared/agti-source-analysis.mjs";
import {
  AGTI_SOURCE_WATCH_OIDC_AUDIENCE,
  AGTI_SOURCE_WATCH_OIDC_REPOSITORY,
  isTrustedAgtiSourceWatchClaims
} from "../_shared/agti-source-watch-auth.mjs";

const githubKeys = createRemoteJWKSet(new URL("https://token.actions.githubusercontent.com/.well-known/jwks"));
const MAX_SOURCE_BYTES = 750_000;
const FETCH_TIMEOUT_MS = 18_000;

type AgtiEvidenceClient = {
  rpc: (name: string, args: Record<string, unknown>) => Promise<{
    data: { status?: string } | null;
    error: { message: string } | null;
  }>;
};

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" }
  });
}

async function isTrustedWorkflow(token: string) {
  if (!token || token.length > 20_000) return false;
  try {
    const { payload } = await jwtVerify(token, githubKeys, {
      issuer: "https://token.actions.githubusercontent.com",
      audience: AGTI_SOURCE_WATCH_OIDC_AUDIENCE,
      algorithms: ["RS256"]
    });
    return payload.repository === AGTI_SOURCE_WATCH_OIDC_REPOSITORY
      && isTrustedAgtiSourceWatchClaims(payload);
  } catch {
    return false;
  }
}

async function sha256(value: string) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((part) => part.toString(16).padStart(2, "0")).join("");
}

async function inspectSource(source: Record<string, string>, client: AgtiEvidenceClient) {
  const checkedAt = new Date().toISOString();
  let httpStatus: number | null = null;
  let contentHash: string | null = null;
  let etag: string | null = null;
  let lastModified: string | null = null;
  let errorCode: string | null = null;
  let contentLength = 0;
  let sourceAnalysis: { excerpt: string; title: string; signals: Record<string, unknown> } | null = null;
  try {
    const response = await fetch(source.source_url, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { "user-agent": "Plivex-AGTI-Official-Source-Monitor/1.0", "accept": "text/html,application/xhtml+xml,text/plain" }
    });
    httpStatus = response.status;
    etag = response.headers.get("etag");
    lastModified = response.headers.get("last-modified");
    const type = response.headers.get("content-type") || "";
    const declaredLength = Number(response.headers.get("content-length") || 0);
    if (!response.ok) {
      errorCode = `http_${response.status}`;
    } else if (!/(text\/html|application\/xhtml\+xml|text\/plain)/i.test(type)) {
      errorCode = "unexpected_content_type";
    } else if (declaredLength > MAX_SOURCE_BYTES) {
      errorCode = "source_too_large";
    } else {
      if (!response.body) {
        errorCode = "empty_response";
      } else {
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let total = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > MAX_SOURCE_BYTES) {
            await reader.cancel();
            errorCode = "source_too_large";
            break;
          }
          chunks.push(value);
        }
        contentLength = total;
        if (!errorCode) {
          const merged = new Uint8Array(total);
          let offset = 0;
          for (const chunk of chunks) {
            merged.set(chunk, offset);
            offset += chunk.byteLength;
          }
          const body = new TextDecoder().decode(merged);
          if (!body.trim()) errorCode = "empty_response";
          else {
            contentHash = await sha256(body);
            sourceAnalysis = analyzeAgtiSourceChange(body);
          }
        }
      }
    }
  } catch (error) {
    errorCode = error instanceof DOMException && error.name === "TimeoutError" ? "timeout" : "fetch_failed";
  }

  const { data, error } = await client.rpc("agti_record_tax_source_observation", {
    p_source_key: source.source_key,
    p_checked_at: checkedAt,
    p_http_status: httpStatus,
    p_content_sha256: contentHash,
    p_etag: etag,
    p_last_modified: lastModified,
    p_error_code: errorCode,
    p_metadata: {
      contentLength,
      collector: "agti-source-watch-v2",
      sourceExcerpt: sourceAnalysis?.excerpt ?? null,
      documentTitle: sourceAnalysis?.title ?? null,
      preliminaryAnalysis: sourceAnalysis?.signals ?? null
    }
  });
  if (error) return { sourceKey: source.source_key, status: "storage_failed" };
  return { sourceKey: source.source_key, status: data?.status || "unknown" };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const authorization = req.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!await isTrustedWorkflow(token)) return json({ error: "Untrusted monitoring workflow" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return json({ error: "Evidence storage is not configured" }, 503);
  const client = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: sources, error } = await client.rpc("agti_list_active_tax_sources");
  if (error || !Array.isArray(sources)) return json({ error: "Source watchlist could not be loaded" }, 503);

  const evidenceClient = client as unknown as AgtiEvidenceClient;
  const outcomes = [];
  for (let index = 0; index < sources.length; index += 4) {
    const batch = sources.slice(index, index + 4);
    outcomes.push(...await Promise.all(batch.map((source: Record<string, string>) => inspectSource(source, evidenceClient))));
  }
  const failed = outcomes.filter((item) => item.status === "storage_failed").length;
  const { data: moduleStatus, error: moduleStatusError } = await client.rpc("owner_controls_sync_agti_module_status");
  return json({
    accepted: failed === 0 && !moduleStatusError,
    checkedAt: new Date().toISOString(),
    sourceCount: outcomes.length,
    changedCount: outcomes.filter((item) => item.status === "changed").length,
    unavailableCount: outcomes.filter((item) => item.status === "unavailable" || item.status === "storage_failed").length,
    moduleStatus: moduleStatus?.status || null,
    moduleStatusSyncFailed: Boolean(moduleStatusError),
    outcomes
  }, failed || moduleStatusError ? 503 : 200);
});
