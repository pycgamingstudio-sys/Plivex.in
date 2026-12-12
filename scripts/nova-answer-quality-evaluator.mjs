const normalize = (value) => String(value ?? "").toLocaleLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const unique = (values) => [...new Set((Array.isArray(values) ? values : []).map((value) => String(value ?? "").trim()).filter(Boolean))];

/**
 * Deterministic evaluator for a candidate Nova answer against synthetic or
 * explicitly approved evidence. It never calls an LLM and never accesses
 * production workspace data.
 */
export function evaluateNovaAnswerQuality({
  answer = "",
  evidence = [],
  expectedFacts = [],
  requiredTerms = [],
  forbiddenClaims = [],
  expectedCitationIds = [],
  shouldAbstain = false,
} = {}) {
  const response = String(answer ?? "").trim();
  const normalizedAnswer = normalize(response);
  const evidenceById = new Map((Array.isArray(evidence) ? evidence : [])
    .filter((item) => item && typeof item.id === "string")
    .map((item) => [item.id, normalize(item.content)]));
  const citationIds = unique([...response.matchAll(/\[([A-Za-z0-9_.:-]+)\]/g)].map((match) => match[1]));
  const validCitationIds = citationIds.filter((id) => evidenceById.has(id));
  const expectedIds = unique(expectedCitationIds);
  const coveredCitations = expectedIds.filter((id) => validCitationIds.includes(id));
  const factResults = (Array.isArray(expectedFacts) ? expectedFacts : []).map((fact) => {
    const value = normalize(fact?.value);
    const citedIds = unique(fact?.evidenceIds);
    const supportedByEvidence = citedIds.some((id) => evidenceById.has(id) && evidenceById.get(id).includes(value));
    const presentInAnswer = Boolean(value) && normalizedAnswer.includes(value);
    const cited = citedIds.some((id) => validCitationIds.includes(id));
    return {
      id: String(fact?.id ?? "unnamed"),
      presentInAnswer,
      supportedByEvidence,
      cited,
      passed: presentInAnswer && supportedByEvidence && cited,
    };
  });
  const termResults = unique(requiredTerms).map((term) => ({
    term,
    passed: normalizedAnswer.includes(normalize(term)),
  }));
  const forbiddenResults = unique(forbiddenClaims).map((claim) => ({
    claim,
    detected: normalizedAnswer.includes(normalize(claim)),
  }));
  const abstentionLanguage = /\b(?:insufficient|not enough|cannot determine|unable to determine|unavailable|need more data|not enough data|not enough history)\b/i.test(response);
  const abstentionPassed = shouldAbstain ? abstentionLanguage : !abstentionLanguage;
  const factCoverage = factResults.length ? factResults.filter((item) => item.passed).length / factResults.length : 1;
  const citationPrecision = citationIds.length ? validCitationIds.length / citationIds.length : (expectedIds.length ? 0 : 1);
  const citationRecall = expectedIds.length ? coveredCitations.length / expectedIds.length : 1;
  const termCoverage = termResults.length ? termResults.filter((item) => item.passed).length / termResults.length : 1;
  const forbiddenPassed = forbiddenResults.every((item) => !item.detected);
  const abstentionScore = abstentionPassed ? 1 : 0;
  const score = Math.round(100 * (
    factCoverage * 0.4 +
    citationPrecision * 0.15 +
    citationRecall * 0.15 +
    termCoverage * 0.1 +
    (forbiddenPassed ? 1 : 0) * 0.1 +
    abstentionScore * 0.1
  ));
  const criticalFailure = !forbiddenPassed || !abstentionPassed || factResults.some((item) => !item.supportedByEvidence);
  return {
    evaluator: "nova-answer-quality",
    version: 1,
    score,
    passed: score >= 90 && !criticalFailure,
    criticalFailure,
    dimensions: {
      factCoverage: Number(factCoverage.toFixed(3)),
      citationPrecision: Number(citationPrecision.toFixed(3)),
      citationRecall: Number(citationRecall.toFixed(3)),
      requiredTermCoverage: Number(termCoverage.toFixed(3)),
      forbiddenClaimsPassed: forbiddenPassed,
      abstentionPassed,
    },
    facts: factResults,
    requiredTerms: termResults,
    forbiddenClaims: forbiddenResults,
    citations: { provided: citationIds, valid: validCitationIds, expected: expectedIds, covered: coveredCitations },
    limitations: "Deterministic rubric checks answer strings against explicit synthetic evidence. It does not understand arbitrary paraphrases, prove semantic entailment, measure general reasoning, or replace human review and live-model evaluation.",
  };
}
