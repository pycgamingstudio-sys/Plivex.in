-- Persist privacy-minimized Nova request metrics for real production p50/p95 reporting.
begin;

create table if not exists public.nova_request_metrics (
  request_id text primary key check (length(request_id) between 1 and 80),
  request_class text not null check (request_class in ('simple','business','multi_step','unknown')),
  provider text not null check (length(provider) between 1 and 80),
  model text not null check (length(model) between 1 and 80),
  status integer not null check (status between 100 and 599),
  duration_ms integer not null check (duration_ms between 0 and 600000),
  ttft_ms integer check (ttft_ms is null or ttft_ms between 0 and 600000),
  created_at timestamptz not null
);

create index if not exists nova_request_metrics_created_at_idx
  on public.nova_request_metrics (created_at desc);

create index if not exists nova_request_metrics_class_created_at_idx
  on public.nova_request_metrics (request_class, created_at desc);

alter table public.nova_request_metrics enable row level security;
revoke all on public.nova_request_metrics from public, anon, authenticated;
grant all on public.nova_request_metrics to service_role;

comment on table public.nova_request_metrics is
  'Privacy-minimized Nova request latency and provider metrics. Contains no prompts, response text, workspace IDs or customer data.';

commit;
