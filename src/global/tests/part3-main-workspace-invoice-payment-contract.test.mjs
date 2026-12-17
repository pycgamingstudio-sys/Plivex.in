import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("Main Workspace invoice payment ledger is isolated from legacy Global ledgers", () => {
  const migration = read("../../../supabase/migrations/20261216000200_main_workspace_invoice_payment_ledger.sql");
  const edge = read("../../../supabase/functions/record-invoice-payment/index.ts");
  const sales = read("../../../src/components/dashboard/SalesTab.jsx");
  const logs = read("../../../src/pages/PaymentLogs.jsx");
  const stores = read("../../../src/lib/stores.js");

  assert.match(migration, /alter table public\.invoices[\s\S]*amount_paid_minor bigint/);
  assert.match(migration, /create table if not exists public\.invoice_payments/);
  assert.match(migration, /invoice_payments_workspace_idempotency_uq/);
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /guard_main_workspace_invoice_payment_fields/);
  assert.match(migration, /INVOICE_PAYMENT_FIELDS_SERVER_ONLY/);
  assert.match(migration, /v_role not in \('admin','manager'\)/);
  assert.match(migration, /upper\(p_currency_code\) <> v_currency/);
  assert.match(migration, /p_amount_minor > v_remaining_minor/);
  assert.match(migration, /set amount_paid_minor=v_new_paid_minor/);
  assert.match(migration, /invoice_snapshot',v_invoice\.invoice_snapshot/);
  assert.match(migration, /grant execute on function public\.main_workspace_record_invoice_payment[\s\S]*to service_role/);
  assert.doesNotMatch(sales, /global_record_invoice_payment|global\.invoice_payments/);
  assert.doesNotMatch(logs, /global_record_invoice_payment|global\.invoice_payments/);
  assert.match(stores, /amountPaidMinor: num\(r\.amount_paid_minor\)/);
  assert.match(stores, /isServerIssued: Boolean\(r\.id\)/);
});

test("invoice payment endpoint validates user membership and uses only the service RPC", () => {
  const edge = read("../../../supabase/functions/record-invoice-payment/index.ts");
  assert.match(edge, /authClient\.auth\.getUser\(\)/);
  assert.match(edge, /from\("profiles"\)/);
  assert.match(edge, /!\["admin", "manager"\]\.includes\(role\)/);
  assert.match(edge, /rpc\("main_workspace_record_invoice_payment"/);
  assert.doesNotMatch(edge, /from\("invoice_payments"\)\.insert/);
});

test("Sales and payment logs show server-backed balances and distinguish local notes", () => {
  const sales = read("../../../src/components/dashboard/SalesTab.jsx");
  const logs = read("../../../src/pages/PaymentLogs.jsx");
  assert.match(sales, /from\("invoice_payments"\)/);
  assert.match(sales, /functions\.invoke\("record-invoice-payment"/);
  assert.match(sales, /Partially Paid/);
  assert.match(sales, /remainingAmountFor\(it\)/);
  assert.match(sales, /it\.isServerIssued && remainingAmountFor\(it\) > 0 && statusOf\(it\) !== "Paid"/);
  assert.match(logs, /Recorded invoice payments/);
  assert.match(logs, /Legacy device-local notes only/);
});

test("invoice history and payment reminders use the remaining balance", () => {
  const history = read("../../../src/pages/InvoiceHistory.jsx");
  const sweep = read("../../../supabase/functions/sweep-invoice-reminders/index.ts");
  const confirm = read("../../../supabase/functions/confirm-payment-reminder/index.ts");
  const settings = read("../../../supabase/functions/set-invoice-reminder/index.ts");
  assert.match(history, /amountPaidMinor/);
  assert.match(history, /balanceDue/);
  assert.match(history, /Partially Paid/);
  assert.match(history, /recorded payments/);
  assert.match(sweep, /amount_paid_minor/);
  assert.match(sweep, /remainingMinor \/ 100/);
  assert.match(confirm, /remainingMinor\/100/);
  assert.match(settings, /remainingMinor <= 0/);
});

test("browser coverage exercises partial-to-paid invoice payments on desktop and mobile", () => {
  const e2e = read("../../../tests/e2e/workspace-onboarding.spec.mjs");
  assert.match(e2e, /Record payment received/);
  assert.match(e2e, /amount_minor\)\.toBe\(4000\)/);
  assert.match(e2e, /toHaveValue\("80\.00"\)/);
  assert.match(e2e, /\/invoice-history/);
  assert.match(e2e, /\/payment-logs/);
  assert.match(e2e, /width: 393, height: 852/);
});

test("payment migration is in the local migration replay manifest and CI runs its tests", () => {
  const manifest = JSON.parse(read("../../../supabase/recovered_remote_migrations/manifest.json"));
  const workflow = read("../../../.github/workflows/global-foundation.yml");
  assert.ok(manifest.local_only_files.includes("20261216000200_main_workspace_invoice_payment_ledger.sql"));
  assert.equal(manifest.local_migration_files, manifest.basename_matches.length + manifest.local_only_files.length);
  assert.match(workflow, /record-invoice-payment\/index_test\.ts/);
  assert.match(workflow, /main-workspace-invoice-payment-schema\.integration\.sql/);
  assert.match(workflow, /main-workspace-tax-invoice-issuance\.integration\.sql/);
  assert.match(workflow, /20261215090000_main_workspace_tax_invoice_issuance\.sql/);
});
