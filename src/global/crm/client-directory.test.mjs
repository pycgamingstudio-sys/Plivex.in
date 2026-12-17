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
