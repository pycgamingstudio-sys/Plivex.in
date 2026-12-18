import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migrationPath = new URL("../../../supabase/migrations/20261215190000_uae_hr_payroll_foundation.sql", import.meta.url);
const complianceMigrationPath = new URL("../../../supabase/migrations/20261215210000_uae_hr_payroll_compliance_adapters.sql", import.meta.url);
const payrollEnginePath = new URL("../../../supabase/migrations/20261217190000_people_work_payroll_engine.sql", import.meta.url);

test("UAE HR schema supports non-login employees and explicitly separates employment frameworks", async () => {
  const sql = await readFile(migrationPath, "utf8");
  assert.match(sql, /alter column user_id drop not null/i);
  assert.match(sql, /main_workspace_hr_uae_employee_create/);
  assert.match(sql, /employee_code text not null/);
  assert.match(sql, /employee_name,null,actor/);
  assert.match(sql, /'mohre_mainland','difc','adgm','other_free_zone'/);
  assert.match(sql, /'expatriate','uae_national','gcc_national'/);
  assert.match(sql, /workspace_hr_uae_statutory_rules/);
  assert.match(sql, /main_workspace_hr_uae_payroll_preview/);
  assert.match(sql, /main_workspace_hr_uae_document_create/);
  assert.match(sql, /main_workspace_hr_uae_pay_item_create/);
  assert.match(sql, /hr_pay_item_idempotency_conflict/);
  assert.match(sql, /replayed',true/);
  assert.match(sql, /main_workspace_hr_uae_statutory_rule_create/);
  assert.match(sql, /main_workspace_hr_uae_statutory_rule_verify/);
  assert.match(sql, /now\(\)-interval '30 days'/);
  assert.match(sql, /not_calculated_requires_verified_rules/);
});

test("UAE gratuity calculation is based on basic salary, excludes unpaid absence, and caps at 24 months", async () => {
  const sql = await readFile(migrationPath, "utf8");
  assert.match(sql, /eligible_days := p_service_days - p_unpaid_absence_days/);
  assert.match(sql, /eligible_days < 365 then return 0/i);
  assert.match(sql, /least\(years,5\) \* 21/);
  assert.match(sql, /greatest\(years - 5,0\) \* 30/);
  assert.match(sql, /p_basic_monthly \* 24/);
});

test("UAE compliance adapters fail closed without provider specs or cohort-matched verified pension rules", async () => {
  const sql = await readFile(complianceMigrationPath, "utf8");
  assert.match(sql, /workspace_hr_uae_wps_providers/);
  assert.match(sql, /workspace_hr_uae_wps_batches/);
  assert.match(sql, /main_workspace_hr_uae_wps_provider_create/);
  assert.match(sql, /main_workspace_hr_uae_payout_ref_set/);
  assert.match(sql, /main_workspace_hr_uae_payout_ref_verify/);
  assert.match(sql, /main_workspace_hr_uae_wps_batch_prepare/);
  assert.match(sql, /main_workspace_hr_uae_pension_profile_set/);
  assert.match(sql, /main_workspace_hr_uae_pension_rule_create/);
  assert.match(sql, /awaiting_provider_activation/);
  assert.match(sql, /integration_mode in \('api','sif_file'\)/);
  assert.match(sql, /provider_spec_verified_at/);
  assert.match(sql, /independent_provider_review_required/);
  assert.match(sql, /pension_first_insured_date/);
  assert.match(sql, /pension_law_code/);
  assert.match(sql, /pension_registration_status <> 'registered'/);
  assert.match(sql, /law_code=prof\.pension_law_code/);
  assert.match(sql, /pension_employment_sector/);
  assert.match(sql, /first_insured_from/);
  assert.match(sql, /first_insured_to/);
  assert.match(sql, /source_checked_at>=now\(\)-interval '30 days'/);
  assert.match(sql, /independent_rule_review_required/);
  assert.match(sql, /salary_below_rule_minimum/);
  assert.match(sql, /'applied_to_payroll',false/);
});


test("UAE payroll run calculation uses country-specific employee data and blocks missing pension evidence", async () => {
  const sql = await readFile(payrollEnginePath, "utf8");
  assert.match(sql, /main_workspace_hr_uae_payroll_run_create/);
  assert.match(sql, /main_workspace_hr_uae_payroll_calculate/);
  assert.match(sql, /uae_employee_profile_required/);
  assert.match(sql, /full_period_employment_contract_required/);
  assert.match(sql, /uae_payroll_requires_aed_workspace_currency/);
  assert.match(sql, /uae_payroll_currency_locked_by_history/);
  assert.match(sql, /main_workspace_hr_uae_pension_preview/);
  assert.match(sql, /verified_pension_rule_required_for_employee/);
  assert.match(sql, /hr\.uae\.payroll\.calculate/);
  assert.match(sql, /attendance_adjustments','not_applied'/);
  assert.match(sql, /leave_adjustments','not_applied'/);
});

test("UAE payroll operations retain shared approval/accounting and do not claim live WPS transmission", async () => {
  const engine = await readFile(payrollEnginePath, "utf8");
  const adapters = await readFile(complianceMigrationPath, "utf8");
  const ui = await readFile(new URL("../../../src/components/workspace/payroll/WorkspaceUAEPayroll.jsx", import.meta.url), "utf8");
  assert.match(ui, /main_workspace_hr_command/);
  assert.match(ui, /main_workspace_hr_can_review/);
  assert.match(ui, /UAE compliance review queue/);
  assert.match(ui, /request/);
  assert.match(ui, /finalize/);
  assert.match(engine, /main_workspace_hr_uae_review_queue/);
  assert.match(engine, /hr_rule_review_access_denied/);
  assert.match(adapters, /awaiting_provider_activation/);
  assert.match(adapters, /ready_for_adapter/);
  assert.match(adapters, /provider_spec_verified_at/);
  assert.match(adapters, /main_workspace_hr_uae_wps_batch_prepare/);
  assert.match(adapters, /provider-neutral/i);
});

test("both UAE review screens use the independent statutory verification command", async () => {
  const view = await readFile(new URL("../../components/workspace/payroll/WorkspaceUAEPayroll.jsx", import.meta.url), "utf8");
  const schema = await readFile(complianceMigrationPath, "utf8");
  const calls = [...view.matchAll(/call\("(main_workspace_hr_uae_\w+_rule_verify)", \{ rule_id: rule\.id \}/g)];
  assert.equal(calls.length, 2);
  for (const [, rpc] of calls) {
    assert.ok(schema.includes("function public." + rpc + "(w text,k uuid,v jsonb)"), rpc);
  }
  assert.match(schema, /rule\.created_by=actor then raise exception 'independent_rule_review_required'/);
});
