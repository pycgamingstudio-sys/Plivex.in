import { acquireProviderPermit, getProviderCooldown, recordProviderFailure, recordProviderSuccess } from "./assistant-provider-circuit-breaker.mjs";

const GEMINI_URL_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
// Prefer the model that has been returning successful responses in production.
export const DEFAULT_GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-3.6-flash"];
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GEMINI_FALLBACK_THINKING = { "gemini-3.8-flash": "low", "gemini-3.6-flash": "minimal" };
const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

export const DEFAULT_GROQ_MODELS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b"];
// Use OpenRouter's dynamic free-model router to avoid stale provider endpoints.
// The request payload below still enforces strict ZDR and denies data collection;
// never loosen those constraints merely to make a provider respond.
export const DEFAULT_OPENROUTER_MODELS = ["openrouter/free"];

function openAiMessages(geminiBody) {
  const systemText = (geminiBody?.system_instruction?.parts || [])
    .map((part) => typeof part?.text === "string" ? part.text : "")
    .filter(Boolean).join("\n");
  const messages = [];
  if (systemText) messages.push({ role: "system", content: systemText });
  for (const item of Array.isArray(geminiBody?.contents) ? geminiBody.contents : []) {
    const role = item?.role === "model" ? "assistant" : "user";
    const parts = Array.isArray(item?.parts) ? item.parts : [];
    const content = [];
    for (const part of parts) {
      if (typeof part?.text === "string" && part.text) content.push({ type: "text", text: part.text });
      if (part?.inline_data?.data && part?.inline_data?.mime_type) {
        content.push({ type: "image_url", image_url: { url: `data:${part.inline_data.mime_type};base64,${part.inline_data.data}` } });
      }
    }
    if (!content.length) continue;
    messages.push({ role, content: content.length === 1 && content[0].type === "text" ? content[0].text : content });
  }
  return messages;
}

export function toOpenAiChatPayload(geminiBody, model) {
  return {
    model,
    messages: openAiMessages(geminiBody),
    max_tokens: geminiBody?.generationConfig?.maxOutputTokens || 2200,
    response_format: { type: "json_object" },
    provider: { data_collection: "deny", zdr: true },
  };
}

function assertJsonModelResult(result) {
  const raw = result?.candidates?.[0]?.content?.parts
    ?.map((part) => !part?.thought && typeof part?.text === "string" ? part.text : "")
    .join("")
    .trim();
  if (!raw) throw new Error("empty_model_response");

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    if (/^[{\[]/.test(raw)) throw new Error("incomplete_model_response");
    // Some compatible free models return plain text despite response_format.
    // Wrap it in the exact chat contract and force the turn to be read-only.
    const normalized = { reply: raw.slice(0, 12000), actions: [], action: { type: "none", payload: {} } };
    return { candidates: [{ content: { parts: [{ text: JSON.stringify(normalized) }] } }] };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("invalid_model_response_schema");
  }

  const replyKeys = ["reply", "message", "response", "answer", "text", "content"];
  let reply = "";
  for (const key of replyKeys) {
    if (typeof parsed[key] === "string" && parsed[key].trim()) {
      reply = parsed[key].trim();
      break;
    }
  }
  if (!reply && parsed.output && typeof parsed.output === "object") {
    for (const key of replyKeys) {
      if (typeof parsed.output[key] === "string" && parsed.output[key].trim()) {
        reply = parsed.output[key].trim();
        break;
      }
    }
  }
  if (!reply) throw new Error("invalid_model_response_schema");

  // Normalize every provider response to the exact JSON contract consumed by
  // assistant-chat. Plain-text fallback answers are strictly read-only.
  const actions = Array.isArray(parsed.actions) ? parsed.actions : [];
  const normalized = {
    ...parsed,
    reply: reply.slice(0, 12000),
    actions,
    ...(parsed.action && typeof parsed.action === "object"
      ? {}
      : { action: { type: "none", payload: {} } }),
  };
  return { candidates: [{ content: { parts: [{ text: JSON.stringify(normalized) }] } }] };
}

export function normalizeOpenAiResult(result) {
  const choice = result?.choices?.[0] || {};
  const message = choice?.message || {};
  const content = message?.content ?? choice?.text ?? result?.output_text ?? "";
  const raw = typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.map((part) => {
          if (typeof part?.text === "string") return part.text;
          if (typeof part?.content === "string") return part.content;
          return "";
        }).join("")
      : "";
  const fallback = typeof message?.refusal === "string" ? message.refusal : "";
  const finalText = (raw || fallback).trim();
  if (!finalText) {
    const shape = {
      hasChoices: Array.isArray(result?.choices),
      choiceKeys: Object.keys(choice || {}).slice(0, 12),
      messageKeys: Object.keys(message || {}).slice(0, 12),
      finishReason: choice?.finish_reason || null,
      hasOutputText: typeof result?.output_text === "string",
    };
    throw new Error("empty_model_response:" + JSON.stringify(shape));
  }
  return { candidates: [{ content: { parts: [{ text: finalText }] } }] };
}

export function parseRetryAfterSeconds(headers, now = Date.now()) {
  const raw = headers?.get?.("retry-after");
  if (raw) {
    const seconds = Number(raw);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds);
    const date = Date.parse(raw);
    if (Number.isFinite(date)) return Math.max(0, Math.ceil((date - now) / 1000));
  }
  const reset = headers?.get?.("x-ratelimit-reset-requests");
  if (reset) {
    const value = String(reset).trim();
    const parts = [...value.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h)/g)];
    if (parts.length) {
      const total = parts.reduce((sum, part) => sum + Number(part[1]) * ({ ms: 0.001, s: 1, m: 60, h: 3600 }[part[2]]), 0);
      if (Number.isFinite(total)) return Math.ceil(total);
    }
    const seconds = Number(value);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds);
  }
  return null;
}

export function isRetryableProviderStatus(status) {
  return [401, 402, 403, 404].includes(status) || status === 408 || status === 409 || status === 425 || status === 429 || status >= 500;
}

function geminiRequestError(payload, status, headers) {
  const upstream = payload?.error || {};
  const message = String(upstream.message || upstream.status || "gemini_unavailable");
  const retryInfo = upstream.details?.find?.((detail) => detail?.["@type"] === "type.googleapis.com/google.rpc.RetryInfo");
  const delay = /^(\d+(?:\.\d+)?)s$/.exec(retryInfo?.retryDelay || "");
  const error = new Error(message.slice(0, 180));
  error.status = Number(upstream.code) || status || 503;
  error.retryAfterSeconds = parseRetryAfterSeconds(headers) ?? (delay ? Math.ceil(Number(delay[1])) : null);
  return error;
}

async function callOpenAiProvider({ provider, model, key, body, fetchImpl, deadline }) {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new Error("router_deadline_exceeded");
  const endpoint = provider === "groq" ? GROQ_URL : OPENROUTER_URL;
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${key}` };
  if (provider === "openrouter") {
    headers["HTTP-Referer"] = "https://plivex.in";
    headers["X-Title"] = "Plivex Nova";
  }
  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(toOpenAiChatPayload(body, model)),
    signal: AbortSignal.timeout(Math.min(7500, remaining)),
  });
  const retryAfterSeconds = parseRetryAfterSeconds(response.headers);
  const result = response.ok ? await response.json() : await response.json().catch(() => ({}));
  if (!response.ok) {
    const providerError = result?.error || {};
    const detail = typeof providerError?.message === "string" ? providerError.message.slice(0, 180) : "";
    const code = typeof providerError?.code === "string" || typeof providerError?.code === "number" ? String(providerError.code).slice(0, 40) : "";
    const error = new Error(`${provider}_http_${response.status}${code ? `_${code}` : ""}${detail ? `: ${detail}` : ""}`);
    error.status = response.status;
    error.retryAfterSeconds = retryAfterSeconds;
    error.retryable = isRetryableProviderStatus(response.status) || [400, 401, 402, 403, 404].includes(response.status);
    throw error;
  }
  return normalizeOpenAiResult(result);
}

export async function streamGeminiResponse({ requestOptions, geminiKey, model, fetchImpl = fetch, timeoutMs = 12000, onTextChunk }) {
  const response = await fetchImpl(`${GEMINI_URL_BASE}/${model}:streamGenerateContent?alt=sse`, {
    ...requestOptions,
    headers: { ...requestOptions.headers, "x-goog-api-key": geminiKey },
    signal: AbortSignal.timeout(Math.max(1, timeoutMs)),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw geminiRequestError(payload, response.status, response.headers);
  }
  if (!response.body) throw new Error("stream_body_unavailable");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let rawText = "";
  const consume = (block) => {
    const data = block.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n").trim();
    if (!data || data === "[DONE]") return;
    const payload = JSON.parse(data);
    if (payload?.error) throw geminiRequestError(payload, null, response.headers);
    if (payload?.promptFeedback?.blockReason) throw new Error("gemini_stream_blocked");
    const candidate = payload?.candidates?.[0];
    if (candidate?.finishReason && candidate.finishReason !== "STOP") throw new Error("gemini_stream_" + candidate.finishReason);
    const chunk = (candidate?.content?.parts || []).map((part) => !part?.thought && typeof part?.text === "string" ? part.text : "").join("");
    if (chunk) { rawText += chunk; if (typeof onTextChunk === "function") onTextChunk(chunk); }
  };
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() || "";
      for (const block of blocks) consume(block);
    }
    buffer += decoder.decode();
    if (buffer.trim()) consume(buffer);
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  if (!rawText.trim()) throw new Error("empty_model_response");
  return { candidates: [{ content: { parts: [{ text: rawText }] } }] };
}
export function hasPdfAttachmentRequest(body) {
  return (Array.isArray(body?.contents) ? body.contents : []).some((item) =>
    (Array.isArray(item?.parts) ? item.parts : []).some((part) =>
      String(part?.inline_data?.mime_type || "").toLowerCase() === "application/pdf"
    )
  );
}

function requestOptionsForAttempt(requestOptions, body, model, preferredGeminiModel, simplifySchema) {
  const generationConfig = { ...body.generationConfig };
  // These fallback models use a lower supported thinking level to fit their deadline.
  const fallbackThinking = model !== preferredGeminiModel && GEMINI_FALLBACK_THINKING[model];
  if (fallbackThinking) generationConfig.thinkingConfig = { thinkingLevel: fallbackThinking };
  else if (simplifySchema && model === DEFAULT_GEMINI_MODELS[0]) generationConfig.thinkingConfig = { thinkingLevel: "minimal" };
  // Flash-Lite rejects Nova's nested response schema. Server validation still applies.
  if (simplifySchema || model !== preferredGeminiModel || model === "gemini-3.5-flash-lite") {
    delete generationConfig.responseSchema;
  }
  return { ...requestOptions, body: JSON.stringify({ ...body, generationConfig }) };
}

async function callGemini({ attempt, requestOptions, geminiKey, fetchImpl, timeoutMs, onTextChunk }) {
  const { model } = attempt;
  if (onTextChunk) return streamGeminiResponse({ requestOptions, geminiKey, model, fetchImpl, timeoutMs, onTextChunk });
  const response = await fetchImpl(`${GEMINI_URL_BASE}/${model}:generateContent`, {
    ...requestOptions,
    headers: { ...requestOptions.headers, "x-goog-api-key": geminiKey },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw geminiRequestError(await response.json().catch(() => ({})), response.status, response.headers);
  const result = await response.json();
  const candidate = result?.candidates?.[0];
  if (candidate?.finishReason && candidate.finishReason !== "STOP") throw new Error("gemini_" + candidate.finishReason);
  return result;
}

export async function generateWithFallback({
  requestOptions,
  geminiKey,
  groqKey,
  openRouterKey,
  enableGroq = false,
  enableOpenRouterZdrCompatible = false,
  preferredGeminiModel = DEFAULT_GEMINI_MODELS[0],
  simplifySchema = false,
  fetchImpl = fetch,
  totalTimeoutMs = 45000,
  onTextChunk = /** @type {((chunk: string) => void) | null} */ (null),
  onStreamReset = /** @type {(() => void) | null} */ (null),
}) {
  const body = JSON.parse(requestOptions.body);
  // Keep the original request immutable. Only shorten a fallback after a
  // provider explicitly reports that the preceding response was truncated.
  let attemptBody = body;
  const deadline = Date.now() + totalTimeoutMs;
  const attempts = [];
  const hasPdfAttachment = hasPdfAttachmentRequest(body);
  const hasAudioAttachment = (Array.isArray(body?.contents) ? body.contents : []).some((item) =>
    (Array.isArray(item?.parts) ? item.parts : []).some((part) => /^audio\//i.test(String(part?.inline_data?.mime_type || "")))
  );
  if (geminiKey) {
    const orderedGeminiModels = [preferredGeminiModel, ...DEFAULT_GEMINI_MODELS.filter((model) => model !== preferredGeminiModel)];
    for (const model of orderedGeminiModels) {
      attempts.push({ provider: "gemini", model, timeoutMs: model === preferredGeminiModel ? 20000 : 10000 });
    }
  }
  // Groq's current GPT-OSS endpoints are metered. Keep them off unless the
  // project owner explicitly enables Groq usage after reviewing account billing.
  if (!hasPdfAttachment && !hasAudioAttachment && groqKey && enableGroq) {
    for (const model of DEFAULT_GROQ_MODELS) attempts.push({ provider: "groq", model });
  }
  // Production logs show no OpenRouter free endpoint satisfies strict ZDR. Require an explicit verified compatible route.
  if (!hasPdfAttachment && !hasAudioAttachment && openRouterKey && enableOpenRouterZdrCompatible) {
    for (const model of DEFAULT_OPENROUTER_MODELS) attempts.push({ provider: "openrouter", model });
  }
  const providerFailures = [];
  const disabledProviders = new Set();
  let retry = null;
  for (let index = 0; index <= attempts.length; index += 1) {
    const isRetry = index === attempts.length;
    const attempt = isRetry ? retry?.attempt : attempts[index];
    if (!attempt || Date.now() >= deadline) break;
    const { provider, model } = attempt;
    if (disabledProviders.has(provider)) continue;
    if (isRetry) {
      const delay = Math.max(0, retry.readyAt - Date.now());
      if (deadline - Date.now() < delay + 2000) break;
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    }
    if (!acquireProviderPermit(provider, model)) {
      const cooldown = getProviderCooldown(provider, model);
      if (!isRetry) providerFailures.push({ provider, model, status: cooldown?.status || 503, reason: "provider_circuit_open", retryAt: cooldown?.until });
      continue;
    }
    let streamed = false;
    try {
      const remaining = Math.max(1, deadline - Date.now());
      const result = provider === "gemini"
        ? await callGemini({
            attempt, geminiKey, fetchImpl,
            requestOptions: requestOptionsForAttempt(requestOptions, attemptBody, model, preferredGeminiModel, simplifySchema),
            timeoutMs: Math.min(attempt.timeoutMs, remaining),
            onTextChunk: onTextChunk ? (chunk) => { streamed = true; onTextChunk(chunk); } : null,
          })
        : await callOpenAiProvider({ ...attempt, key: provider === "groq" ? groqKey : openRouterKey, body, fetchImpl, deadline });
      const normalized = assertJsonModelResult(result);
      recordProviderSuccess(provider, model);
      return { ok: true, provider, model, result: normalized };
    } catch (error) {
      if (error?.message === "NOVA_WORKSPACE_BUDGET_UNAVAILABLE") {
        return { ok: false, status: 429, failureCode: "WORKSPACE_BUDGET", providerFailures, retryAfterSeconds: null };
      }
      const status = Number(error?.status) || (["TimeoutError", "AbortError"].includes(error?.name) ? 504 : 503);
      const hint = Number.isFinite(error?.retryAfterSeconds) ? error.retryAfterSeconds : null;
      const now = Date.now();
      recordProviderFailure(provider, status, now, hint, model);
      const cooldown = getProviderCooldown(provider, model, now);
      const retryAt = cooldown?.until ?? (hint !== null ? now + hint * 1000 : undefined);
      const reason = String(error?.message || "network_error").slice(0, 160);
      if (provider === "gemini" && /^gemini_(?:stream_)?MAX_TOKENS$/.test(reason)
          && attemptBody === body && Array.isArray(body.system_instruction?.parts)) {
        attemptBody = {
          ...body,
          system_instruction: {
            ...body.system_instruction,
            parts: [...body.system_instruction.parts, {
              text: "The previous answer exceeded the output limit. Start fresh. Keep the reply under 100 words and return one complete JSON object. Preserve required safety checks, exact figures and the requested language. Omit optional examples. If the whole action cannot fit, return no actions and ask to split the request. Never submit partial actions.",
            }],
          },
        };
      }
      providerFailures.push({ provider, model, status, reason, retryAt });
      if ([401, 402, 403].includes(status) || (status === 429 && provider !== "gemini")) disabledProviders.add(provider);
      if (!isRetry && provider === "gemini") {
        const readyAt = Math.max(retryAt ?? now, now + 250 + Math.random() * 250);
        const shortRetry = [429, 500, 502, 503].includes(Number(error?.status)) && readyAt - now <= 2000;
        if (shortRetry && (!retry || readyAt < retry.readyAt)) retry = { attempt, readyAt };
      }
      if (streamed) {
        if (!onStreamReset) return { ok: false, provider, model, status: 503, failureCode: "STREAM_INTERRUPTED", providerFailures, retryAfterSeconds: hint };
        onStreamReset();
      }
      console.warn("Nova provider attempt failed", { provider, model, status, retryAfterSeconds: hint, reason });
    }
  }
  const allProvidersRateLimited = providerFailures.length > 0 && providerFailures.every((failure) => failure.status === 429);
  const hadTimeout = providerFailures.some((failure) => failure.status === 504);
  const noPrivacyCompatibleBackup = providerFailures.some((failure) => failure.provider === "openrouter" && failure.status === 404 && /no endpoints found matching your data policy|zero data retention/i.test(failure.reason));
  const lastFailure = providerFailures.at(-1);
  // A long reset on the backup must not override an earlier recovery on Gemini.
  const latestByModel = new Map(providerFailures.map((failure) => [`${failure.provider}:${failure.model}`, failure]));
  const earliestRetryAt = Math.min(...[...latestByModel.values()].map((failure) =>
    failure.retryAt ?? ([408, 429, 500, 502, 503, 504].includes(failure.status) ? Date.now() : Infinity)
  ));
  return {
    ok: false,
    provider: lastFailure?.provider || "unknown",
    model: lastFailure?.model || "unknown",
    status: allProvidersRateLimited ? 429 : 503,
    failureCode: allProvidersRateLimited ? "ALL_PROVIDERS_RATE_LIMITED" : noPrivacyCompatibleBackup ? "NO_PRIVACY_COMPATIBLE_BACKUP" : hadTimeout ? "MIXED_PROVIDER_FAILURES" : "PROVIDERS_UNAVAILABLE",
    providerFailures,
    retryAfterSeconds: Number.isFinite(earliestRetryAt) && earliestRetryAt > Date.now() ? Math.ceil((earliestRetryAt - Date.now()) / 1000) : null,
  };
}
