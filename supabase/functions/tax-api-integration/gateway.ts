import {
  buildCacheKey,
  canonicalJson,
  caps,
  computeSha256,
  Fault,
  type Obj,
  type Payload,
  type Plan,
  validId,
} from "./domain.ts";
import { request, type RequestSpec, wait } from "./providers.ts";
export type Row = {
  response_payload: Payload | null;
  fetched_at: string | null;
  expires_at: string;
  value_changed: boolean;
};
export type Budget = {
  allowed: boolean;
  quota_remaining: number;
  soft_warning: boolean;
  reason: string | null;
};
export interface Vault {
  read(): Promise<Row | null>;
  hit(): Promise<boolean>;
  claim(seen: string | null, force: boolean): Promise<boolean>;
  save(data: Payload, hash: string): Promise<Row>;
  release(): Promise<void>;
  reserve(cap: number): Promise<Budget>;
}
export function metadata() {
  return {
    cache_key: null as string | null,
    cache_status: "ERROR",
    value_changed: null as boolean | null,
    degraded: false,
    provider: null as string | null,
    fetched_at: null as string | null,
    expires_at: null as string | null,
    quota_remaining: null as number | null,
    latency_ms: 0,
    soft_warning: false,
    stale_reason: null as string | null,
  };
}
export type Meta = ReturnType<typeof metadata>;
export async function identity(p: Plan, workspace: string, secret: string) {
  const input = await buildCacheKey({
    domain: p.domain,
    countryCode: p.c,
    regionOrId: p.domain === "validation"
      ? p.id
      : p.provider === "taxautomator"
      ? p.postal
      : "",
    taxYear: p.year,
    amountBucket: p.income,
  });
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const msg = canonicalJson({
    v: 2,
    workspace,
    input,
    provider: p.provider,
    options: p.options,
    date: p.domain === "rate" && ["local", "taxautomator"].includes(p.provider)
      ? p.requestedDate
      : null,
    code: p.c === "IN" && p.domain === "rate" ? p.code : null,
  });
  const digest = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(msg),
  );
  return Array.from(
    new Uint8Array(digest),
    (v) => v.toString(16).padStart(2, "0"),
  ).join("");
}
export async function execute(
  p: Plan,
  v: Vault,
  force: boolean,
  meta: Meta,
  spec: () => RequestSpec,
  local: () => Promise<Payload>,
  transport = request,
) {
  const respond = (row: Row, status: string) => {
    Object.assign(meta, {
      cache_status: status,
      value_changed: row.value_changed,
      fetched_at: row.fetched_at,
      expires_at: row.expires_at,
    });
    return row.response_payload!;
  };
  if (p.domain === "validation" && !validId(p.c, p.id)) {
    meta.cache_status = "LOCAL_REJECTED";
    return { valid: false, validation_level: "LOCAL_FORMAT_ONLY" } as const;
  }
  let row = await v.read();
  const fresh = () =>
    row?.response_payload && Date.parse(row.expires_at) > Date.now();
  if (!force && fresh() && await v.hit()) return respond(row!, "HIT_FRESH");
  let claimed = false;
  try {
    claimed = await v.claim(row?.fetched_at ?? null, force);
    if (!claimed) {
      for (let n = 0; n < 6; n++) {
        await wait(100 * 2 ** n);
        row = await v.read();
        if (fresh() && await v.hit()) return respond(row!, "HIT_FRESH");
      }
      throw new Fault("REFRESH_IN_PROGRESS", 503);
    }
    const provider = p.provider;
    const data: Payload = provider === "local"
      ? (p.domain === "validation"
        ? { valid: true, validation_level: "LOCAL_FORMAT_ONLY" }
        : await local())
      : await transport(spec(), async () => {
        const b = await v.reserve(caps[provider]);
        meta.quota_remaining = b.quota_remaining;
        meta.soft_warning = b.soft_warning;
        if (!b.allowed) {
          throw new Fault(
            b.reason === "RATE_LIMITED" ? "RATE_LIMITED" : "QUOTA_EXHAUSTED",
            429,
          );
        }
      });
    const saved = await v.save(data, await computeSha256(canonicalJson(data)));
    claimed = false;
    return respond(
      saved,
      provider === "local"
        ? "LOCAL_RULE"
        : row?.response_payload
        ? "REFRESHED"
        : "MISS_REFRESHED",
    );
  } catch (e) {
    if (
      !row?.response_payload || !(e instanceof Fault) ||
      e.message === "RULE_UNVERIFIED"
    ) throw e;
    meta.degraded = true;
    meta.stale_reason = e.message;
    return respond(row, "FALLBACK_STALE");
  } finally {
    if (claimed) await v.release();
  }
}
export function envelope(
  domain: string | null,
  country_code: string | null,
  data: Payload | null,
  meta: Meta,
  error: string | null,
) {
  return {
    ok: !error,
    domain,
    country_code,
    data,
    validation_level: data && "validation_level" in data
      ? data.validation_level
      : null,
    meta,
    error,
  };
}
export function audit(
  workspace_id: string | null,
  domain: string | null,
  country_code: string | null,
  m: Meta,
  error: string | null,
): Obj {
  const {
    cache_key,
    provider,
    cache_status,
    degraded,
    quota_remaining,
    latency_ms,
    value_changed,
    soft_warning,
    stale_reason,
  } = m;
  const source_type = error
    ? null
    : degraded
    ? "FALLBACK_STALE"
    : cache_status === "HIT_FRESH"
    ? "CACHE_HIT"
    : provider === "local"
    ? "LOCAL_RULE"
    : "UPSTREAM_FRESH";
  return {
    workspace_id,
    domain,
    country_code,
    cache_key,
    provider,
    source_type,
    cache_status,
    degraded,
    quota_remaining,
    latency_ms,
    metadata: { value_changed, stale_reason, error, soft_warning },
  };
}
