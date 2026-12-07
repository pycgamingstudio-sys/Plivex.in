import test from "node:test";
import assert from "node:assert/strict";
import { analyzeAgtiSourceChange } from "../supabase/functions/_shared/agti-source-analysis.mjs";

test("extracts bounded public text and tax-related signals without interpreting them as a rate change", () => {
  const result = analyzeAgtiSourceChange("<html><head><title>GST Notification 2026</title></head><body><script>ignore 99%</script><h1>GST rate update</h1><p>Effective date: 2026-04-01. Standard GST is 18% under Notification No. 12/2026.</p></body></html>");
  assert.equal(result.title, "GST Notification 2026");
  assert.match(result.excerpt, /GST rate update/);
  assert.deepEqual(result.signals.possibleRates, ["18%"]);
  assert.deepEqual(result.signals.possibleDates, ["2026-04-01"]);
  assert.match(result.signals.noticeReferences[0], /Notification No\. 12\/2026/i);
  assert.equal(result.signals.candidateType, "possible_rate_reference");
  assert.match(result.signals.limitation, /no tax rule is changed/);
});

test("removes scripts, bounds excerpt size and handles sources without tax keywords", () => {
  const result = analyzeAgtiSourceChange("<html><body><script>private fake content</script><p>General government publication.</p>" + "x".repeat(5000) + "</body></html>");
  assert.ok(result.excerpt.length <= 1800);
  assert.doesNotMatch(result.excerpt, /private fake content/);
  assert.equal(result.signals.candidateType, "general_content_change");
});

test("extracts several dates, rates and document identifiers with bounded arrays", () => {
  const result = analyzeAgtiSourceChange("VAT amendment. 5%, 10%, 15%. Effective 1 April 2027. Circular No. VAT/12/2027.");
  assert.equal(result.signals.possibleRates.length, 3);
  assert.equal(result.signals.possibleDates.length, 1);
  assert.equal(result.signals.noticeReferences.length, 1);
});
