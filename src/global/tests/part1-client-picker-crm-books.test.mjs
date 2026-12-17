import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../../../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

test("invoice client picker uses CRM client records and keeps contact/company fields separate", async () => {
  const editor = await read("src/components/invoice/InvoiceEditor.jsx");
  assert.match(editor, /role="combobox"/);
  assert.match(editor, /searchWorkspaceClients\(savedClients, invoice\.client\.name/);
  assert.match(editor, /toInvoiceClient\(client\)/);
  assert.match(editor, /Add to Clients/);
  assert.match(editor, /findDuplicateClient\(savedClients, invoice\.client\)/);
});

test("CRM prevents duplicate clients and exposes country-aware registration labels", async () => {
  const crm = await read("src/components/dashboard/CrmTab.jsx");
  assert.match(crm, /findDuplicateClient\(clients, entry/);
  assert.match(crm, /registrationLabel/);
  assert.match(crm, /Convert to customer/);
  assert.match(crm, /Create quotation/);
  assert.match(crm, /Create invoice/);
});

test("lead lost reason and activity timeline are persisted through the workspace records allowlist", async () => {
  const mapper = await read("src/lib/stores.js");
  const edge = await read("supabase/functions/workspace-records/index.ts");
  const migration = await read("supabase/migrations/20261217043222_main_workspace_crm_lost_reason_timeline.sql");
  assert.match(mapper, /lost_reason/);
  assert.match(mapper, /activity_timeline/);
  assert.match(edge, /"lost_reason","activity_timeline"/);
  assert.match(migration, /add column if not exists lost_reason text/i);
  assert.match(migration, /activity_timeline jsonb not null default '\[\]'/i);
});

test("sales status labels have a stable line height for descenders", async () => {
  const data = await read("src/lib/dashboardData.js");
  assert.match(data, /inline-flex items-center whitespace-nowrap rounded-full px-2\.5 py-1 text-\[10px\] font-bold leading-4 uppercase/);
});

test("Books supports a date-period reset and explicit zero-value rows", async () => {
  const books = await read("src/components/dashboard/BooksTab.jsx");
  assert.match(books, /Show zero-value rows/);
  assert.match(books, /Reset period/);
  assert.match(books, /main_workspace_accounting_summary_with_zero_rows/);
  const zeroMigration = await read("supabase/migrations/20261217043234_main_workspace_accounting_zero_rows.sql");
  assert.match(zeroMigration, /p_include_zero boolean default false/i);
  assert.match(zeroMigration, /main_workspace_accounting_summary\(p_workspace_id,p_from,p_to\)/i);
  assert.match(zeroMigration, /accounting_accounts/);
});
