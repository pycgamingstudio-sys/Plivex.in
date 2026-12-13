import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_GEMINI_MODELS,
  DEFAULT_GROQ_MODELS,
  DEFAULT_OPENROUTER_MODELS,
  generateWithFallback,
  hasPdfAttachmentRequest,
  isRetryableProviderStatus,
  normalizeOpenAiResult,
  streamGeminiResponse,
  toOpenAiChatPayload,
} from "./assistant-model-router.mjs";
import { acquireProviderPermit, recordProviderFailure, recordProviderSuccess, resetProviderCircuitBreakers } from "./assistant-provider-circuit-breaker.mjs";

beforeEach(() => resetProviderCircuitBreakers());

const geminiBody = {
  system_instruction: { parts: [{ text: "Return JSON only." }] },
  contents: [{ role: "user", parts: [{ text: "hello" }] }],
  generationConfig: { maxOutputTokens: 300 },
};
const requestOptions = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(geminiBody) };
const response = (status, payload) => ({ ok: status >= 200 && status < 300, status, json: async () => payload });

test("PDF attachments are routed only to Gemini because OpenAI-compatible image_url does not support PDFs", async () => {
  const pdfBody = {
    ...geminiBody,
    contents: [{ role: "user", parts: [{ text: "Read this PDF" }, { inline_data: { mime_type: "application/pdf", data: "JVBERi0xLjQ=" } }] }],
  };
  assert.equal(hasPdfAttachmentRequest(pdfBody), true);
  assert.equal(hasPdfAttachmentRequest(geminiBody), false);
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return response(503, { error: { message: "Gemini unavailable" } });
  };
  const result = await generateWithFallback({
    requestOptions: { ...requestOptions, body: JSON.stringify(pdfBody) },
    geminiKey: "test",
    groqKey: "test",
    openRouterKey: "test",
    enableGroq: true,
    enableOpenRouterZdrCompatible: true,
    fetchImpl,
    totalTimeoutMs: 10000,
  });
  assert.equal(result.ok, false);
  assert.deepEqual(calls.slice(0, DEFAULT_GEMINI_MODELS.length).map((url) => url.match(/models\/([^:]+):/)?.[1]), DEFAULT_GEMINI_MODELS);
  assert.equal(calls.some((url) => url.includes("openrouter") || url.includes("groq")), false);
});

test("free fallback list is explicit and Groq remains opt-in", () => {
  assert.deepEqual(DEFAULT_GEMINI_MODELS, ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-3.6-flash"]);
  assert.deepEqual(DEFAULT_OPENROUTER_MODELS, ["openrouter/free"]);
  assert.equal(DEFAULT_GROQ_MODELS.length, 2);
});

test("OpenRouter requests preserve the deny-data-collection policy", () => {
  const payload = toOpenAiChatPayload(geminiBody, "test-model");
  assert.deepEqual(payload.provider, { data_collection: "deny", zdr: true });
});

test("Gemini content and image parts map to OpenAI-compatible messages", () => {
  const payload = toOpenAiChatPayload({
    system_instruction: { parts: [{ text: "System prompt" }] },
    contents: [{ role: "user", parts: [{ text: "Read this" }, { inline_data: { mime_type: "image/png", data: "YWJj" } }] }, { role: "model", parts: [{ text: "Previous answer" }] }],
    generationConfig: { maxOutputTokens: 900 },
  }, "test-model");
  assert.equal(payload.messages[0].role, "system");
  assert.equal(payload.messages[1].content[1].image_url.url, "data:image/png;base64,YWJj");
  assert.equal(payload.messages[2].role, "assistant");
  assert.equal(payload.max_tokens, 900);
});

test("OpenRouter content string, content parts, choice text and output_text normalize", () => {
  assert.match(normalizeOpenAiResult({ choices: [{ message: { content: "plain answer" } }] }).candidates[0].content.parts[0].text, /plain answer/);
  assert.match(normalizeOpenAiResult({ choices: [{ message: { content: [{ type: "text", text: "parts answer" }] } }] }).candidates[0].content.parts[0].text, /parts answer/);
  assert.match(normalizeOpenAiResult({ choices: [{ text: "choice text" }] }).candidates[0].content.parts[0].text, /choice text/);
  assert.match(normalizeOpenAiResult({ output_text: "output text" }).candidates[0].content.parts[0].text, /output text/);
});

test("empty provider responses are rejected without exposing reasoning", () => {
  assert.throws(() => normalizeOpenAiResult({ choices: [{ message: { reasoning: "private reasoning" } }] }), /empty_model_response/);
});

test("fallback advances from Gemini 429 through OpenRouter and returns normalized JSON", async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, body: options.body ? JSON.parse(options.body) : null });
    if (new URL(url).hostname === "generativelanguage.googleapis.com") return response(429, { error: { message: "quota" } });
    const model = JSON.parse(options.body).model;
    assert.equal(model, "openrouter/free");
    return response(200, { choices: [{ message: { content: "Helpful fallback answer" } }] });
  };
  const result = await generateWithFallback({ requestOptions, geminiKey: "test", openRouterKey: "test", enableOpenRouterZdrCompatible: true, fetchImpl, totalTimeoutMs: 10000 });
  assert.equal(result.ok, true);
  assert.equal(result.provider, "openrouter");
  const normalized = JSON.parse(result.result.candidates[0].content.parts[0].text);
  assert.equal(normalized.reply, "Helpful fallback answer");
  assert.deepEqual(normalized.actions, []);
  assert.equal(normalized.action.type, "none");
  assert.equal(calls.length, DEFAULT_GEMINI_MODELS.length + 1);
});

test("Groq is never called unless explicitly enabled", async () => {
  const urls = [];
  const fetchImpl = async (url) => { urls.push(url); return response(503, {}); };
  await generateWithFallback({ requestOptions, geminiKey: "", groqKey: "test", openRouterKey: "", fetchImpl, totalTimeoutMs: 1000 });
  assert.equal(urls.length, 0);
});

test("Retry-After and reset headers are parsed safely", async () => {
  const { parseRetryAfterSeconds } = await import("./assistant-model-router.mjs");
  assert.equal(parseRetryAfterSeconds({ get: (name) => name === "retry-after" ? "3" : null }), 3);
  assert.equal(parseRetryAfterSeconds({ get: (name) => name === "x-ratelimit-reset-requests" ? "2m30s" : null }), 150);
  assert.equal(parseRetryAfterSeconds({ get: () => null }), null);
});

test("OpenRouter free-tier 429 stops before trying another shared-cap model", async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push(url.includes("openrouter") ? JSON.parse(options.body).model : (url.match(/models\/([^:]+):/)?.[1] || "gemini"));
    if (new URL(url).hostname === "generativelanguage.googleapis.com") return response(429, { error: { message: "quota" } });
    return {
      ...response(429, { error: { message: "free account daily limit" } }),
      headers: { get: (name) => name === "retry-after" ? "86400" : null },
    };
  };
  const result = await generateWithFallback({ requestOptions, geminiKey: "test", openRouterKey: "test", enableOpenRouterZdrCompatible: true, fetchImpl, totalTimeoutMs: 10000 });
  assert.equal(result.ok, false);
  assert.equal(result.status, 429);
  assert.ok(result.retryAfterSeconds >= 59 && result.retryAfterSeconds <= 60);
  assert.equal(result.provider, "openrouter");
  assert.equal(result.model, DEFAULT_OPENROUTER_MODELS[0]);
  assert.deepEqual(calls, [...DEFAULT_GEMINI_MODELS, DEFAULT_OPENROUTER_MODELS[0]]);
});

test("provider status classification includes throttling and upstream outages", () => {
  for (const status of [408, 409, 425, 429, 500, 502, 503, 504, 401, 402, 403, 404]) assert.equal(isRetryableProviderStatus(status), true);
  assert.equal(isRetryableProviderStatus(400), false);
});


test("Gemini timeout moves to the alternate model before using the backup", async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push(url);
    if (new URL(url).hostname === "generativelanguage.googleapis.com") return response(504, { error: { message: "upstream timeout" } });
    return response(200, { choices: [{ message: { content: "Fast backup answer" } }] });
  };
  const result = await generateWithFallback({ requestOptions, geminiKey: "test", openRouterKey: "test", enableOpenRouterZdrCompatible: true, fetchImpl, totalTimeoutMs: 10000 });
  assert.equal(result.ok, true);
  assert.equal(result.provider, "openrouter");
  assert.equal(calls.length, DEFAULT_GEMINI_MODELS.length + 1);
  assert.match(calls[0], /gemini-3\.5-flash-lite/);
  assert.match(calls[1], /gemini-3\.8-flash/);
});

test("Gemini 503 advances to the alternate model before accepting a recovery", async () => {
  let geminiCalls = 0;
  const fetchImpl = async (url) => {
    if (new URL(url).hostname === "generativelanguage.googleapis.com") {
      geminiCalls += 1;
      if (geminiCalls === 1) return response(503, { error: { message: "temporary capacity" } });
      return response(200, { candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: "Recovered", actions: [] }) }] } }] });
    }
    throw new Error("OpenRouter should not be called");
  };
  const result = await generateWithFallback({ requestOptions, geminiKey: "test", openRouterKey: "test", fetchImpl, totalTimeoutMs: 10000 });
  assert.equal(result.ok, true);
  assert.equal(result.provider, "gemini");
  assert.equal(geminiCalls, 2);
});


test("Gemini primary timeout tries the lightweight Gemini model before OpenRouter", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url.includes("gemini-3.5-flash-lite:")) return response(504, { error: { message: "primary timeout" } });
    if (url.includes("gemini-3.8-flash:")) return response(200, { candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: "Lite recovered", actions: [] }) }] } }] });
    throw new Error("OpenRouter should not be called after Gemini model recovery");
  };
  const result = await generateWithFallback({ requestOptions, geminiKey: "test", openRouterKey: "test", fetchImpl, totalTimeoutMs: 12000 });
  assert.equal(result.ok, true);
  assert.equal(result.provider, "gemini");
  assert.equal(result.model, "gemini-3.8-flash");
  assert.equal(calls.length, 2);
});

test("mixed Gemini timeout and OpenRouter 429 are not mislabeled as Gemini quota exhaustion", async () => {
  const fetchImpl = async (url) => {
    if (new URL(url).hostname === "generativelanguage.googleapis.com") return response(504, { error: { message: "upstream timeout" } });
    return response(429, { error: { message: "free daily cap" } });
  };
  const result = await generateWithFallback({ requestOptions, geminiKey: "test", openRouterKey: "test", enableOpenRouterZdrCompatible: true, fetchImpl, totalTimeoutMs: 12000 });
  assert.equal(result.ok, false);
  assert.equal(result.status, 503);
  assert.equal(result.failureCode, "MIXED_PROVIDER_FAILURES");
  assert.equal(result.provider, "openrouter");
  assert.equal(result.model, DEFAULT_OPENROUTER_MODELS[0]);
  assert.deepEqual(result.providerFailures.map((failure) => failure.status), [...DEFAULT_GEMINI_MODELS.map(() => 504), 429]);
  assert.equal(result.retryAfterSeconds, null);
});


test("Gemini SSE streaming preserves chunks across split event boundaries", async () => {
  const events = [
    'data: {"candidates":[{"content":{"parts":[{"text":"Namaste "}]}}]}\n\n',
    'data: {"candidates":[{"content":{"parts":[{"text":"business "},{"text":"owner"}]}}]}\n\n',
  ];
  const encoded = new TextEncoder();
  const chunks = [events[0].slice(0, 19), events[0].slice(19) + events[1].slice(0, 31), events[1].slice(31)];
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    headers: new Headers(),
    body: new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoded.encode(chunk));
        controller.close();
      },
    }),
  });
  const received = [];
  const result = await streamGeminiResponse({
    requestOptions,
    geminiKey: "test",
    model: "gemini-test",
    fetchImpl,
    timeoutMs: 1000,
    onTextChunk: (chunk) => received.push(chunk),
  });
  assert.deepEqual(received, ["Namaste ", "business owner"]);
  assert.equal(result.candidates[0].content.parts[0].text, "Namaste business owner");
});

test("Gemini SSE streaming rejects an empty stream rather than returning a blank answer", async () => {
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    headers: new Headers(),
    body: new ReadableStream({ start(controller) { controller.close(); } }),
  });
  await assert.rejects(
    streamGeminiResponse({ requestOptions, geminiKey: "test", model: "gemini-test", fetchImpl, timeoutMs: 1000 }),
    /empty_model_response/,
  );
});

test("Gemini SSE streaming surfaces provider stream errors", async () => {
  const payload = 'data: {"error":{"message":"stream interrupted"}}\n\n';
  const fetchImpl = async () => new Response(payload, { status: 200, headers: { "Content-Type": "text/event-stream" } });
  await assert.rejects(
    streamGeminiResponse({ requestOptions, geminiKey: "test", model: "gemini-test", fetchImpl, timeoutMs: 1000 }),
    /stream interrupted/,
  );
});


test("Gemini Flash Lite primary request strips unsupported schema before first attempt", async () => {
  const bodyWithSchema = {
    ...geminiBody,
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: { type: "OBJECT", properties: { reply: { type: "STRING" }, actions: { type: "ARRAY", items: { type: "OBJECT", properties: { type: { type: "STRING" } } } } } },
    },
  };
  const requestWithSchema = { ...requestOptions, body: JSON.stringify(bodyWithSchema) };
  let sent;
  const fetchImpl = async (url, options) => {
    sent = JSON.parse(options.body);
    assert.ok(url.includes("gemini-3.5-flash-lite"));
    return response(200, { candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: "Namaste", actions: [] }) }] } }] });
  };
  const result = await generateWithFallback({ requestOptions: requestWithSchema, geminiKey: "test", fetchImpl, totalTimeoutMs: 10000 });
  assert.equal(result.ok, true);
  assert.equal(result.model, "gemini-3.5-flash-lite");
  assert.equal(sent.generationConfig.responseMimeType, "application/json");
  assert.equal("responseSchema" in sent.generationConfig, false);
});
test("provider circuit breaker opens after consecutive transient failures and allows one half-open probe", () => {
  assert.equal(acquireProviderPermit("gemini", 1000), true);
  recordProviderFailure("gemini", 503, 1000);
  assert.equal(acquireProviderPermit("gemini", 1001), true);
  recordProviderFailure("gemini", 504, 1001);
  assert.equal(acquireProviderPermit("gemini", 2000), false);
  assert.equal(acquireProviderPermit("gemini", 32002), true);
  assert.equal(acquireProviderPermit("gemini", 32003), false);
  recordProviderSuccess("gemini");
  assert.equal(acquireProviderPermit("gemini", 32004), true);
});

test("provider circuit breaker cools down after permanent credential/configuration failures", () => {
  recordProviderFailure("openrouter", 401, 1000);
  recordProviderFailure("openrouter", 403, 1001);
  assert.equal(acquireProviderPermit("openrouter", 1002), false);
  assert.equal(acquireProviderPermit("openrouter", 301002), true);
});

test("open provider circuit is bypassed while a healthy fallback answers", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (new URL(url).hostname === "generativelanguage.googleapis.com") return response(503, { error: { message: "upstream unavailable" } });
    return response(200, { choices: [{ message: { content: "Recovered by fallback" } }] });
  };
  const first = await generateWithFallback({ requestOptions, geminiKey: "test", openRouterKey: "test", enableOpenRouterZdrCompatible: true, fetchImpl, totalTimeoutMs: 12000 });
  assert.equal(first.ok, true);
  assert.equal(first.provider, "openrouter");
  const geminiCallsAfterFirst = calls.filter((url) => new URL(url).hostname === "generativelanguage.googleapis.com").length;
  assert.equal(geminiCallsAfterFirst, DEFAULT_GEMINI_MODELS.length);
  calls.length = 0;
  const second = await generateWithFallback({ requestOptions, geminiKey: "test", openRouterKey: "test", enableOpenRouterZdrCompatible: true, fetchImpl, totalTimeoutMs: 12000 });
  assert.equal(second.ok, true);
  assert.equal(second.provider, "openrouter");
  assert.equal(calls.filter((url) => new URL(url).hostname === "generativelanguage.googleapis.com").length, DEFAULT_GEMINI_MODELS.length);
  calls.length = 0;
  const third = await generateWithFallback({ requestOptions, geminiKey: "test", openRouterKey: "test", enableOpenRouterZdrCompatible: true, fetchImpl, totalTimeoutMs: 12000 });
  assert.equal(third.ok, true);
  assert.equal(third.provider, "openrouter");
  assert.equal(calls.some((url) => new URL(url).hostname === "generativelanguage.googleapis.com"), false);
});


test("Gemini Flash Lite fallback omits the unsupported complex schema but keeps JSON mode", async () => {
  const bodyWithSchema = {
    ...geminiBody,
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: { type: "OBJECT", properties: { reply: { type: "STRING" }, actions: { type: "ARRAY", items: { type: "OBJECT", properties: { type: { type: "STRING", enum: ["create_invoice", "create_purchase_order"] }, payload: { type: "OBJECT", properties: { amount: { type: "NUMBER" }, details: { type: "OBJECT", properties: { note: { type: "STRING" } } } } } } } } } },
    },
  };
  const requestWithSchema = { ...requestOptions, body: JSON.stringify(bodyWithSchema) };
  const attempts = [];
  const fetchImpl = async (url, options) => {
    const sent = JSON.parse(options.body);
    attempts.push({ url, sent });
    if (url.includes("gemini-3.5-flash-lite:")) return response(503, { error: { message: "primary capacity" } });
    assert.equal(sent.generationConfig.responseMimeType, "application/json");
    if (sent.generationConfig.responseSchema) return response(400, { error: { message: "schema has too many states" } });
    return response(200, { candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: "Backup model recovered", actions: [] }) }] } }] });
  };
  const result = await generateWithFallback({ requestOptions: requestWithSchema, geminiKey: "test", fetchImpl, totalTimeoutMs: 10000 });
  assert.equal(result.ok, true);
  assert.equal(result.provider, "gemini");
  assert.equal(result.model, DEFAULT_GEMINI_MODELS[1]);
  assert.equal(attempts[0].sent.generationConfig.responseSchema, undefined);
  assert.equal(attempts[1].sent.generationConfig.responseSchema, undefined);
  assert.equal(attempts[1].sent.generationConfig.responseMimeType, "application/json");
});


test("provider circuit breaker respects Retry-After and backs off quota failures", () => {
  recordProviderFailure("openrouter", 429, 1000);
  recordProviderFailure("openrouter", 429, 1001);
  assert.equal(acquireProviderPermit("openrouter", 900000), false);
  assert.equal(acquireProviderPermit("openrouter", 901002), true);
  resetProviderCircuitBreakers();
  recordProviderFailure("groq", 429, 1000);
  recordProviderFailure("groq", 429, 1001, 3600);
  assert.equal(acquireProviderPermit("groq", 3_000_000), false);
  assert.equal(acquireProviderPermit("groq", 3_601_002), true);
});


test("simple conversational requests prefer Flash Lite and remove the complex action schema", async () => {
  const bodyWithSchema = {
    ...geminiBody,
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: { type: "OBJECT", properties: { reply: { type: "STRING" }, actions: { type: "ARRAY" } } },
    },
  };
  const requestWithSchema = { ...requestOptions, body: JSON.stringify(bodyWithSchema) };
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body) });
    return response(200, { candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: "Hello", actions: [] }) }] } }] });
  };
  const result = await generateWithFallback({
    requestOptions: requestWithSchema,
    geminiKey: "test",
    preferredGeminiModel: DEFAULT_GEMINI_MODELS[0],
    simplifySchema: true,
    fetchImpl,
    totalTimeoutMs: 8000,
  });
  assert.equal(result.ok, true);
  assert.equal(result.model, DEFAULT_GEMINI_MODELS[0]);
  assert.match(calls[0].url, /gemini-3\.5-flash-lite/);
  assert.equal(calls[0].body.generationConfig.responseSchema, undefined);
  assert.equal(calls[0].body.generationConfig.responseMimeType, "application/json");
});


test("a healthy fallback model does not reset a failing primary model circuit", () => {
  recordProviderFailure("gemini", 503, 1000, null, "gemini-3.8-flash");
  recordProviderFailure("gemini", 503, 1001, null, "gemini-3.8-flash");
  assert.equal(acquireProviderPermit("gemini", "gemini-3.8-flash", 1002), false);
  assert.equal(acquireProviderPermit("gemini", "gemini-3.5-flash-lite", 1002), true);
  recordProviderSuccess("gemini", "gemini-3.5-flash-lite");
  assert.equal(acquireProviderPermit("gemini", "gemini-3.8-flash", 1003), false);
});

test("provider-wide quota circuit blocks sibling OpenRouter models", () => {
  recordProviderFailure("openrouter", 429, 1000, null, "google/gemma-4-31b-it:free");
  recordProviderFailure("openrouter", 429, 1001, null, "google/gemma-4-31b-it:free");
  assert.equal(acquireProviderPermit("openrouter", "google/gemma-4-26b-a4b-it:free", 1002), false);
});


test("blocked model does not strand a provider-wide half-open probe", () => {
  recordProviderFailure("groq", 429, 1000);
  recordProviderFailure("groq", 429, 1001);
  recordProviderFailure("groq", 503, 1000, 3600, "openai/gpt-oss-120b");
  recordProviderFailure("groq", 503, 1001, 3600, "openai/gpt-oss-120b");
  assert.equal(acquireProviderPermit("groq", "openai/gpt-oss-120b", 901002), false);
  assert.equal(acquireProviderPermit("groq", "openai/gpt-oss-20b", 901003), true);
});


test("provider-wide quota failure clears a model half-open probe reservation", () => {
  recordProviderFailure("groq", 503, 1000, null, "openai/gpt-oss-120b");
  recordProviderFailure("groq", 503, 1001, null, "openai/gpt-oss-120b");
  assert.equal(acquireProviderPermit("groq", "openai/gpt-oss-120b", 31002), true);
  recordProviderFailure("groq", 429, 31003, null, "openai/gpt-oss-120b");
  assert.equal(acquireProviderPermit("groq", "openai/gpt-oss-120b", 931004), true);
});
  
test("OpenRouter free router retains strict ZDR and data-collection denial", () => {
  const payload = toOpenAiChatPayload(geminiBody, "openrouter/free");
  assert.deepEqual(payload.provider, { data_collection: "deny", zdr: true });
});

test("OpenRouter ZDR endpoint mismatch is not misreported as rate limiting", async () => {
  const fetchImpl = async (url) => new URL(url).hostname === "generativelanguage.googleapis.com"
    ? response(503, { error: { message: "temporary outage" } })
    : response(404, { error: { message: "No endpoints found matching your data policy (Zero data retention)." } });
  const result = await generateWithFallback({ requestOptions, geminiKey: "test", openRouterKey: "test", enableOpenRouterZdrCompatible: true, fetchImpl, totalTimeoutMs: 10000 });
  assert.equal(result.ok, false);
  assert.equal(result.status, 503);
  assert.equal(result.failureCode, "NO_PRIVACY_COMPATIBLE_BACKUP");
});

test("workspace budget exhaustion stops before trying fallback providers", async () => {
  let attempts = 0;
  const result = await generateWithFallback({
    requestOptions,
    geminiKey: "test",
    openRouterKey: "test",
    enableOpenRouterZdrCompatible: true,
    fetchImpl: async () => {
      attempts++;
      throw new Error("NOVA_WORKSPACE_BUDGET_UNAVAILABLE");
    },
  });
  assert.equal(attempts, 1);
  assert.equal(result.status, 429);
  assert.equal(result.failureCode, "WORKSPACE_BUDGET");
  assert.deepEqual(result.providerFailures, []);
});

test("Gemini model quota cooldown does not suppress a healthy Gemini alternate", async () => {
  const calls = [];
  const [primary, alternate] = DEFAULT_GEMINI_MODELS;
  const fetchImpl = async (url) => {
    const model = url.match(/models\/([^:]+):/)[1];
    calls.push(model);
    if (model === primary) {
      return Response.json({ error: { code: 429, details: [
        { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "17.2s" },
      ] } }, { status: 429 });
    }
    return response(200, { candidates: [{ content: { parts: [{ text: '{"reply":"Recovered"}' }] } }] });
  };
  const options = { requestOptions, geminiKey: "test", fetchImpl };
  assert.equal((await generateWithFallback(options)).model, alternate);
  assert.equal((await generateWithFallback(options)).model, alternate);
  assert.deepEqual(calls, [primary, alternate, alternate]);
});

test("a third Gemini route can recover from timeout while OpenRouter is quota limited", async () => {
  recordProviderFailure("openrouter", 429, Date.now(), 86400);
  const calls = [];
  const fetchImpl = async (url) => {
    const model = url.match(/models\/([^:]+):/)[1];
    calls.push(model);
    if (model === DEFAULT_GEMINI_MODELS[0]) throw new DOMException("Timed out", "TimeoutError");
    if (model === DEFAULT_GEMINI_MODELS[1]) return response(429, { error: { message: "model quota" } });
    return response(200, { candidates: [{ content: { parts: [{ text: '{"reply":"Recovered"}' }] } }] });
  };
  const result = await generateWithFallback({ requestOptions, geminiKey: "test", openRouterKey: "backup", enableOpenRouterZdrCompatible: true, fetchImpl });
  assert.equal(result.ok, true);
  assert.equal(result.model, DEFAULT_GEMINI_MODELS[2]);
  assert.deepEqual(calls, DEFAULT_GEMINI_MODELS);
});

test("Nova retries a brief Gemini outage once after the other routes fail", async () => {
  const counts = new Map();
  const fetchImpl = async (url) => {
    const model = url.match(/models\/([^:]+):/)[1];
    const count = (counts.get(model) || 0) + 1;
    counts.set(model, count);
    if (model !== DEFAULT_GEMINI_MODELS[0]) return response(404, {});
    if (count === 1) return response(503, {});
    return response(200, { candidates: [{ content: { parts: [{ text: '{"reply":"Recovered"}' }] } }] });
  };
  const result = await generateWithFallback({ requestOptions, geminiKey: "test", fetchImpl });
  assert.equal(result.ok, true);
  assert.deepEqual([...counts.values()], [2, 1, 1]);
});


test("streaming MAX_TOKENS discards the incomplete turn and recovers on the next Gemini model", async () => {
  const calls = [];
  const sse = (payload) => new Response(`data: ${JSON.stringify(payload)}\n\n`, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
  const fetchImpl = async (url) => {
    const model = url.match(/models\/([^:]+):/)?.[1];
    calls.push(model);
    if (model === DEFAULT_GEMINI_MODELS[0]) {
      const partial = { candidates: [{ content: { parts: [{ text: '{"reply":"partial' }] } }] };
      const truncated = { candidates: [{ finishReason: "MAX_TOKENS" }] };
      return new Response(
        `data: ${JSON.stringify(partial)}\n\ndata: ${JSON.stringify(truncated)}\n\n`,
        { status: 200, headers: { "Content-Type": "text/event-stream" } },
      );
    }
    return sse({ candidates: [{ content: { parts: [{ text: '{"reply":"Recovered","actions":[],"action":{"type":"none","payload":{}}}' }] }, finishReason: "STOP" }] });
  };
  const chunks = [];
  let resets = 0;
  const result = await generateWithFallback({
    requestOptions,
    geminiKey: "test",
    fetchImpl,
    totalTimeoutMs: 10000,
    onTextChunk: (chunk) => chunks.push(chunk),
    onStreamReset: () => { resets += 1; chunks.length = 0; },
  });
  assert.equal(result.ok, true);
  assert.equal(result.model, DEFAULT_GEMINI_MODELS[1]);
  assert.equal(resets, 1);
  assert.deepEqual(chunks, ['{"reply":"Recovered","actions":[],"action":{"type":"none","payload":{}}}']);
});

test("stream interruption after partial output discards the incomplete turn before Gemini fallback", async () => {
  const calls = [];
  const sse = (payload) => new Response(`data: ${JSON.stringify(payload)}\n\n`, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
  const fetchImpl = async (url) => {
    const model = url.match(/models\/([^:]+):/)?.[1];
    calls.push(model);
    if (model === DEFAULT_GEMINI_MODELS[0]) {
      const encoder = new TextEncoder();
      let sent = false;
      return new Response(new ReadableStream({
        pull(controller) {
          if (!sent) { sent = true; controller.enqueue(encoder.encode(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"reply":"incomplete' }] } }] })}\n\n`));
          } else controller.error(new DOMException("stream interrupted", "AbortError"));
        },
      }), { status: 200, headers: { "Content-Type": "text/event-stream" } });
    }
    return sse({ candidates: [{ content: { parts: [{ text: '{"reply":"Recovered","actions":[],"action":{"type":"none","payload":{}}}' }] }, finishReason: "STOP" }] });
  };
  const chunks = [];
  let resets = 0;
  const result = await generateWithFallback({
    requestOptions,
    geminiKey: "test",
    fetchImpl,
    totalTimeoutMs: 10000,
    onTextChunk: (chunk) => chunks.push(chunk),
    onStreamReset: () => { resets += 1; chunks.length = 0; },
  });
  assert.equal(result.ok, true);
  assert.equal(result.model, DEFAULT_GEMINI_MODELS[1]);
  assert.equal(resets, 1);
  assert.deepEqual(chunks, ['{"reply":"Recovered","actions":[],"action":{"type":"none","payload":{}}}']);
  assert.deepEqual(calls, DEFAULT_GEMINI_MODELS.slice(0, 2));
});


test("audio attachments are routed only to Gemini because OpenAI-compatible fallback maps inline data as images", async () => {
  const audioBody = {
    ...geminiBody,
    contents: [{ role: "user", parts: [{ text: "Transcribe this audio" }, { inline_data: { mime_type: "audio/mpeg", data: "SUQz" } }] }],
  };
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return response(503, { error: { message: "Gemini unavailable" } });
  };
  const result = await generateWithFallback({
    requestOptions: { ...requestOptions, body: JSON.stringify(audioBody) },
    geminiKey: "test", groqKey: "test", openRouterKey: "test",
    enableGroq: true, enableOpenRouterZdrCompatible: true, fetchImpl, totalTimeoutMs: 10000,
  });
  assert.equal(result.ok, false);
  assert.equal(calls.some((url) => url.includes("openrouter") || url.includes("groq")), false);
  assert.ok(calls.length >= DEFAULT_GEMINI_MODELS.length);
  assert.equal(calls.every((url) => new URL(String(url)).hostname === "generativelanguage.googleapis.com"), true);
});
