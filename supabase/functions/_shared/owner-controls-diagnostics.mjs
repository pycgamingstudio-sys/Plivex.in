export const OWNER_DIAGNOSTIC_PROTECTED_FUNCTIONS = Object.freeze([
  "save-invoice",
  "global-invoices",
  "global-quotations",
  "workspace-records",
  "assistant-chat",
  "owner-controls"
]);

/**
 * @param {{
 *   supabaseUrl?: string,
 *   anonKey?: string,
 *   fetchImpl?: typeof fetch,
 *   checkedAt?: string
 * }} [options]
 */
export async function runProtectedApiDiagnostics({
  supabaseUrl,
  anonKey,
  fetchImpl = fetch,
  checkedAt = new Date().toISOString()
} = {}) {
  if (typeof supabaseUrl !== "string" || !supabaseUrl || typeof anonKey !== "string" || !anonKey) {
    throw new Error("Supabase URL and anon key are required for API diagnostics.");
  }

  const results = await Promise.all(OWNER_DIAGNOSTIC_PROTECTED_FUNCTIONS.map(async (functionName) => {
    const started = performance.now();
    try {
      const response = await fetchImpl(`${supabaseUrl.replace(/\/$/, "")}/functions/v1/${functionName}`, {
        method: "POST",
        headers: { apikey: anonKey, "content-type": "application/json" },
        body: "{}",
        signal: AbortSignal.timeout(8000)
      });
      const httpStatus = response.status;
      await response.body?.cancel();
      const rejected = httpStatus === 401 || httpStatus === 403;
      return {
        functionName,
        status: rejected ? "passed" : "failed",
        httpStatus,
        durationMs: Math.min(15000, Math.max(0, Math.round(performance.now() - started))),
        responseClass: rejected
          ? (httpStatus === 401 ? "gateway_auth_rejection" : "handler_auth_rejection")
          : "unexpected_response"
      };
    } catch {
      return {
        functionName,
        status: "failed",
        httpStatus: 599,
        durationMs: Math.min(15000, Math.max(0, Math.round(performance.now() - started))),
        responseClass: "network_error"
      };
    }
  }));

  return { checkedAt, results };
}
