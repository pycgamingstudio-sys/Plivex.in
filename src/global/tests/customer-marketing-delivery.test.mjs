import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const delivery = await readFile(new URL("../../../supabase/functions/workspace-platform/marketing.ts", import.meta.url), "utf8");
const sql = await readFile(new URL("../../../supabase/migrations/20261211075349_business_os_marketing.sql", import.meta.url), "utf8");
const experiments = await readFile(new URL("../../../supabase/migrations/20261217060010_part2_marketing_ab_testing.sql", import.meta.url), "utf8");
const reviewMigration = await readFile(new URL("../../../supabase/migrations/20261217184500_customer_marketing_event_review.sql", import.meta.url), "utf8");
const emailOnlyMigration = await readFile(new URL("../../../supabase/migrations/20261218100000_customer_marketing_brevo_email_only.sql", import.meta.url), "utf8");
const campaignUi = await readFile(new URL("../../components/workspace/WorkspaceCampaigns.jsx", import.meta.url), "utf8");

test("marketing delivery is workspace-bound and sends through Brevo only", () => {
  assert.match(delivery, /MARKETING_SENDER_WORKSPACE/);
  assert.match(delivery, /main_workspace_user_has_permission/);
  assert.match(delivery, /main_workspace_user_can_access_scope/);
  assert.match(delivery, /BREVO_API_KEY/);\n  assert.match(delivery, /api\\.brevo\\.com\\/v3\\/smtp\\/email/);\n  assert.match(delivery, /receipt\\.messageId/);\n  assert.doesNotMatch(delivery, /RESEND_API_KEY|api\\.resend\\.com|whatsapp/i);
  assert.match(delivery, /PROVIDER_RECEIPT_REQUIRES_REVIEW/);
});

test("campaign send remains consent, approval, daily-cap and provider gated", () => {
  assert.match(sql, /s\.granted/);
  assert.match(sql, /main_workspace_request_approval_v2/);
  assert.match(sql, /daily_cap_reached/);
});

test("A/B variants must use matching channel and exactly 100 percent allocation before queue", () => {
  assert.match(experiments, /experiment_variant_template_mismatch/);
  assert.match(experiments, /experiment_allocation_must_equal_100/);
  assert.match(experiments, /allocation_percent/);
  assert.match(experiments, /variant_id/);
});

test("trigger events have an audited review or skip action without implicit sending", () => {
  assert.match(reviewMigration, /status='pending_review'/);
  assert.match(reviewMigration, /marketing\.trigger_event_/);
  assert.match(reviewMigration, /business_access\.marketing_access\(w\)/);
  assert.match(campaignUi, /main_workspace_marketing_review_event/);
  assert.match(campaignUi, /Mark reviewed/);
  assert.match(campaignUi, /Skip event/);
  assert.match(campaignUi, /No message was sent/);
});
\n\ntest("marketing schema rejects new non-email templates and campaign references", () => {\n  assert.match(emailOnlyMigration, /workspace_marketing_templates_email_only/);\n  assert.match(emailOnlyMigration, /workspace_marketing_consents_email_only/);\n  assert.match(emailOnlyMigration, /NOT VALID/);\n  assert.match(emailOnlyMigration, /unsupported_marketing_channel/);\n  assert.match(campaignUi, /value="email"/);\n  assert.doesNotMatch(campaignUi, /whatsapp/i);\n});\n