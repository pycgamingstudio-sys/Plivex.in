import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const delivery = await readFile(new URL("../../../supabase/functions/workspace-platform/marketing.ts", import.meta.url), "utf8");
const sql = await readFile(new URL("../../../supabase/migrations/20261211075349_business_os_marketing.sql", import.meta.url), "utf8");
const experiments = await readFile(new URL("../../../supabase/migrations/20261217060010_part2_marketing_ab_testing.sql", import.meta.url), "utf8");

test("marketing delivery is workspace and permission bound, with WhatsApp fail-closed", () => {
  assert.match(delivery, /MARKETING_SENDER_WORKSPACE/);
  assert.match(delivery, /main_workspace_user_has_permission/);
  assert.match(delivery, /main_workspace_user_can_access_scope/);
  assert.match(delivery, /WHATSAPP MARKETING DISABLED/);
  assert.match(delivery, /PROVIDER_RECEIPT_REQUIRES_REVIEW/);
});

test("campaign send remains consent, approval, daily-cap and provider gated", () => {
  assert.match(sql, /s\.granted/);
  assert.match(sql, /main_workspace_request_approval_v2/);
  assert.match(sql, /daily_cap_reached/);
  assert.match(sql, /MARKETING_SENDER_WORKSPACE/);
});

test("A/B variants must use matching channel and exactly 100 percent allocation before queue", () => {
  assert.match(experiments, /experiment_variant_template_mismatch/);
  assert.match(experiments, /experiment_allocation_must_equal_100/);
  assert.match(experiments, /allocation_percent/);
  assert.match(experiments, /variant_id/);
});
