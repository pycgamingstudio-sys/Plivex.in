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

## Durable metric samples

New requests are also written to `public.nova_request_metrics` by the Edge Function using its server-only service-role key and a background task. The table stores only request ID, request class, provider/model labels, HTTP status, duration, TTFT and timestamp. RLS is enabled and all access is revoked from `anon` and `authenticated`; only `service_role` can write/read it. It intentionally has no workspace ID, customer identity, prompt or response columns.

A simple seven-day sample query for the Supabase SQL editor:

```sql
select
  request_class,
  count(*) as sample_count,
  percentile_cont(0.50) within group (order by duration_ms) as p50_duration_ms,
  percentile_cont(0.95) within group (order by duration_ms) as p95_duration_ms,
  percentile_cont(0.50) within group (order by ttft_ms) filter (where ttft_ms is not null) as p50_ttft_ms,
  percentile_cont(0.95) within group (order by ttft_ms) filter (where ttft_ms is not null) as p95_ttft_ms,
  count(*) filter (where status >= 500) as http_5xx_count
from public.nova_request_metrics
where created_at >= now() - interval '7 days'
group by request_class
order by request_class;
```

This provides durable samples for measured latency reporting after the migration and matching Edge Function code are deployed. It does not itself create a dashboard, scheduled alert delivery or retention policy; those remain separate operational work.


## Structured SLO breach events

The assistant-chat Edge Function emits a separate `nova_slo_breach` JSON log record when a request exceeds the current per-request thresholds (15 seconds total duration or 5 seconds time-to-first-token), or returns a server error (HTTP 5xx). The record contains only request ID, request class, provider/model labels, status, timings, thresholds and breach labels. It excludes prompts, response text, workspace IDs, customer data and credentials.

These are searchable operational log events, not an external notification channel. Pager/email/Slack delivery and a durable SLO dashboard remain separate operational work. Rate-limited HTTP 429 responses are not classified as server errors.

## Private owner monitoring surface

The repository includes a private Owner Controls → Nova AI Monitoring panel. The authenticated `owner-controls` Edge Function first enforces owner access and MFA assurance, then calls the service-role-only `owner_controls_nova_monitoring_overview()` RPC. The RPC aggregates:
- 24-hour request count, HTTP errors, average and p95 duration, average TTFT and latest request timestamp.
- 24-hour SLO breach count and latest breach.
- Enabled, overdue and failed scheduled tasks plus 24-hour task-run outcomes.
- Seven-day provider/model/request-class and SLO breakdowns.

The RPC returns aggregated routing/timing metadata only. It does not return prompt text, response text, workspace IDs, customer data, memory, attachments or scheduler secrets. The function is revoked from `PUBLIC`, `anon` and `authenticated`, and granted to `service_role`; the Edge Function is the owner-authenticated gateway. The migration is `20261207120000_owner_controls_nova_monitoring.sql`.

**Deployment and operations caveats:** repository presence and isolated migration CI do not prove that this migration is applied in production or that production metrics have accumulated. The UI must continue to show Untested/Stale/Not configured rather than implying health when evidence is missing. A scheduled retention policy and external alert delivery (email/Slack/PagerDuty) are not implemented by this RPC and remain separate operational work.


## Automated telemetry retention

Migration `20261210120000_nova_observability_retention.sql` schedules a daily database cleanup at 03:17 UTC:
- `nova_request_metrics`: retain 90 days.
- `nova_slo_alert_events`: retain 180 days.

The purge function returns deleted-row counts and the configured windows, is executable only by `service_role` and the database scheduler role, and is not callable by `anon` or `authenticated`. The disposable PostgreSQL acceptance test inserts old and recent fixtures, verifies only expired rows are deleted, checks least-privilege grants and confirms the cron schedule exists. This retention does not delete conversation history, memories, documents or business records.


## Production rollout status — 2026-12-10

The Phase 4 retention migration `20261210120000_nova_observability_retention.sql` is merged and passed disposable PostgreSQL replay/integration checks, but the production Supabase applied-migration inventory did not contain it during the Phase 5 audit. The Cloudflare Worker deployment does not apply Supabase migrations. Therefore the production scheduled purge is not yet active. Do not claim production retention enforcement until the migration is separately reviewed and applied.
