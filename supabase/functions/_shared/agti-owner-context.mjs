const TAX_INTENT = /\b(?:tax|gst|vat|hst|sales tax|corporate tax|income tax|tax rule|tax rules|tax rate|tax rates|tax analysis|global tax)\b|कर|टैक्स|जीएसटी/i;

export function readAgtiAssuranceLevel(authorization) {
  if (typeof authorization !== "string" || !authorization.startsWith("Bearer ")) return null;
  try {
    const token = authorization.slice(7);
    const part = token.split(".")[1];
    if (!part) return null;
    const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=")));
    return typeof payload?.aal === "string" ? payload.aal : null;
  } catch {
    return null;
  }
}

export function shouldLoadAgtiOwnerContext({ userId, ownerUserId, assuranceLevel, message } = {}) {
  return typeof userId === "string" && userId.length > 0
    && typeof ownerUserId === "string" && ownerUserId.length > 0
    && userId === ownerUserId
    && assuranceLevel === "aal2"
    && typeof message === "string"
    && TAX_INTENT.test(message);
}

export function buildAgtiOwnerContext(queue) {
  if (!queue || typeof queue !== "object" || Array.isArray(queue)) return null;
  const sources = Array.isArray(queue.sources) ? queue.sources.slice(0, 14).map((source) => ({
    countryCode: String(source?.countryCode || "").slice(0, 3),
    authority: String(source?.authority || "").slice(0, 120),
    category: String(source?.category || "").slice(0, 80),
    sourceUrl: String(source?.sourceUrl || "").slice(0, 500),
    lastCheckedAt: source?.lastCheckedAt || null,
    lastHttpStatus: source?.lastHttpStatus || null
  })) : [];
  const candidates = Array.isArray(queue.candidates) ? queue.candidates.slice(0, 8).map((candidate) => ({
    countryCode: String(candidate?.countryCode || "").slice(0, 3),
    jurisdiction: String(candidate?.jurisdiction || "").slice(0, 80),
    authority: String(candidate?.authority || "").slice(0, 120),
    category: String(candidate?.category || "").slice(0, 80),
    sourceUrl: String(candidate?.sourceUrl || "").slice(0, 500),
    detectedAt: candidate?.detectedAt || null,
    documentTitle: String(candidate?.documentTitle || "").slice(0, 180),
    sourceExcerpt: String(candidate?.sourceExcerpt || "").slice(0, 1400),
    preliminaryAnalysis: candidate?.preliminaryAnalysis && typeof candidate.preliminaryAnalysis === "object"
      ? {
          candidateType: String(candidate.preliminaryAnalysis.candidateType || "").slice(0, 80),
          matchedKeywords: Array.isArray(candidate.preliminaryAnalysis.matchedKeywords) ? candidate.preliminaryAnalysis.matchedKeywords.slice(0, 8).map((value) => String(value).slice(0, 40)) : [],
          possibleRates: Array.isArray(candidate.preliminaryAnalysis.possibleRates) ? candidate.preliminaryAnalysis.possibleRates.slice(0, 8).map((value) => String(value).slice(0, 30)) : [],
          possibleDates: Array.isArray(candidate.preliminaryAnalysis.possibleDates) ? candidate.preliminaryAnalysis.possibleDates.slice(0, 8).map((value) => String(value).slice(0, 30)) : [],
          noticeReferences: Array.isArray(candidate.preliminaryAnalysis.noticeReferences) ? candidate.preliminaryAnalysis.noticeReferences.slice(0, 8).map((value) => String(value).slice(0, 60)) : [],
          limitation: String(candidate.preliminaryAnalysis.limitation || "").slice(0, 240)
        }
      : null
  })) : [];
  return {
    scope: "owner-only official-source monitoring evidence",
    sources,
    pendingCandidates: candidates,
    pendingCandidateCount: candidates.length,
    limitation: "This is a bounded source-change review queue, not a complete tax-law database or legal opinion. No tax rules are published by this context."
  };
}
