-- Durable, privacy-minimized SLO breach events. Delivery routing remains separate.
begin;

create table if not exists public.nova_slo_alert_events (
  request_id text primary key check (length(request_id) between 1 and 80),
  request_class text not null check (request_class in ('simple','business','multi_step','unknown')),
  provider text not null check (length(provider) between 1 and 80),
  model text not null check (length(model) between 1 and 80),
  status integer not null check (status between 100 and 599),
  duration_ms integer check (duration_ms is null or duration_ms between 0 and 600000),
  ttft_ms integer check (ttft_ms is null or ttft_ms between 0 and 600000),
  duration_threshold_ms integer not null check (duration_threshold_ms between 1 and 600000),
  ttft_threshold_ms integer not null check (ttft_threshold_ms between 1 and 600000),
  breaches text[] not null check (
    cardinality(breaches) > 0
    and breaches <@ array['server_error','duration_slo','ttft_slo']::text[]
  ),
  created_at timestamptz not null
);

create index if not exists nova_slo_alert_events_created_at_idx
  on public.nova_slo_alert_events (created_at desc);

create index if not exists nova_slo_alert_events_provider_created_at_idx
  on public.nova_slo_alert_events (provider, created_at desc);

alter table public.nova_slo_alert_events enable row level security;
revoke all on public.nova_slo_alert_events from public, anon, authenticated;
grant all on public.nova_slo_alert_events to service_role;

comment on table public.nova_slo_alert_events is
  'Durable SLO breach event log containing only request routing and timing metadata; no prompts, response text or workspace identifiers. External notification delivery is not implied.';

commit;
