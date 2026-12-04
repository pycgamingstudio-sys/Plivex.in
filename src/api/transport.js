/**
 * HTTP transport for the legacy-compatible Plivex API facade.
 *
 * Keeps authentication token lookup, request serialization, network errors,
 * and server error normalization outside the compatibility adapter registry.
 * The factory accepts dependencies so the transport can be tested without a
 * browser, live Supabase session, or network connection.
 */
export class ApiError extends Error {
  constructor(message, status = 0, data = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
    this.response = { status, data };
    this.operation = data?.operation;
    this.requestId = data?.requestId;
  }
}

export const toKebabCase = (name) => String(name).replace(/([A-Z])/g, "-$1").toLowerCase();

export function dispatchPlanError(message) {
  if (
    typeof window !== "undefined"
    && (
      String(message || "").startsWith("PLAN_LIMIT_REACHED|")
      || String(message || "").startsWith("PLAN_FEATURE_LOCKED|")
    )
  ) {
    window.dispatchEvent(new CustomEvent("plivex-sync-error", {
      detail: { message: String(message) },
    }));
  }
}

export function createApiTransport({
  supabase,
  apiBase = "",
  fetchImpl = globalThis.fetch,
  onPlanError = dispatchPlanError,
}) {
  if (!supabase?.auth?.getSession) {
    throw new TypeError("createApiTransport requires a Supabase client with auth.getSession().");
  }
  if (typeof fetchImpl !== "function") {
    throw new TypeError("createApiTransport requires a fetch implementation.");
  }

  let normalizedApiBase = String(apiBase || "");
  while (normalizedApiBase.endsWith("/")) normalizedApiBase = normalizedApiBase.slice(0, -1);

  async function callEndpoint(name, payload = {}) {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token || null;
    let response;

    try {
      response = await fetchImpl(`${normalizedApiBase}/api/public/${toKebabCase(name)}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload || {}),
      });
    } catch {
      throw new ApiError("Network request failed. Please check your connection.", 0, {
        operation: name,
      });
    }

    let body = {};
    try {
      body = await response.json();
    } catch {
      // Some successful endpoints intentionally return an empty response body.
    }

    if (!response.ok) {
      const message = typeof body?.error === "string" ? body.error : "Request failed";
      onPlanError(message);
      throw new ApiError(message, response.status, body);
    }

    return body;
  }

  return Object.freeze({ callEndpoint });
}
