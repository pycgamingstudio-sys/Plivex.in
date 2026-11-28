import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration=readFileSync(new URL("../../../supabase/migrations/20261128170000_main_workspace_recurring_schedule_anchor_dates.sql",import.meta.url),"utf8");
const invoiceSave=readFileSync(new URL("../../../supabase/migrations/20261128130100_persist_invoice_hsn_unit_metadata.sql",import.meta.url),"utf8");
const source=readFileSync(new URL("../../../supabase/migrations/20261123031536_main_workspace_recurring_invoice_schedules.sql",import.meta.url),"utf8");
const panel=readFileSync(new URL("../../components/workspace/WorkspaceRecurringInvoices.jsx",import.meta.url),"utf8");
const workflow=readFileSync(new URL("../../../.github/workflows/global-foundation.yml",import.meta.url),"utf8");

test("Recurring schedules retain their original day and month anchors",()=>{
  assert.match(migration,/anchor_day_of_month smallint/);
  assert.match(migration,/anchor_month smallint/);
  assert.match(migration,/before insert on public\.recurring_invoice_schedules/);
  assert.match(migration,/new\.anchor_day_of_month:=extract\(day from new\.next_run_on\)/);
  assert.match(migration,/new\.anchor_month:=extract\(month from new\.next_run_on\)/);
});

test("Monthly recurrence clamps short months without permanently drifting the anchor day",()=>{
  assert.match(migration,/date_trunc\('month',p_current\)\+make_interval\(months=>p_interval_count\)/);
  assert.match(migration,/least\(p_anchor_day,v_last_day\)/);
  assert.match(migration,/make_date\(v_year,v_month,least\(p_anchor_day,v_last_day\)\)/);
});

test("Yearly recurrence preserves the original month and safely handles leap years",()=>{
  assert.ok(migration.includes("v_year:=extract(year from p_current)::integer+p_interval_count;"));
  assert.ok(migration.includes("v_month:=p_anchor_month;"));
  assert.match(migration,/main_workspace_next_recurring_date\(\s*v_schedule\.next_run_on,\s*v_schedule\.frequency,\s*v_schedule\.interval_count,\s*v_schedule\.anchor_day_of_month,\s*v_schedule\.anchor_month\s*\)/);
});

test("Recurring invoice drafts preserve India HSN/SAC and unit metadata",()=>{
  assert.ok(migration.includes("invoice_id,description,quantity,rate,gst_rate,hsn_sac_code,unit_code"));
  assert.ok(migration.includes("select v_new_id,description,quantity,rate,gst_rate,hsn_sac_code,unit_code"));
});

test("The recurring draft generator uses the shared anchored date calculation for both retry and normal advancement",()=>{
  const generator=migration.slice(migration.indexOf("create or replace function public.main_workspace_generate_recurring_invoice_drafts"),migration.indexOf("$function$;",migration.indexOf("create or replace function public.main_workspace_generate_recurring_invoice_drafts"))+11);
  assert.equal((generator.match(/main_workspace_next_recurring_date\(/g)||[]).length,2);
  assert.match(source,/main_workspace_generate_recurring_invoice_drafts/);
});


test("Anchor-date replacement preserves the Main Workspace country and currency guard",()=>{
  assert.match(migration,/source_country_code/);
  assert.match(migration,/source_currency_code/);
  assert.match(migration,/v_country is distinct from v_schedule\.source_country_code/);
  assert.match(migration,/v_currency is distinct from v_schedule\.source_currency_code/);
  assert.match(migration,/schedule_paused_country_changed/);
  assert.match(migration,/workspaceCountryCode/);
  assert.match(migration,/sourceCurrencyCode/);
});

test("Recurring generator pauses when the source invoice is no longer issued or its currency changed",()=>{
  assert.match(migration,/v_source\.currency is distinct from v_schedule\.source_currency_code/);
  assert.match(migration,/v_source\.is_draft or lower\(v_source\.status\) in \('draft','cancelled','void'\)/);
  assert.match(migration,/schedule_paused_source_invoice_unavailable/);
});


test("Recurring schedule creation is fingerprint-bound and idempotent across client retries",()=>{
  assert.match(migration,/creation_idempotency_key uuid/);
  assert.match(migration,/creation_fingerprint text/);
  assert.match(migration,/recurring_invoice_schedule_idempotency_idx/);
  assert.match(migration,/p_idempotency_key uuid/);
  assert.match(migration,/recurring:'\|\|p_idempotency_key::text/);
  assert.match(migration,/idempotency_conflict/);
  assert.match(migration,/duplicate',true/);
  assert.match(panel,/creationKey/);
  assert.match(panel,/p_idempotency_key:creationKey/);
  assert.match(panel,/if\(ok\)setCreationKey\(crypto\.randomUUID\(\)\)/);
});


test("Recurring schedule API rejects null frequency and interval inputs",()=>{
  assert.match(migration,/p_frequency is null or p_interval_count is null/);
});


test("Recurring schedule status retries are idempotent and terminal schedules cannot be reactivated",()=>{
  assert.match(migration,/v_current_status in \('completed','cancelled'\)/);
  assert.match(migration,/schedule_terminal/);
  assert.match(migration,/v_current_status=p_status then return jsonb_build_object\('ok',true,'duplicate',true\)/);
  assert.match(migration,/v_current_status='active' and p_status in \('paused','cancelled'\)/);
  assert.match(migration,/v_current_status='paused' and p_status in \('active','cancelled'\)/);
});


test("Recurring schedule status API rejects null transitions",()=>{
  assert.match(migration,/p_status is null or p_status not in \('active','paused','cancelled'\)/);
});


test("Recurring schedule creation and generation reject source invoices from a different workspace country",()=>{
  assert.match(migration,/source_invoice_country_mismatch/);
  assert.match(migration,/invoice_snapshot->>'workspaceCountryCode'/);
  assert.match(migration,/invoice_snapshot->'globalTax'->>'countryCode'/);
  assert.match(migration,/v_source_country is not null and upper\(v_source_country\) is distinct from v_schedule\.source_country_code/);
  assert.match(migration,/source_country_code',v_source_country/);
});


test("Recurring draft generation is compatible with the invoices status constraint",()=>{
  assert.match(migration,/drop constraint if exists invoices_status_check/);
  assert.match(migration,/check\(status in \('Draft','Pending','Paid','Cancelled'\)\)/);
});


test("Recurring invoice PostgreSQL lifecycle integration is wired into Global Foundation CI",()=>{
 const integration=readFileSync(new URL("../../../supabase/tests/main-workspace-recurring-invoices.integration.sql",import.meta.url),"utf8");
 assert.match(workflow,/Run Main Workspace recurring invoice integration tests/);
 assert.ok(workflow.includes("supabase/tests/main-workspace-recurring-invoices.integration.sql"));
 assert.match(integration,/main_workspace_generate_recurring_invoice_drafts/);
 assert.match(integration,/HSN\/SAC or unit metadata/);
 assert.match(integration,/source_invoice_country_mismatch/);
 assert.match(integration,/source_invoice_currency_mismatch/);
 assert.match(integration,/schedule_terminal/);
});


test("Invoice save accepts Draft only when the explicit is_draft flag is true",()=>{
  assert.match(invoiceSave,/if _status not in \('Draft','Pending','Paid'\) or \(_status = 'Draft' and not _draft\)/);
});
