import test from "node:test";
import assert from "node:assert/strict";
import { findDuplicateClient, searchWorkspaceClients, toInvoiceClient, appendLeadTimeline } from "./client-directory.js";

const clients = [
  { id: "1", name: "Alex Morgan", company: "Northwind", email: "alex@northwind.test", phone: "+44 7700 900123", gstin: "GB123456789", address: "London" },
  { id: "2", name: "Priya Shah", company: "Contoso", email: "priya@contoso.test", phone: "+91 98765 43210" },
];

test("client typeahead searches contact, company, email and phone", () => {
  assert.deepEqual(searchWorkspaceClients(clients, "northwind").map((item) => item.id), ["1"]);
  assert.deepEqual(searchWorkspaceClients(clients, "98765").map((item) => item.id), ["2"]);
  assert.deepEqual(searchWorkspaceClients(clients, "").map((item) => item.id), []);
});

test("selecting a CRM client fills invoice contact and company fields separately", () => {
  assert.deepEqual(toInvoiceClient(clients[0]), {
    name: "Alex Morgan", company: "Northwind", email: "alex@northwind.test",
    phone: "+44 7700 900123", gstin: "GB123456789", address: "London",
  });
});

test("duplicate detection checks normalized email, phone and contact/company pair", () => {
  assert.equal(findDuplicateClient(clients, { name: "Other", email: " ALEX@NORTHWIND.TEST " }).id, "1");
  assert.equal(findDuplicateClient(clients, { name: "Other", phone: "+44-7700-900123" }).id, "1");
  assert.equal(findDuplicateClient(clients, { name: "alex morgan", company: "northwind" }).id, "1");
  assert.equal(findDuplicateClient(clients, { name: "Alex Morgan", company: "Northwind" }, "1"), null);
});

test("lead timeline appends lifecycle events and caps retained history", () => {
  const next = appendLeadTimeline({ activityTimeline: [{ at: "old" }] }, { type: "stage_changed", toStage: "Won" }, "now");
  assert.equal(next.length, 2);
  assert.deepEqual(next[1], { at: "now", type: "stage_changed", toStage: "Won" });
  assert.equal(appendLeadTimeline({ activityTimeline: Array.from({ length: 100 }, (_, i) => i) }, { type: "updated" }).length, 100);
});

import { filterAndSortClients, toClientCsv } from "./client-directory.js";
import { findClientDuplicate, findClientDuplicates } from "../../../supabase/functions/workspace-records/validation.mjs";

test("client directory filtering supports companies, individuals and contact completeness", () => {
  const records = [
    { id: "1", name: "Ada", company: "Analytical Engines", email: "ada@example.com", phone: "+44 12345678" },
    { id: "2", name: "Grace", company: "", email: "", phone: "+1 555 123 4567" },
    { id: "3", name: "Katherine", company: "NASA", email: "kat@example.com", phone: "" },
  ];
  assert.deepEqual(filterAndSortClients(records, "", "companies").map((c) => c.id), ["1", "3"]);
  assert.deepEqual(filterAndSortClients(records, "", "individuals").map((c) => c.id), ["2"]);
  assert.deepEqual(filterAndSortClients(records, "", "with-email").map((c) => c.id), ["1", "3"]);
  assert.deepEqual(filterAndSortClients(records, "analytical", "all").map((c) => c.id), ["1"]);
});

test("client directory sorting supports normalized name and newest-first", () => {
  const records = [
    { id: "1", name: "Zoe", created_at: "2026-01-01T00:00:00Z" },
    { id: "2", name: "ada", created_at: "2026-03-01T00:00:00Z" },
  ];
  assert.deepEqual(filterAndSortClients(records, "", "all", "name-asc").map((c) => c.id), ["2", "1"]);
  assert.deepEqual(filterAndSortClients(records).map((c) => c.id), ["2", "1"]);
});

test("client CSV export quotes fields and neutralizes spreadsheet formulas", () => {
  const csv = toClientCsv([{ name: '=HYPERLINK("https://example.com")', company: "Acme, Inc.", email: "a@example.com", phone: "+1 555", gstin: "", address: '12 "Main" St' }]);
  assert.ok(csv.startsWith('"Client name","Company"'));
  assert.ok(csv.includes('"\'=HYPERLINK(""https://example.com"")"'));
  assert.ok(csv.includes('"Acme, Inc."'));
  assert.ok(csv.includes('"12 ""Main"" St"'));
});

test("server-side client duplicate validation ignores the current record and catches normalized matches", () => {
  const existing = [
    { id: "1", name: "Alex Morgan", company: "Northwind", email: "alex@northwind.test", phone: "+44 7700 900123" },
    { id: "2", name: "Priya Shah", company: "Contoso", email: "priya@contoso.test", phone: "+91 98765 43210" },
  ];
  assert.equal(findClientDuplicate(existing, { name: "Other", email: " ALEX@NORTHWIND.TEST " }).id, "1");
  assert.equal(findClientDuplicate(existing, { name: "Other", phone: "+44-7700-900123" }).id, "1");
  assert.equal(findClientDuplicate(existing, { name: "alex morgan", company: "northwind" }).id, "1");
  assert.equal(findClientDuplicate(existing, { name: "Alex Morgan", company: "Northwind" }, "1"), null);
});

test("server duplicate matching reports ambiguous matches instead of silently collapsing them", () => {
  const existing = [
    { id: "1", name: "Alex Morgan", company: "Northwind", email: "alex@northwind.test", phone: "+44 7700 900123" },
    { id: "2", name: "Alex Morgan", company: "Northwind Europe", email: "other@northwind.test", phone: "+44 7700 900123" },
  ];
  assert.deepEqual(findClientDuplicates(existing, { name: "Alex Morgan", company: "Northwind", phone: "+44 7700 900123" }).map((client) => client.id), ["1", "2"]);
});
