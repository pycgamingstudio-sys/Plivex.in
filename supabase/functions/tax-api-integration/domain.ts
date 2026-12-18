import {
  canonicalJson,
  normalizeTaxRequest,
  sha256Hex,
} from "../_shared/tax-api-integration-core.mjs";
export { canonicalJson, sha256Hex as computeSha256 };
export const currencies = {
  IN: "INR",
  US: "USD",
  GB: "GBP",
  CA: "CAD",
  AE: "AED",
  SG: "SGD",
  AU: "AUD",
} as const;
export type Country = keyof typeof currencies;
export type Domain = "rate" | "validation" | "calculation";
export type Obj = Record<string, unknown>;
export type Payload = {
  rate_percent: number;
  state_code?: string;
  effective_period?: string;
  tax_code?: string;
} | {
  valid: boolean;
  validation_level:
    | "LOCAL_FORMAT_ONLY"
    | "LIVE_REGISTRY_VERIFIED"
    | "LIVE_REGISTRY_REJECTED";
} | {
  tax_year: number;
  currency: string;
  yearly: Record<string, number>;
  monthly: Record<string, number>;
  estimate: true;
};
export const caps = {
  taxautomator: 10000,
  avatcado: 100000,
  avatcado_validation: 500,
  rel_tax: 10000,
};
export type Provider = keyof typeof caps | "local";
export class Fault extends Error {
  readonly status: number;
  constructor(code: string, status = 400) {
    super(code);
    this.status = status;
  }
}
export const object = (v: unknown): v is Obj =>
  !!v && typeof v === "object" && !Array.isArray(v);
export const upper = (v: unknown) =>
  typeof v === "string" ? v.trim().toUpperCase() : "";
export const compact = (v: unknown) => upper(v).replace(/[\s-]/g, "");
export function workspace(country: unknown, currency: unknown) {
  const c = upper(country) as Country;
  if (!Object.hasOwn(currencies, c) || currencies[c] !== upper(currency)) {
    throw new Fault("WORKSPACE_MISMATCH", 409);
  }
  return c;
}
export function buildCacheKey(
  { domain, countryCode, regionOrId, taxYear, amountBucket }: {
    domain: Domain;
    countryCode: string;
    regionOrId?: string;
    taxYear?: number | null;
    amountBucket?: string | number | null;
  },
) {
  return sha256Hex({
    domain,
    countryCode: upper(countryCode),
    regionOrId: compact(regionOrId),
    taxYear: taxYear ?? null,
    amountBucket: amountBucket == null ? null : String(amountBucket).trim(),
  });
}
export function validId(c: Country, s: string) {
  switch (c) {
    case "AU":
      return /^\d{11}$/.test(s) &&
        [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19].reduce(
                (n, w, i) => n + w * (Number(s[i]) - (i === 0 ? 1 : 0)),
                0,
              ) % 89 === 0;
    case "IN": {
      if (
        !/^(?:0[1-9]|[12]\d|3[0-8]|97)[A-Z]{3}[ABCFGHJLPT][A-Z]\d{4}[A-Z][1-9A-Z]Z[A-Z0-9]$/
          .test(s)
      ) return false;
      const sum = [...s.slice(0, 14)].reduce((n, ch, i) => {
        const p = parseInt(ch, 36) * (1 + i % 2);
        return n + Math.floor(p / 36) + p % 36;
      }, 0);
      return (sum + parseInt(s[14], 36)) % 36 === 0;
    }
    case "CA":
      return /^\d{9}(?:RT\d{4})?$/.test(s) && !s.startsWith("000000000");
    case "US":
      return /^\d{9}$/.test(s) && s !== "000000000";
    case "AE":
      return /^1\d{14}$/.test(s);
    case "GB":
      return /^(?:\d{9}(?:\d{3})?|GD[0-4]\d{2}|HA[5-9]\d{2})$/.test(s) &&
        !s.startsWith("000000000");
    case "SG":
      return /^(?:\d{8,9}[A-Z]|[STFRG]\d{2}[A-Z]{2}\d{4}[A-Z]|M[0-9A-Z]\d{7}[A-Z])$/
        .test(s);
  }
}
export function prepare(domain: Domain, c: Country, raw: Obj) {
  const today = new Date().toISOString().slice(0, 10);
  const id = compact(raw.taxId ?? raw.tax_id).replace(
    c === "AU" ? /^AU/ : c === "GB" ? /^GB/ : /^$/,
    "",
  );
  if (domain === "validation" && (!id || id.length > 32)) {
    throw new Fault("ID_REQUIRED");
  }
  let input: ReturnType<typeof normalizeTaxRequest>;
  try {
    input = normalizeTaxRequest({
      countryCode: c,
      ...(domain === "calculation" ? raw : domain === "rate"
        ? {
          postalCode: compact(raw.postalCode ?? raw.postal_code ?? raw.zip),
          effectiveDate: raw.effectiveDate,
          taxYear: raw.taxYear ?? raw.tax_year,
        }
        : {}),
    });
  } catch {
    throw new Fault("INVALID_INPUT");
  }
  let provider: Provider = "local";
  const postal = compact(input.postalCode);
  const code = upper(raw.taxCode);
  const date = input.effectiveDate || today;
  const options: Obj = { ...input.calculation };
  if (domain === "rate") {
    if (input.taxYear != null) throw new Fault("RATE_DATE_REQUIRED");
    if (c === "US" || c === "CA") {
      if (
        !(c === "US"
          ? /^\d{5}$/
          : /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTVWXYZ]\d[ABCEGHJ-NPRSTVWXYZ]\d$/)
          .test(postal)
      ) throw new Fault("POSTAL_CODE_REQUIRED");
      provider = "taxautomator";
    } else if (c === "AU" || c === "GB") {
      if (date !== today) throw new Fault("CURRENT_RATES_ONLY");
      provider = "avatcado";
    } else if (c === "IN" && !/^GST_(0|5|12|18|28)$/.test(code)) {
      throw new Fault("SELECT_GST_SLAB");
    }
  } else if (domain === "validation") {
    if (
      validId(c, id) && (c === "AU" || c === "GB" && /^\d{9}(\d{3})?$/.test(id))
    ) provider = "avatcado_validation";
  } else {
    if (
      !input.income || !/^\d{1,12}(\.\d{1,2})?$/.test(input.income) ||
      !["string", "number"].includes(typeof raw.income)
    ) throw new Fault("INVALID_INCOME");
    if ((c === "GB" || c === "CA") && !input.region) {
      throw new Fault("REGION_REQUIRED");
    }
    for (const [k, v] of Object.entries(options)) {
      if (
        typeof v === "string" && !/^[a-zA-Z0-9_-]{1,40}$/.test(v) ||
        k === "incomePeriod" && v !== "yearly"
      ) throw new Fault("INVALID_OPTION");
    }
    options.incomePeriod = "yearly";
    provider = "rel_tax";
  }
  return {
    domain,
    c,
    id,
    provider,
    postal,
    code,
    date,
    requestedDate: input.effectiveDate,
    options,
    income: Number(input.income),
    year: input.taxYear,
  };
}
export type Plan = ReturnType<typeof prepare>;
