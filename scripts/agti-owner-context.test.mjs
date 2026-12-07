import test from "node:test";
import assert from "node:assert/strict";
import { buildAgtiOwnerContext, readAgtiAssuranceLevel, shouldLoadAgtiOwnerContext } from "../supabase/functions/_shared/agti-owner-context.mjs";
function token(payload) { return "header." + Buffer.from(JSON.stringify(payload)).toString("base64url") + ".signature"; }
test("AGTI context requires the exact owner identity, AAL2 and a tax-related message", () => {
  assert.equal(shouldLoadAgtiOwnerContext({ userId:"owner", ownerUserId:"owner", assuranceLevel:"aal2", message:"Analyze global tax changes" }), true);
  assert.equal(shouldLoadAgtiOwnerContext({ userId:"member", ownerUserId:"owner", assuranceLevel:"aal2", message:"Analyze global tax changes" }), false);
  assert.equal(shouldLoadAgtiOwnerContext({ userId:"owner", ownerUserId:"owner", assuranceLevel:"aal1", message:"Analyze global tax changes" }), false);
  assert.equal(shouldLoadAgtiOwnerContext({ userId:"owner", ownerUserId:"owner", assuranceLevel:"aal2", message:"How many invoices are overdue?" }), false);
  assert.equal(shouldLoadAgtiOwnerContext({ userId:"owner", ownerUserId:"owner", assuranceLevel:"aal2", message:"यह काम कर दो" }), false);
});
test("reads only the assurance claim from a bearer JWT payload", () => {
  assert.equal(readAgtiAssuranceLevel("Bearer " + token({aal:"aal2"})), "aal2");
  assert.equal(readAgtiAssuranceLevel("Bearer " + token({aal:"aal1"})), "aal1");
  assert.equal(readAgtiAssuranceLevel("invalid"), null);
});
test("owner context is bounded and exposes only source evidence fields", () => {
  const result = buildAgtiOwnerContext({sources:[{countryCode:"IN",authority:"CBIC",sourceUrl:"https://cbic-gst.gov.in/"}],candidates:[{countryCode:"IN",authority:"CBIC",sourceUrl:"https://cbic-gst.gov.in/",sourceExcerpt:"A".repeat(3000),preliminaryAnalysis:{candidateType:"possible_rate_reference",possibleRates:["18%"],possibleDates:["2026-04-01"]}}]});
  assert.equal(result.sources.length,1);
  assert.equal(result.pendingCandidates.length,1);
  assert.equal(result.candidatesIncluded,1);
  assert.equal(result.pendingCandidates[0].sourceExcerpt.length,1000);
  assert.equal(result.pendingCandidates[0].preliminaryAnalysis.possibleRates[0],"18%");
  assert.match(result.limitation,/No tax rules are published/);
  assert.equal(buildAgtiOwnerContext(null),null);
});
