import test from "node:test";
import assert from "node:assert/strict";
import { resolveBrandingPlan } from "../../lib/planBranding.js";
const now = Date.parse("2026-12-05T00:00:00Z");
const expiresAt = "2026-12-06T00:00:00Z";
test("only verified unexpired paid plans get branding", () => {
  for (const plan of ["basic", "pro", "enterprise"]) {
    const input = {plan, expiresAt, verified: true, now};
    assert.equal(resolveBrandingPlan(input), plan === "enterprise" ? "pro" : plan);
    assert.equal(resolveBrandingPlan({...input, verified:false}), "free");
    assert.equal(resolveBrandingPlan({...input, now:Date.parse(expiresAt)}), "free");
    assert.equal(resolveBrandingPlan({...input, expiresAt:null}), "free");
  }
  assert.equal(resolveBrandingPlan({plan:"free",expiresAt,verified:true,now}), "free");
});
