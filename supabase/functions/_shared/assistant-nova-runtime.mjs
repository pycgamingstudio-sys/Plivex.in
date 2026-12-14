const CHANNELS = new Set(["app", "whatsapp"]);
const MAX_MESSAGES = 40;
const MAX_MESSAGE_LENGTH = 12000;
const MAX_RESPONSE_LENGTH = 64 * 1024;
const MAX_ACTIONS = 10;
const trustedRequests = new WeakSet();

const fail = (code) => Object.freeze({ ok: false, error: code });

function cleanText(value, max = MAX_MESSAGE_LENGTH) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/**
 * @param {{
 *   channel?: "app" | "whatsapp",
 *   actor?: { verified?: boolean, userId?: string, workspaceId?: string, role?: string, permissions?: string[], entitlements?: string[] },
 *   conversationId?: string | null,
 *   messages?: Array<{ role: "user" | "assistant", content: string }>,
 *   attachments?: Array<{ mimeType: string, sizeBytes: number, storageRef?: string }>,
 *   metadata?: { locale?: string, requestId?: string }
 * }} options
 */
export function createNovaTurnRequest(options = {}) {
  const { channel, actor, conversationId = null, messages, attachments = [], metadata = {} } = options;
  if (typeof channel !== "string" || !CHANNELS.has(channel)) throw new TypeError("NOVA_CHANNEL_INVALID");
  if (!actor || actor.verified !== true || typeof actor.userId !== "string" || !actor.userId
    || typeof actor.workspaceId !== "string" || !actor.workspaceId) {
    throw new TypeError("NOVA_ACTOR_CONTEXT_UNTRUSTED");
  }
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > MAX_MESSAGES) {
    throw new TypeError("NOVA_MESSAGES_INVALID");
  }

  const normalizedMessages = messages.map((message) => {
    const role = message?.role;
    const content = cleanText(message?.content);
    if (!["user", "assistant"].includes(role) || !content) throw new TypeError("NOVA_MESSAGE_INVALID");
    return Object.freeze({ role, content });
  });

  if (!Array.isArray(attachments) || attachments.length > 8) throw new TypeError("NOVA_ATTACHMENTS_INVALID");
  const normalizedAttachments = attachments.map((item) => {
    const mimeType = cleanText(item?.mimeType, 120).toLowerCase();
    const sizeBytes = Number(item?.sizeBytes);
    if (!mimeType || !Number.isSafeInteger(sizeBytes) || sizeBytes < 0 || sizeBytes > 4 * 1024 * 1024) {
      throw new TypeError("NOVA_ATTACHMENT_INVALID");
    }
    return Object.freeze({ mimeType, sizeBytes, storageRef: cleanText(item?.storageRef, 500) || null });
  });

  const request = Object.freeze({
    channel,
    actor: Object.freeze({
      userId: actor.userId,
      workspaceId: actor.workspaceId,
      role: cleanText(actor.role, 80) || null,
      permissions: Object.freeze(Array.isArray(actor.permissions) ? [...new Set(actor.permissions.filter((v) => typeof v === "string"))] : []),
      entitlements: Object.freeze(Array.isArray(actor.entitlements) ? [...new Set(actor.entitlements.filter((v) => typeof v === "string"))] : []),
      verified: true,
    }),
    conversationId: cleanText(conversationId, 160) || null,
    messages: Object.freeze(normalizedMessages),
    attachments: Object.freeze(normalizedAttachments),
    metadata: Object.freeze({
      locale: cleanText(metadata?.locale, 24) || null,
      requestId: cleanText(metadata?.requestId, 160) || null,
    }),
  });
  trustedRequests.add(request);
  return request;
}

/**
 * Channel-neutral Nova turn pipeline. All security decisions and data access
 * are injected by the authenticated channel adapter; this module never creates
 * a Supabase client, trusts client actor IDs, or executes proposed writes.
 */
export async function runNovaTurn(request, dependencies = {}) {
  if (!request || !trustedRequests.has(request) || !CHANNELS.has(request.channel)
    || request.actor?.verified !== true || !request.actor.userId || !request.actor.workspaceId || !Array.isArray(request.messages)) {
    return fail("INVALID_REQUEST");
  }

  const required = ["authorize", "consumeQuota", "loadContext", "retrieveMemory", "plan", "generate", "validateActions", "verifyResponse"];
  if (required.some((name) => typeof dependencies[name] !== "function")) return fail("RUNTIME_DEPENDENCY_MISSING");

  try {
    const authorization = await dependencies.authorize(request.actor, request);
    if (authorization !== true) return fail("NOT_AUTHORIZED");

    const quota = await dependencies.consumeQuota(request.actor, request);
    if (quota !== true) return fail("QUOTA_EXCEEDED");

    const [context, memory] = await Promise.all([
      dependencies.loadContext(request.actor, request),
      dependencies.retrieveMemory(request.actor, request),
    ]);
    const plan = await dependencies.plan({ request, context, memory });
    const generated = await dependencies.generate({ request, context, memory, plan });
    const reply = cleanText(generated?.reply, MAX_RESPONSE_LENGTH);
    if (!reply) return fail("MODEL_RESPONSE_INVALID");
    const proposedActions = Array.isArray(generated?.actions) ? generated.actions : [];
    if (proposedActions.length > MAX_ACTIONS) return fail("TOO_MANY_PROPOSED_ACTIONS");
    const validated = await dependencies.validateActions(proposedActions, { request, context, plan });
    if (!validated || !Array.isArray(validated.actions)) return fail("ACTION_VALIDATION_FAILED");

    const pendingActions = validated.actions.slice(0, MAX_ACTIONS);
    const verified = await dependencies.verifyResponse({
      reply,
      pendingActionCount: pendingActions.length,
      request,
    });

    const verifiedReply = cleanText(verified?.reply, MAX_RESPONSE_LENGTH);
    if (!verified || verified.ok === false || !verifiedReply) return fail("RESPONSE_VERIFICATION_FAILED");

    const result = {
      ok: true,
      channel: request.channel,
      reply: verifiedReply,
      pendingActions,
      contextEvidence: Array.isArray(plan?.evidence) ? plan.evidence : [],
      actionValidationErrors: Array.isArray(validated.errors) ? validated.errors : [],
    };
    if (typeof dependencies.formatResponse === "function") {
      return await dependencies.formatResponse(result, request);
    }
    return Object.freeze(result);
  } catch {
    return fail("NOVA_TURN_FAILED");
  }
}
