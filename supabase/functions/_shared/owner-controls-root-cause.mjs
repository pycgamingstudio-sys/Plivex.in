const ACTIONABLE = new Set(["Failed", "Degraded", "Stale", "Unavailable", "Not configured"]);

const RULES = Object.freeze({
  "Live System Health": {
    cause: "Public route checks are failing or their evidence is stale/unavailable.",
    next: "Inspect the failed route, HTTP status and incident timeline before changing infrastructure."
  },
  "Deep Website Scanner": {
    cause: "A public page, asset, browser-rendering check or scan evidence needs attention.",
    next: "Open the browser report and inspect the exact route/viewport failure."
  },
  "Button & Workflow Verification": {
    cause: "Interactive workflow evidence is missing or incomplete.",
    next: "Run the isolated Playwright workflow suite; do not treat route-only smoke tests as business-workflow proof."
  },
  "Invoice & Financial Verification": {
    cause: "Invoice regression evidence is missing, stale or failing; live settlement is outside this evidence scope.",
    next: "Inspect deterministic invoice/tax tests and separately reconcile provider settlement before financial sign-off."
  },
  "Security Operations Center": {
    cause: "The read-only security inventory found a warning/failure or has no recent evidence.",
    next: "Review the exact affected resource and Supabase advisor finding; do not bulk-change SECURITY DEFINER functions."
  },
  "Database Inspector": {
    cause: "Database connectivity, migration tracking, connection capacity or required-table RLS evidence needs review.",
    next: "Inspect the database diagnostic checks and migration state; RLS configuration alone does not prove tenant isolation."
  },
  "API Diagnostics": {
    cause: "One or more protected Edge Function authentication-boundary probes did not match the expected rejection.",
    next: "Inspect the endpoint and response class; test authenticated business operations separately."
  },
  "Customer Management": {
    cause: "Customer storage evidence is partial or unavailable; aggregate counts do not verify CRUD or tenant isolation.",
    next: "Use a disposable workspace to verify create/read/update/delete and cross-workspace denial before certifying this department."
  },
  "Revenue & Subscription Intelligence": {
    cause: "Subscription/payment ledger evidence indicates tampering, unverified applied events or missing data.",
    next: "Reconcile signed provider events against persisted records; keep totals separated by currency."
  },
  "Global Country Operations": {
    cause: "Country regression is degraded because one or more capabilities remain deliberately jurisdiction-gated.",
    next: "Complete the relevant jurisdiction and legal review before enabling issuance; do not bypass the guard."
  },
  "Autonomous Global Tax Intelligence (AGTI)": {
    cause: "Official-source monitoring is stale, unavailable or awaiting human review.",
    next: "Review the official source and candidate manually; a page change is not proof of a legal tax change."
  },
  "Nova AI Monitoring": {
    cause: "Nova telemetry is stale, unavailable or reports request/SLO/scheduled-task errors.",
    next: "Inspect redacted request metrics and task-run status; never expose prompts or message content."
  },
  "GitHub & Deployment Center": {
    cause: "CI, CodeQL or deployment evidence is missing, pending, failed or does not match the current main commit.",
    next: "Compare each workflow's head SHA with main and inspect the exact failed run."
  },
  "Performance Intelligence": {
    cause: "Available timing samples are partial, stale or show elevated latency.",
    next: "Collect authenticated business/API and database timings before setting performance targets."
  },
  "Notification Center": {
    cause: "The private in-app notification queue is degraded or unavailable.",
    next: "Inspect notification creation and status transitions; external email/SMS delivery is a separate integration."
  },
  "System Configuration": {
    cause: "The safe configuration inventory is incomplete or one or more required runtime variables are absent.",
    next: "Check secret presence in the hosting provider without displaying or copying secret values."
  }
});

/**
 * Deterministic, privacy-safe triage over module summaries.
 * This deliberately uses no paid model API and never reads prompts, customer rows or raw logs.
 */
export function summarizeOwnerRootCauses({ moduleStatuses = {}, moduleSummaries = {}, openIncidents = 0 } = {}) {
  if (!moduleStatuses || typeof moduleStatuses !== "object" || Array.isArray(moduleStatuses)
    || Object.keys(moduleStatuses).length === 0) {
    return {
      status: "Untested",
      checkedAt: new Date().toISOString(),
      findings: [],
      coverageGaps: [],
      summary: "No department evidence is available for root-cause triage.",
      scope: "Deterministic evidence rules only; no model API, prompts, customer rows or raw logs."
    };
  }

  const entries = Object.entries(moduleStatuses);
  const findings = entries
    .filter(([, status]) => ACTIONABLE.has(status))
    .map(([module, status]) => {
      const rule = RULES[module] || {
        cause: "The department reports a non-healthy state; the available summary does not establish a more specific cause.",
        next: "Open the department's own diagnostic evidence and inspect the failed or stale check."
      };
      return {
        module,
        status,
        evidence: typeof moduleSummaries[module] === "string"
          ? moduleSummaries[module].slice(0, 500)
          : "No safe summary is available.",
        likelyCause: rule.cause,
        recommendedNextStep: rule.next,
        confidence: "limited"
      };
    })
    .slice(0, 15);

  const coverageGaps = entries
    .filter(([, status]) => status === "Untested" || status === "Not configured")
    .map(([module, status]) => ({ module, status }))
    .slice(0, 21);

  return {
    status: "Verified healthy",
    checkedAt: new Date().toISOString(),
    departmentsEvaluated: entries.length,
    findingCount: findings.length,
    coverageGapCount: coverageGaps.length,
    openIncidents: Math.max(0, Number(openIncidents) || 0),
    findings,
    coverageGaps,
    summary: `Evidence triage evaluated ${entries.length} departments: ${findings.length} actionable findings and ${coverageGaps.length} untested/not-configured coverage gaps. Recommendations are limited hypotheses, not confirmed root causes.`,
    scope: "Deterministic rule-assisted triage; no paid model API, prompts, customer rows or raw logs. A human must verify each hypothesis."
  };
}
