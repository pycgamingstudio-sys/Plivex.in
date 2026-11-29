# Nova request observability

`assistant-chat` emits one structured `nova_request_metric` log record per accepted request. The record contains only request ID, request class, provider/model labels, HTTP status, duration and timestamp. It does not include prompts, response text, workspace IDs, customer data or credentials.

## Fields
- `duration_ms`: end-to-end Edge Function time, including context reads and model response.
- `ttft_ms`: time from request start to the first upstream model text chunk for streamed requests; `null` when no chunk is emitted.
- `request_class`: `simple`, `business` or `multi_step`, derived from the request policy.
- `provider` / `model`: selected model route when generation succeeds.
- `status`: final HTTP status.

## Reporting
Filter Supabase Edge Function logs for `event = nova_request_metric`, export the JSON log records, then run `node scripts/report-nova-metrics.mjs exported-edge-logs.jsonl` (or pipe JSONL to stdin). The report calculates p50/p95 for `duration_ms` and `ttft_ms` separately by request class, with sample counts, time window and provider/model/status distributions. Do not claim a target is met until enough production samples exist and the measurement window is stated. The utility reports exported samples; it does not publish a durable p50/p95 dashboard or SLO alert.

## Streaming contract
- The client requests SSE only when the streaming UI is active.
- The Edge Function emits upstream text deltas for streamed conversational and business requests; the final structured response is still produced by the validated request pipeline.
- Provider fallback is permitted before the first visible token. Once visible output has started, an interruption stops the request rather than switching providers and duplicating text.
- The final `complete` event carries the validated reply and pending-action/idempotency metadata. A streamed partial reply is never authorization to write business data.
- Non-streamed requests retain the JSON response contract.

## Release acceptance gates
1. Deploy the matching `assistant-chat` Edge Function and frontend build as one coordinated release.
2. Verify authenticated SSE headers, first-token arrival, final `complete` payload, and non-stream JSON compatibility.
3. Verify a Main Workspace expense draft followed by typed `Yes` calls `assistant-confirm`, writes exactly one record, and shows it after refresh.
4. Verify negative and ambiguous confirmations do not call the confirmation endpoint.
5. Verify a stream interruption after visible output does not trigger a second provider or duplicate visible text.
6. Collect a documented production sample window before evaluating p50/p95 or quality targets.

## Deployment status and limitation
The connected Supabase project reported deployed function metadata for `assistant-chat` version 96 and `assistant-confirm` version 30 on 29 November 2026. Version metadata alone does not prove that the live function contains the current repository code or that authenticated SSE acceptance passed. Production content verification and a measured p50/p95 sample window remain open. A successful CI run is not a substitute for authenticated production acceptance.
