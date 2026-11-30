const SHOPIFY_API_VERSION = "2026-10";

export const TESTABLE_INTEGRATION_PROVIDERS = Object.freeze({
  brevo: Object.freeze({ required: ["api_key"] }),
  resend: Object.freeze({ required: ["api_key"] }),
  shopify: Object.freeze({ required: ["shop_domain", "access_token"] }),
  stripe: Object.freeze({ required: ["secret_key"] }),
  paddle: Object.freeze({ required: ["api_key"] }),
});

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const nonEmpty = (value) => typeof value === "string" && value.trim().length > 0 && value.length <= 4096;

export function validateIntegrationCredentials(providerKey, credentials) {
  const definition = TESTABLE_INTEGRATION_PROVIDERS[providerKey];
  if (!definition || !isObject(credentials)) return { ok: false, code: "PROVIDER_SETUP_NOT_SUPPORTED" };
  const allowed = new Set(definition.required);
  if (Object.keys(credentials).some((key) => !allowed.has(key))) return { ok: false, code: "UNSUPPORTED_CREDENTIAL_FIELD" };
  if (definition.required.some((key) => !nonEmpty(credentials[key]))) return { ok: false, code: "REQUIRED_CREDENTIAL_MISSING" };
  if (providerKey === "shopify") {
    let domain = credentials.shop_domain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/$/, "");
    if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(domain)) return { ok: false, code: "INVALID_SHOPIFY_DOMAIN" };
    return { ok: true, credentials: { shop_domain: domain, access_token: credentials.access_token.trim() } };
  }
  const normalized = Object.fromEntries(definition.required.map((key) => [key, credentials[key].trim()]));
  return { ok: true, credentials: normalized };
}

function responseError(status) {
  if (status === 401 || status === 403) return "PROVIDER_AUTH_REJECTED";
  if (status === 429) return "PROVIDER_RATE_LIMITED";
  if (status >= 500) return "PROVIDER_UNAVAILABLE";
  return "PROVIDER_CHECK_FAILED";
}

async function request(fetcher, url, init) {
  let response;
  try {
    response = await fetcher(url, { ...init, signal: AbortSignal.timeout(10000) });
  } catch {
    return { ok: false, errorCode: "PROVIDER_UNREACHABLE" };
  }
  if (!response.ok) return { ok: false, errorCode: responseError(response.status) };
  let body = {};
  try { body = await response.json(); } catch { return { ok: false, errorCode: "PROVIDER_INVALID_RESPONSE" }; }
  return { ok: true, body };
}

export async function testIntegrationProvider(providerKey, credentials, fetcher = fetch) {
  const validated = validateIntegrationCredentials(providerKey, credentials);
  if (!validated.ok) return { ok: false, errorCode: validated.code };
  const c = validated.credentials;
  let result;

  if (providerKey === "brevo") {
    result = await request(fetcher, "https://api.brevo.com/v3/account", { headers: { "api-key": c.api_key, Accept: "application/json" } });
    if (result.ok) return { ok: true, accountLabel: String(result.body.companyName || result.body.email || "Brevo account").slice(0,160), safeMetadata: { provider_user_id: result.body.user_id ?? null } };
  } else if (providerKey === "resend") {
    result = await request(fetcher, "https://api.resend.com/domains", { headers: { Authorization: "Bearer " + c.api_key, Accept: "application/json" } });
    if (result.ok) return { ok: true, accountLabel: "Resend account", safeMetadata: { domain_count: Array.isArray(result.body.data) ? result.body.data.length : 0 } };
  } else if (providerKey === "shopify") {
    result = await request(fetcher, `https://${c.shop_domain}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": c.access_token },
      body: JSON.stringify({ query: "query PlivexConnectionCheck { shop { name myshopifyDomain } }" }),
    });
    if (result.ok && !result.body.errors?.length && result.body.data?.shop) {
      return { ok: true, accountLabel: String(result.body.data.shop.name || c.shop_domain).slice(0,160), safeMetadata: { shop_domain: c.shop_domain, myshopify_domain: result.body.data.shop.myshopifyDomain || c.shop_domain } };
    }
    if (result.ok) return { ok: false, errorCode: "PROVIDER_PERMISSION_OR_QUERY_ERROR" };
  } else if (providerKey === "stripe") {
    result = await request(fetcher, "https://api.stripe.com/v1/account", {
      headers: { Authorization: "Basic " + btoa(c.secret_key + ":"), Accept: "application/json" },
    });
    if (result.ok) return { ok: true, accountLabel: String(result.body.business_profile?.name || result.body.email || "Stripe account").slice(0,160), safeMetadata: { account_id: result.body.id || null, country: result.body.country || null, default_currency: result.body.default_currency || null } };
  } else if (providerKey === "paddle") {
    result = await request(fetcher, "https://api.paddle.com/products?per_page=1", {
      headers: { Authorization: "Bearer " + c.api_key, Accept: "application/json" },
    });
    if (result.ok) return { ok: true, accountLabel: "Paddle account", safeMetadata: { product_count_sampled: Array.isArray(result.body.data) ? result.body.data.length : 0 } };
  }

  return { ok: false, errorCode: result?.errorCode || "PROVIDER_CHECK_FAILED" };
}
