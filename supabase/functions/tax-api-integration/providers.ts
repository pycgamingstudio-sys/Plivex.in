import {
  buildAvatcadoRatesUrl,
  buildTaxAutomatorRatesUrl,
} from "../_shared/tax-api-integration-core.mjs";
import {
  compact,
  currencies,
  Fault,
  type Obj,
  object,
  type Payload,
  type Plan,
  upper,
} from "./domain.ts";
export type RequestSpec = {
  url: string;
  init: RequestInit;
  parse: (r: Obj) => Payload;
};
const invalid = (): never => {
  throw new Fault("INVALID_PROVIDER_RESPONSE", 502);
};
function bearer(key: string | undefined) {
  if (!key) throw new Fault("PROVIDER_NOT_CONFIGURED", 503);
  return { headers: { Authorization: "Bearer " + key } };
}
function number(v: unknown) {
  if (typeof v !== "number" || !Number.isFinite(v)) return invalid();
  return v;
}
export function TaxAutomatorAdapter(
  p: Plan,
  key: string | undefined,
  project: string | undefined,
): RequestSpec {
  if (!project) throw new Fault("PROJECT_NOT_CONFIGURED", 503);
  const url = new URL(buildTaxAutomatorRatesUrl(p.postal, p.date));
  if (p.c === "CA") url.searchParams.set("country", "CA");
  return {
    url: String(url),
    init: { headers: { ...bearer(key).headers, "X-TA-Origin": "https://plivex.in" } },
    parse(r) {
      if (r.project_id !== project) {
        throw new Fault("PROJECT_NOT_VERIFIED", 502);
      }
      const period = String(r.effective_period),
        m = /^\[(\d{4}-\d\d-\d\d),(\d{4}-\d\d-\d\d)?\)$/.exec(period);
      const rate = number(r.total_rate);
      if (
        !m || p.date < m[1] || (m[2] && p.date >= m[2]) || r.country_code !== p.c ||
        compact(r.zip_code) !== p.postal ||
        !(/^[A-Z]{2}$/).test(upper(r.state_code)) || rate < 0 || rate > 1
      ) return invalid();
      return {
        rate_percent: Number((rate * 100).toFixed(8)),
        state_code: upper(r.state_code),
        effective_period: period,
      };
    },
  };
}
export function AvatcadoRatesAdapter(
  p: Plan,
  key: string | undefined,
): RequestSpec {
  return {
    url: buildAvatcadoRatesUrl(p.c),
    init: bearer(key),
    parse({ data }) {
      if (
        !object(data) || data.country_code !== p.c ||
        data.currency !== currencies[p.c]
      ) return invalid();
      const rate = number(data.standard_rate);
      if (rate <= 0 || rate > 100) return invalid();
      return { rate_percent: rate };
    },
  };
}
export function AvatcadoValidationAdapter(
  p: Plan,
  key: string | undefined,
): RequestSpec {
  if (!key?.startsWith("avat_live_")) throw new Fault("LIVE_KEY_REQUIRED", 503);
  const vat = p.c + p.id;
  const url = new URL("https://api.avatcado.com/v1/validate");
  url.searchParams.set("vat_number", vat);
  url.searchParams.set("cache", "false");
  return {
    url: String(url),
    init: bearer(key),
    parse({ data, meta }) {
      if (
        !object(data) || !object(meta) || meta.mode === "test" ||
        meta.source !== (p.c === "AU" ? "abr" : "hmrc") ||
        meta.source_status !== "live" || meta.stale !== false ||
        meta.cached !== false || data.country_code !== p.c ||
        compact(data.vat_number) !== vat || typeof data.valid !== "boolean"
      ) return invalid();
      return {
        valid: data.valid,
        validation_level: data.valid
          ? "LIVE_REGISTRY_VERIFIED"
          : "LIVE_REGISTRY_REJECTED",
      };
    },
  };
}
export function RelTaxAdapter(p: Plan): RequestSpec {
  return {
    url: "https://rel.tax/v1/calculate/" + p.c.toLowerCase(),
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ income: p.income, ...p.options }),
    },
    parse(r) {
      if (
        upper(r.country) !== p.c || r.currency !== currencies[p.c] ||
        !object(r.input) || r.input.income !== p.income ||
        !Number.isInteger(r.taxYear) || !object(r.yearly) || !object(r.monthly)
      ) return invalid();
      for (const k of Object.keys(p.options)) {
        if (r.input[k] !== p.options[k]) return invalid();
      }
      const year = number(r.taxYear);
      if (p.year && p.year !== year) {
        throw new Fault("UNSUPPORTED_TAX_YEAR", 422);
      }
      function breakdown(row: Obj) {
        const gross = number(row.gross),
          net = number(row.net),
          deductions = number(row.totalDeductions);
        if (Math.abs(gross - net - deductions) > 0.05) return invalid();
        return Object.fromEntries(
          Object.entries(row).filter(([, v]) => typeof v === "number").map((
            [k, v],
          ) => [k, number(v)]),
        );
      }
      return {
        tax_year: year,
        currency: currencies[p.c],
        yearly: breakdown(r.yearly),
        monthly: breakdown(r.monthly),
        estimate: true,
      };
    },
  };
}
export const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));
export async function request(
  spec: RequestSpec,
  reserve: () => Promise<void>,
  send: typeof fetch = fetch,
  pause = wait,
  timeout = 5000,
) {
  for (let i = 0;; i++) {
    await reserve();
    const signal = AbortSignal.timeout(timeout);
    let retry = 250 * 2 ** i;
    try {
      const r = await send(spec.url, {
        ...spec.init,
        signal,
        redirect: "error",
      });
      if (!r.ok) {
        await r.body?.cancel();
        const after = r.headers.get("retry-after");
        if (after) {
          retry = Math.max(
            retry,
            /^\d+$/.test(after)
              ? Number(after) * 1000
              : Date.parse(after) - Date.now(),
          );
        }
        throw new Fault("UPSTREAM_" + r.status, r.status);
      }
      const data: unknown = await r.json();
      if (!object(data)) return invalid();
      return spec.parse(data);
    } catch (e) {
      const err = e instanceof Fault
        ? e
        : new Fault(signal.aborted ? "UPSTREAM_TIMEOUT" : "NETWORK_ERROR", 503);
      if (
        i >= 2 || retry > 2000 || !Number.isFinite(retry) ||
        e instanceof Fault &&
          !(err.status === 429 || err.status === 408 ||
            /^UPSTREAM_5/.test(err.message))
      ) throw err;
      await pause(retry + Math.random() * 100);
    }
  }
}
