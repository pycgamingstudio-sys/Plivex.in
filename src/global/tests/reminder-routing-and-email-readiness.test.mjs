import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const navigation = await readFile(new URL("../../components/invoice/InvoiceNavigation.jsx", import.meta.url), "utf8");
const reminders = await readFile(new URL("../../pages/InvoiceHistory.jsx", import.meta.url), "utf8");
const endpoint = await readFile(new URL("../../../supabase/functions/workspace-email-readiness/index.ts", import.meta.url), "utf8");
const panel = await readFile(new URL("../../components/workspace/WorkspaceEmailReadiness.jsx", import.meta.url), "utf8");
const share = await readFile(new URL("../../../supabase/functions/invoice-share/index.ts", import.meta.url), "utf8");

test("reminder All and History tabs route to their respective reminder views", () => {
  assert.match(navigation, /\["All", "\/workspace\/reminders"\]/);
  assert.match(navigation, /\["History", "\/invoice-history\?view=reminders"\]/);
  assert.match(reminders, /defaultReminderLanguage/);
});

test("Brevo readiness exposes provider, key status, sender and opt-in test send", () => {
  assert.match(endpoint, /BREVO_API_KEY/);
  assert.match(endpoint, /BREVO_FROM_EMAIL/);
  assert.match(endpoint, /action!=="test_send"/);
  assert.match(endpoint, /api\.brevo\.com\/v3\/smtp\/email/);
  assert.match(panel, /Provider/);
  assert.match(panel, /API key status/);
  assert.match(panel, /From address/);
  assert.match(panel, /Test Send/);
});

test("invoice share links preserve workspace locale and reject draft invoice shares", () => {
  assert.match(share, /workspaceLocaleCode/);
  assert.match(share, /Only issued, payable invoices can be shared/);
});
