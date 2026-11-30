import test from "node:test";
import assert from "node:assert/strict";
import { testIntegrationProvider, validateIntegrationCredentials } from "./integration-provider-checks.mjs";

test("provider credential validation only accepts supported fields", () => {
  assert.deepEqual(validateIntegrationCredentials("brevo", { api_key: "valid-key" }).ok, true);
  assert.equal(validateIntegrationCredentials("brevo", { api_key: "valid-key", secret: "extra" }).code, "UNSUPPORTED_CREDENTIAL_FIELD");
  assert.equal(validateIntegrationCredentials("shopify", { shop_domain: "https://store.myshopify.com/", access_token: "token" }).credentials.shop_domain, "store.myshopify.com");
  assert.equal(validateIntegrationCredentials("shopify", { shop_domain: "127.0.0.1", access_token: "token" }).code, "INVALID_SHOPIFY_DOMAIN");
  assert.equal(validateIntegrationCredentials("quickbooks", { token: "x" }).code, "PROVIDER_SETUP_NOT_SUPPORTED");
});

test("Brevo health check uses the official account endpoint and api-key header", async () => {
  let seen;
  const result = await testIntegrationProvider("brevo", { api_key: "test-key" }, async (url, init) => {
    seen = { url, headers: init.headers };
    return new Response(JSON.stringify({ companyName: "Example Co", user_id: 42 }), { status: 200 });
  });
  assert.equal(seen.url, "https://api.brevo.com/v3/account");
  assert.equal(seen.headers["api-key"], "test-key");
  assert.deepEqual(result, { ok: true, accountLabel: "Example Co", safeMetadata: { provider_user_id: 42 } });
});

test("Shopify connection test uses the selected shop host and GraphQL Admin API", async () => {
  let seen;
  const result = await testIntegrationProvider("shopify", { shop_domain: "demo.myshopify.com", access_token: "token" }, async (url, init) => {
    seen = { url, init };
    return new Response(JSON.stringify({ data: { shop: { name: "Demo", myshopifyDomain: "demo.myshopify.com" } } }), { status: 200 });
  });
  assert.match(seen.url, /^https:\/\/demo\.myshopify\.com\/admin\/api\/2026-10\/graphql\.json$/);
  assert.equal(seen.init.headers["X-Shopify-Access-Token"], "token");
  assert.equal(result.ok, true);
  assert.equal(result.accountLabel, "Demo");
});

test("provider failures are reduced to safe stable error codes", async () => {
  const result = await testIntegrationProvider("resend", { api_key: "test-key" }, async () => new Response("sensitive provider body", { status: 401 }));
  assert.deepEqual(result, { ok: false, errorCode: "PROVIDER_AUTH_REJECTED" });
});
