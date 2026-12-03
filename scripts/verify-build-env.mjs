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
  if (process.env.VITE_PADDLE_ENV === "production") {
    const paddleToken = process.env.VITE_PADDLE_CLIENT_TOKEN || "";
    assert.ok(paddleToken.startsWith("live_"), "Unified production build requires a Paddle live client-side token");
    assert.ok(bundle.includes(paddleToken), "Built assets do not contain the configured Paddle client-side token");
    assert.ok(indexHtml.includes(paddleToken), "Built HTML does not contain the configured Paddle runtime token");
    assert.ok(indexHtml.includes("production"), "Built HTML is missing the Paddle production runtime setting");
    const paddleTokenAsset = assets.find((asset) => asset.includes(paddleToken));
    assert.ok(paddleTokenAsset, "Built assets do not contain the configured Paddle client-side token");
    assert.ok(paddleTokenAsset.includes("production"), "Paddle token asset is missing its production environment setting");
  }
  assert.equal(vars.VITE_APP_EDITION, "unified", "Production Worker config must select the unified edition");
  assert.match(indexHtml, /<meta name="plivex-build-edition" content="unified"\s*\/>/, "Production HTML must be compiled as the unified edition");
  assert.ok(bundle.includes("global-auth-context"), "Unified build must include runtime Global workspace resolution");
  assert.ok(bundle.includes("india"), "Unified build must retain the India workspace path");
}

console.log(`PASS: ${buildEdition} app assets match the ${edition} Worker configuration (values redacted)`);
