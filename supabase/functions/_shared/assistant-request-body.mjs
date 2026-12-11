/** Read an assistant request body without turning a client-side disconnect into a server error. */
export async function readAssistantRequestBody(request) {
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return { ok: false, error: "INVALID_REQUEST_BODY" };
    }
    return { ok: true, body };
  } catch {
    return { ok: false, error: "INCOMPLETE_REQUEST_BODY" };
  }
}
