import test from "node:test";
import assert from "node:assert/strict";
import { extractPartialJsonStringField, parseAssistantSseBlock, streamAssistantChat } from "./assistant-streaming.mjs";

test("extracts partial JSON reply text and decodes escapes", () => {
  assert.equal(extractPartialJsonStringField('{"reply":"Hello\\nworld\\\"!'), "Hello\nworld\"!");
  const escapedPath = JSON.stringify({ reply: "folder\\file" });
  assert.equal(extractPartialJsonStringField(escapedPath), "folder\\file");
  assert.equal(extractPartialJsonStringField('{"reply":"Hello\\nwo'), "Hello\nwo");
});

test("parses named SSE events and data payloads", () => {
  assert.deepEqual(parseAssistantSseBlock('event: delta\ndata: {"text":"abc"}\n'), { event: "delta", data: '{"text":"abc"}' });
});

test("streams reply deltas and returns final action payload", async () => {
  const events = [
    'event: delta\ndata: ' + JSON.stringify({ text: '{"reply":"Hello' }) + "\n\n",
    'event: delta\ndata: ' + JSON.stringify({ text: ' world","actions":[]}' }) + "\n\n",
    'event: complete\ndata: ' + JSON.stringify({ reply: "Hello world", pendingAction: null, pendingActions: null }) + "\n\n",
  ].join("");
  const partials = [];
  const result = await streamAssistantChat({
    url: "https://example.test/functions/v1/assistant-chat", anonKey: "anon", accessToken: "token", body: { messages: [] },
    fetchImpl: async (_url, options) => {
      assert.equal(options.headers.Accept, "text/event-stream");
      assert.equal(options.headers.Authorization, "Bearer token");
      return new Response(events, { headers: { "Content-Type": "text/event-stream" } });
    },
    onPartial: (value) => partials.push(value),
  });
  assert.equal(result.reply, "Hello world");
  assert.deepEqual(partials, ["Hello", "Hello world"]);
});

test("surfaces stream errors without pretending a response succeeded", async () => {
  const events = 'event: complete\ndata: ' + JSON.stringify({ error: "Provider unavailable" }) + "\n\n";
  await assert.rejects(() => streamAssistantChat({
    url: "https://example.test", anonKey: "anon", accessToken: "token", body: {},
    fetchImpl: async () => new Response(events, { headers: { "Content-Type": "text/event-stream" } }),
  }), /Provider unavailable/);
});

test("a reset event preserves the visible partial while a replacement provider replies", async () => {
  const events = [
    ["delta", { text: '{"reply":"Interrupted' }],
    ["reset", {}],
    ["delta", { text: '{"reply":"Recovered"}' }],
    ["complete", { reply: "Recovered" }],
  ].map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join("");
  const partials = [];
  const result = await streamAssistantChat({
    url: "https://example.test", anonKey: "anon", accessToken: "token", body: {},
    fetchImpl: async () => new Response(events),
    onPartial: (value) => partials.push(value),
  });
  assert.deepEqual(partials, ["Interrupted", "Recovered"]);
  assert.equal(result.reply, "Recovered");
});


test("preserves the last visible partial reply when the stream fails", async () => {
  const events = [
    'event: delta\ndata: {"text":"{\\\"reply\\\":\\\"Partial answer"}\n\n',
    'event: error\ndata: {"error":"Assistant response stream failed. Please retry."}\n\n',
  ].join("");
  await assert.rejects(() => streamAssistantChat({
    url: "https://example.test/assistant-chat",
    anonKey: "anon",
    accessToken: "token",
    body: {},
    fetchImpl: async () => new Response(events, { headers: { "Content-Type": "text/event-stream" } }),
  }), (error) => error.message.includes("Please retry") && error.partialReply === "Partial answer");
});


test("retries once when the connection drops before a complete response", async () => {
  let calls = 0;
  const result = await streamAssistantChat({
    url: "https://example.test", anonKey: "anon", accessToken: "token", body: { messages: [] },
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) {
        const stream = new ReadableStream({ start(controller) {
          controller.enqueue(new TextEncoder().encode('event: delta\ndata: ' + JSON.stringify({ text: '{"reply":"Half answer' }) + '\n\n'));
          controller.error(new TypeError("connection dropped"));
        }});
        return new Response(stream, { headers: { "Content-Type": "text/event-stream" } });
      }
      const events = 'event: delta\ndata: ' + JSON.stringify({ text: '{"reply":"Recovered answer"}' }) + '\n\n'
        + 'event: complete\ndata: ' + JSON.stringify({ reply: "Recovered answer" }) + '\n\n';
      return new Response(events, { headers: { "Content-Type": "text/event-stream" } });
    },
  });
  assert.equal(calls, 2);
  assert.equal(result.reply, "Recovered answer");
});


test("retries a transient server completion error but does not retry quota errors", async () => {
  let calls = 0;
  const result = await streamAssistantChat({
    url: "https://example.test", anonKey: "anon", accessToken: "token", body: {},
    fetchImpl: async () => {
      calls += 1;
      const data = calls === 1
        ? { error: "Nova could not get a complete reply.", _httpStatus: 503 }
        : { reply: "Recovered after server retry." };
      return new Response('event: complete\ndata: ' + JSON.stringify(data) + '\n\n', { headers: { "Content-Type": "text/event-stream" } });
    },
  });
  assert.equal(calls, 2);
  assert.equal(result.reply, "Recovered after server retry.");
});


test("retries a transient HTTP 503 before the event stream starts", async () => {
  let calls = 0;
  const events = 'event: complete\ndata: ' + JSON.stringify({ reply: "Recovered HTTP response." }) + '\n\n';
  const result = await streamAssistantChat({
    url: "https://example.test", anonKey: "anon", accessToken: "token", body: {},
    fetchImpl: async () => {
      calls += 1;
      return calls === 1
        ? new Response(JSON.stringify({ error: "Temporarily unavailable" }), { status: 503 })
        : new Response(events, { headers: { "Content-Type": "text/event-stream" } });
    },
  });
  assert.equal(calls, 2);
  assert.equal(result.reply, "Recovered HTTP response.");
});


test("retries a transient SSE error event carrying a server failure status", async () => {
  let calls = 0;
  const result = await streamAssistantChat({
    url: "https://example.test", anonKey: "anon", accessToken: "token", body: {},
    fetchImpl: async () => {
      calls += 1;
      const event = calls === 1
        ? 'event: error\ndata: ' + JSON.stringify({ error: "Temporary server error", _httpStatus: 500 }) + '\n\n'
        : 'event: complete\ndata: ' + JSON.stringify({ reply: "Recovered SSE response." }) + '\n\n';
      return new Response(event, { headers: { "Content-Type": "text/event-stream" } });
    },
  });
  assert.equal(calls, 2);
  assert.equal(result.reply, "Recovered SSE response.");
});


test("ignores SSE keepalive comments without treating them as message data", () => {
  assert.deepEqual(parseAssistantSseBlock(": keepalive"), { event: "message", data: "" });
});

for (const ending of ["", 'event: error\ndata: {"error":"interrupted","_httpStatus":503}\n\n', 'event: complete\ndata: {"error":"interrupted","_httpStatus":502}\n\n']) {
  test("visible partial prevents a second request after "+(ending.split("\n")[0]||"EOF"),async()=>{
    let calls=0;
    const delta='event: delta\ndata: '+JSON.stringify({text:'{"reply":"First answer'})+'\n\n';
    await assert.rejects(streamAssistantChat({
      url:"https://example.test",onPartial:()=>{},
      fetchImpl:async()=>{calls++;return new Response(delta+ending);}
    }),e=>e.partialReply==="First answer");
    assert.equal(calls,1);
  });
}
test("a completed answer survives a broken connection after the terminal event",async()=>{
  let calls=0;
  const result=await streamAssistantChat({url:"https://example.test",fetchImpl:async()=>{
    calls++;
    let first=true;
    return new Response(new ReadableStream({pull(c){
      if(!first)return c.error(new TypeError("late disconnect"));
      first=false;
      c.enqueue(new TextEncoder().encode('event: complete\ndata: {"reply":"Done"}\n\n'));
    }}));
  }});
  assert.equal(result.reply,"Done");
  assert.equal(calls,1);
});
