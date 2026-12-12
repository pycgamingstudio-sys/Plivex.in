import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const requestedEdition = process.env.VITE_APP_EDITION || "india";
const edition = requestedEdition === "global" ? "global" : "india";
const buildEdition = requestedEdition === "unified" ? "unified" : edition;
const configPath = edition === "global" ? "wrangler.global.jsonc" : "wrangler.jsonc";
const config = JSON.parse(readFileSync(configPath, "utf8"));
const vars = config.vars || {};
const required = edition === "global"
  ? ["VITE_APP_EDITION", "VITE_SUPABASE_URL", "VITE_SUPABASE_ANON_KEY"]
  : ["VITE_SUPABASE_URL", "VITE_SUPABASE_ANON_KEY", "VITE_API_BASE_URL"];
const assetsDir = "dist/assets";
const assets = readdirSync(assetsDir)
  .filter((name) => /\.(?:js|css)$/.test(name))
  .map((name) => readFileSync(join(assetsDir, name), "utf8"));
const bundle = assets.join("\n");
const indexHtml = readFileSync("dist/index.html", "utf8");

for (const key of required) {
  const value = vars[key];
  assert.equal(typeof value, "string", `${configPath} is missing ${key}`);
  assert.ok(value.length > 0, `${configPath} has an empty ${key}`);
  assert.ok(bundle.includes(value), `Built assets do not contain configured ${key}`);
}

if (edition === "global") {
  assert.equal(config.name, "plivex-global", "Global build must target the isolated Worker");
  assert.ok(!bundle.includes("member-sync-flow.lovable.app"), "Global build must not embed the India API endpoint");
}

assert.ok(!bundle.includes("http://invalid.local"), "Build contains the invalid Supabase URL fallback");
assert.ok(!bundle.includes("missing-key"), "Build contains the missing Supabase key fallback");

if (buildEdition === "unified") {
  const paddleToken = vars.VITE_PADDLE_CLIENT_TOKEN || process.env.VITE_PADDLE_CLIENT_TOKEN || "";
  const paddleEnvironment = vars.VITE_PADDLE_ENV || process.env.VITE_PADDLE_ENV || "";
  assert.match(paddleToken, /^live_[A-Za-z0-9]{27}$/, "Unified production build requires a valid 27-character Paddle live client-side token");
  assert.equal(paddleEnvironment, "production", "Unified production build must use the Paddle production environment");

  // Verify all three runtime paths independently: HTML bootstrap, the exact
  // lazy-loaded payment-result module, and the aggregate application bundle.
  assert.ok(indexHtml.includes(`token: "${paddleToken}"`), "Built HTML runtime bootstrap is missing the configured Paddle token");
  assert.ok(indexHtml.includes('environment: "production"'), "Built HTML runtime bootstrap is missing Paddle production mode");
  assert.ok(bundle.includes(paddleToken), "Built assets do not contain the configured Paddle client-side token");
  const paymentResultChunk = assets.find((asset) => asset.includes("https://cdn.paddle.com/paddle/v2/paddle.js") && asset.includes("checkout.closed"));
  assert.ok(paymentResultChunk, "Built assets do not contain the Paddle payment-result module");
  assert.ok(paymentResultChunk.includes(paddleToken), "Paddle payment-result module is missing the configured client-side token");
  assert.ok(paymentResultChunk.includes("production"), "Paddle payment-result module is missing its production environment setting");

  assert.equal(vars.VITE_APP_EDITION, "unified", "Production Worker config must select the unified edition");
  assert.match(indexHtml, /<meta name="plivex-build-edition" content="unified"\s*\/>/, "Production HTML must be compiled as the unified edition");
  assert.ok(bundle.includes("global-auth-context"), "Unified build must include runtime Global workspace resolution");
  assert.ok(bundle.includes("india"), "Unified build must retain the India workspace path");
}

console.log(`PASS: ${buildEdition} app assets match the ${edition} Worker configuration (values redacted)`);
