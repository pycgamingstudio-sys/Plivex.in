import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migrationPath = new URL("../../supabase/migrations/20261215190000_uae_hr_payroll_foundation.sql", import.meta.url);

test("UAE HR schema supports non-login employees and explicitly separates employment frameworks", async () => {
  const sql = await readFile(migrationPath, "utf8");
  assert.match(sql, /alter column user_id drop not null/i);
  assert.match(sql, /main_workspace_hr_uae_employee_create/);
  assert.match(sql, /employee_code text not null/);
  assert.match(sql, /employee_name,null,actor/);
  assert.match(sql, /'mohre_mainland','difc','adgm','other_free_zone'/);
  assert.match(sql, /'expatriate','uae_national','gcc_national'/);
  assert.match(sql, /workspace_hr_uae_statutory_rules/);\n  assert.match(sql, /main_workspace_hr_uae_payroll_preview/);\n  assert.match(sql, /main_workspace_hr_uae_document_create/);\n  assert.match(sql, /main_workspace_hr_uae_pay_item_create/);\n  assert.match(sql, /main_workspace_hr_uae_statutory_rule_create/);\n  assert.match(sql, /main_workspace_hr_uae_statutory_rule_verify/);\n  assert.match(sql, /now\(\)-interval '30 days'/);\n  assert.match(sql, /not_calculated_requires_verified_rules/);
});

test("UAE gratuity calculation is based on basic salary, excludes unpaid absence, and caps at 24 months", async () => {
  const sql = await readFile(migrationPath, "utf8");
  assert.match(sql, /eligible_days := p_service_days - p_unpaid_absence_days/);
  assert.match(sql, /eligible_days < 365 then return 0/i);
  assert.match(sql, /least\(years,5\) \* 21/);
  assert.match(sql, /greatest\(years - 5,0\) \* 30/);
  assert.match(sql, /p_basic_monthly \* 24/);
});
