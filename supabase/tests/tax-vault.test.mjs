import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import {
  prepare,
  validId,
  canonicalJson,
  computeSha256,
  workspace,
  currencies,
  buildCacheKey,
} from "../functions/tax-api-integration/domain.ts";
import {
  execute,
  audit,
  metadata,
  identity,
} from "../functions/tax-api-integration/gateway.ts";
import {
  request,
  TaxAutomatorAdapter,
  AvatcadoValidationAdapter,
  AvatcadoRatesAdapter,
  RelTaxAdapter,
} from "../functions/tax-api-integration/providers.ts";
const empty = () => assert.fail("unexpected call");
const gb = prepare("rate", "GB", {});
test("canonical hash, normalized keys, tenant separation and exact income", async () => {
  assert.equal(
    await computeSha256(canonicalJson({ b: [2], a: 1 })),
    await computeSha256(canonicalJson({ a: 1, b: [2] })),
  );
  const postal = (regionOrId) =>
    buildCacheKey({ countryCode: "ca", domain: "rate", regionOrId });
  assert.equal(await postal("k1a 0b1"), await postal("K1A0B1"));
  assert.notEqual(
    await identity(gb, "a", "key"),
    await identity(gb, "b", "key"),
  );
  const key = (income) =>
    identity(prepare("calculation", "US", { income }), "a", "key");
  assert.notEqual(await key(100), await key(100.01));
  assert.throws(() => workspace("GB", "INR"));
  for (const [c, v] of Object.entries(currencies))
    assert.equal(workspace(c.toLowerCase(), v), c);
});
test("strict syntax and checksums before cache or provider", async () => {
  for (const [c, id] of Object.entries({
    AU: "51824753556",
    IN: "27AAPFU0939F1ZV",
    SG: "200312345A",
    US: "123456789",
    AE: "100123456789012",
    GB: "123456789",
    CA: "123456789RT0001",
  })) {
    assert.ok(validId(c, id), c);
    const p = prepare("validation", c, {
      taxId: id.slice(0, -1) + (c === "AU" ? "7" : c === "IN" ? "A" : "!"),
    });
    const m = metadata();
    const out = await execute(p, {}, false, m, empty, empty);
    assert.equal(out.valid, false);
    assert.equal(m.cache_status, "LOCAL_REJECTED");
  }
});
test("provider evidence, year and identity checks", () => {
  const au = prepare("validation", "AU", { taxId: "AU 51 824 753 556" });
  const spec = AvatcadoValidationAdapter(au, "avat_live_fixture");
  const response = {
    meta: { source: "abr", source_status: "live", cached: false, stale: false },
    data: {
      valid: true,
      country_code: "AU",
      vat_number: "AU51824753556",
      company: { name: "discard" },
    },
  };
  assert.deepEqual(spec.parse(response), {
    valid: true,
    validation_level: "LIVE_REGISTRY_VERIFIED",
  });
  assert.throws(() =>
    spec.parse({ ...response, meta: { ...response.meta, stale: true } }),
  );
  assert.throws(() => AvatcadoValidationAdapter(au, "avat_test_fixture"));
  const p = prepare("rate", "CA", {
    postalCode: "K1A 0B1",
    effectiveDate: "2026-06-07",
  });
  const ca = TaxAutomatorAdapter(p, "fixture", "project");
  const rate = {
    country_code: "CA",
    zip_code: p.postal,
    project_id: "project",
    state_code: "ON",
    effective_period: "[2026-06-07,2026-06-08)",
    total_rate: 0.13,
  };
  assert.equal(ca.parse(rate).rate_percent, 13);
  assert.equal(ca.init.headers["X-TA-Origin"], "https://plivex.in");
  assert.equal(ca.parse({...rate, effective_period:"[2026-06-07,)"}).rate_percent,13);
  assert.throws(() => ca.parse({ ...rate, project_id: "other" }));
  assert.throws(
    () =>
      RelTaxAdapter(
        prepare("calculation", "GB", {
          income: 60000,
          region: "england",
          taxYear: 2025,
        }),
      ).parse({
        country: "gb",
        currency: "GBP",
        taxYear: 2026,
        input: { income: 60000, region: "england", incomePeriod: "yearly" },
        monthly: {},
        yearly: {},
      }),
    /UNSUPPORTED_TAX_YEAR/,
  );
});
test("PostgreSQL vault lifecycle, leases, budgets, fallback and append-only audit", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(
    "create role anon;create role authenticated;create role service_role;create schema global;create table global.tax_rule_versions(country_code text,currency_code text,status text,effective_from date,effective_to date,jurisdiction_id text,tax_code text,version text,treatment text,reviewed_on date,reviewed_by text,source_url text,components jsonb);create table workspace_settings(workspace_id text,country_code text,currency_code text,created_at timestamptz,updated_at timestamptz);create table business_profile(workspace_id text,name text,tax_registration_status text)",
  );
  const dir = new URL("../migrations/", import.meta.url);
  for (const name of fs
    .readdirSync(dir)
    .filter((n) => /^202612(15000[45]|18134713|18135057)/.test(n))
    .sort())
    await db.exec(fs.readFileSync(new URL(name, dir), "utf8"));
  const one = async (sql, ...params) => (await db.query(sql, params)).rows[0];
  const key = await identity(gb, "tenant", "secret"),
    token = crypto.randomUUID();
  const read = () =>
    one(
      "select *,fetched_at::text as fetched_at from api_cache_vault where cache_key=$1",
      key,
    );
  const reserve = (provider, cap) =>
    one(
      "select * from increment_api_usage($1,to_char(now() at time zone 'UTC','YYYY-MM'),$2)",
      provider,
      cap,
    );
  const v = {
    read,
    async hit() {
      return (await one("select increment_cache_hit($1) ok", key)).ok;
    },
    async claim(seen, force) {
      return (
        await one(
          "select tax_vault_claim('tenant','avatcado',$1,'GB','rate',$2,$3,$4) ok",
          key,
          token,
          seen,
          force,
        )
      ).ok;
    },
    async save(data, hash) {
      await one(
        "select * from api_cache_vault_store(md5('tenant')::uuid,'avatcado',$1,$1,$2,$3,$4)",
        key,
        JSON.stringify(data),
        hash,
        token,
      );
      return read();
    },
    async release() {
      await one(
        "select api_cache_vault_release_refresh(md5('tenant')::uuid,'avatcado',$1,$2)",
        key,
        token,
      );
    },
    reserve: (cap) => reserve("avatcado", cap),
  };
  let calls = 0,
    rate = 20,
    failure = null;
  const send = async (url, { signal }) => {
    calls++;
    if (failure === "timeout") {
      await new Promise((resolve) => setTimeout(resolve, 10));
      signal.throwIfAborted();
    }
    if (failure) return new Response(null, { status: failure });
    return Response.json({
      data: { standard_rate: rate, country_code: "GB", currency: "GBP" },
      meta: { request_id: crypto.randomUUID() },
    });
  };
  const run = async () => {
    const m = metadata();
    m.provider = "avatcado";
    m.cache_key = key;
    const data = await execute(
      gb,
      v,
      false,
      m,
      () => AvatcadoRatesAdapter(gb, "fixture"),
      empty,
      (s, r) => request(s, r, send, async () => {}, 5),
    );
    const log = audit("tenant", "rate", "GB", m, null);
    await one(
      "insert into audit_logs(workspace_id,domain,country_code,cache_key,provider,source_type,cache_status,degraded,quota_remaining,latency_ms,metadata) select workspace_id,domain,country_code,cache_key,provider,source_type,cache_status,degraded,quota_remaining,latency_ms,metadata from jsonb_populate_record(null::audit_logs,$1)",
      JSON.stringify(log),
    );
    return { ...m, data };
  };
  const expire = () =>
    db.exec(
      "update api_cache_vault set expires_at=now()-interval '1 second';update api_usage_monthly set window_start=null",
    );
  assert.equal(await v.claim(null, false), true);
  assert.equal(await v.claim(null, false), false);
  await v.release();
  assert.equal((await run()).cache_status, "MISS_REFRESHED");
  assert.equal((await run()).cache_status, "HIT_FRESH");
  assert.equal(calls, 1);
  assert.equal(Number((await read()).hit_count), 1);
  for (const next of [20, 21]) {
    await expire();
    rate = next;
    const old = await read();
    assert.equal((await run()).value_changed, next === 21);
    const current = await read();
    assert.deepEqual(current.previous_payload, old.response_payload);
    assert.equal(current.previous_hash, old.payload_hash);
    assert.equal(current.response_payload.rate_percent, next);
    assert.ok(
      (
        await one(
          "select expires_at=last_verified_at+interval '30 days' ok from api_cache_vault",
        )
      ).ok,
    );
  }
  for (failure of [429, 500, "timeout"]) {
    await expire();
    const prev = calls;
    const out = await run();
    assert.equal(out.cache_status, "FALLBACK_STALE");
    assert.equal(out.degraded, true);
    assert.equal(out.data.rate_percent, 21);
    assert.equal(calls, prev + 3);
  }
  await db.exec("update api_usage_monthly set request_count=quota_limit");
  const count = calls;
  assert.equal((await run()).stale_reason, "QUOTA_EXHAUSTED");
  assert.equal(calls, count);
  assert.equal(
    (await reserve("avatcado_validation", 99999)).quota_remaining,
    499,
  );
  await db.exec(
    "update api_usage_monthly set request_count=499 where provider='avatcado_validation'",
  );
  assert.equal(
    (await reserve("avatcado_validation", 99999)).soft_warning,
    true,
  );
  assert.equal((await reserve("avatcado_validation", 99999)).allowed, false);
  for (const sql of [
    "delete from audit_logs",
    "truncate audit_logs",
    "update audit_logs set degraded=false",
  ])
    await assert.rejects(db.exec(sql), /APPEND_ONLY/);
  assert.equal((await one("select count(*)::int n from audit_logs")).n, 8);
});
test("no prior payload fails closed and no secret or raw ID reaches audit", async () => {
  const p = prepare("validation", "AU", { taxId: "51824753556" });
  const m = metadata();
  m.provider = p.provider;
  m.cache_key = await identity(p, "tenant", "secret");
  let released = false;
  await assert.rejects(
    execute(
      p,
      {
        read: async () => null,
        claim: async () => true,
        reserve: async () => ({
          allowed: false,
          quota_remaining: 0,
          soft_warning: true,
          reason: "QUOTA_EXHAUSTED",
        }),
        release: async () => {
          released = true;
        },
      },
      false,
      m,
      () => AvatcadoValidationAdapter(p, "avat_live_fixture"),
      empty,
    ),
    /QUOTA_EXHAUSTED/,
  );
  assert.ok(released);
  assert.doesNotMatch(
    JSON.stringify(audit("tenant", p.domain, p.c, m, "QUOTA_EXHAUSTED")),
    /51824753556|secret|avat_live/,
  );
});
test("seven countries use the expected rate and validation providers", () => {
  const samples = {
    IN: ["GST_18", "local"],
    US: ["30301", "taxautomator"],
    GB: ["", "avatcado"],
    CA: ["K1A 0B1", "taxautomator"],
    AE: ["", "local"],
    SG: ["", "local"],
    AU: ["", "avatcado"],
  };
  for (const [c, [value, provider]] of Object.entries(samples)) {
    assert.equal(
      prepare("rate", c, { postalCode: value, taxCode: value }).provider,
      provider,
    );
    assert.equal(
      prepare("calculation", c, {
        income: 60000,
        region: c === "GB" ? "england" : c === "CA" ? "ON" : "",
      }).provider,
      "rel_tax",
    );
  }
  assert.equal(
    prepare("validation", "GB", { taxId: "GB123456789" }).provider,
    "avatcado_validation",
  );
  assert.equal(
    prepare("validation", "IN", { taxId: "27AAPFU0939F1ZV" }).provider,
    "local",
  );
});
