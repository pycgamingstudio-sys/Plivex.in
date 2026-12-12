const rows = (value) => Array.isArray(value) ? value : [];

/** @param {{ liveContext?: any, globalBusinessContext?: any, relationshipGraph?: any }} options */
export function buildNovaContextEvidence({
  liveContext = null,
  globalBusinessContext = null,
  relationshipGraph = null,
} = {}) {
  const records = liveContext?.records && typeof liveContext.records === "object" ? liveContext.records : {};
  const recordCounts = Object.fromEntries(
    Object.entries(records).filter(([, value]) => Array.isArray(value)).map(([key, value]) => [key, rows(value).length])
  );
  const unavailableModules = Array.isArray(liveContext?.unavailableModules)
    ? [...new Set(liveContext.unavailableModules.map((item) => String(item ?? "").trim()).filter(Boolean))].slice(0, 40)
    : [];
  const graphEdgeCount = Number.isInteger(relationshipGraph?.edge_count) ? relationshipGraph.edge_count : 0;
  return {
    scope: "bounded_recent_context",
    workspaceModulesLoaded: Object.keys(recordCounts).length,
    workspaceRecordCounts: recordCounts,
    unavailableModules,
    workspaceContextWarning: String(liveContext?.warning ?? "").slice(0, 240) || null,
    aggregateContextAvailable: Boolean(globalBusinessContext && !globalBusinessContext.context_unavailable),
    aggregateContextUnavailable: Boolean(globalBusinessContext?.context_unavailable),
    relationshipGraph: {
      edgeCount: graphEdgeCount,
      truncated: Boolean(relationshipGraph?.truncated),
      completeness: relationshipGraph?.completeness || "not_available",
    },
    completeness: unavailableModules.length || liveContext?.warning || relationshipGraph?.truncated
      ? "partial_or_capped"
      : "loaded_context_only",
    note: "Counts describe only records loaded for this request. They do not prove that every workspace record was searched or that omitted records do not exist.",
  };
}
