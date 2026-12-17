import test from "node:test";
import assert from "node:assert/strict";
import { filterWorkspaceLeads, scoreLead } from "./lead-management.js";

const leads = [
  { id: "1", name: "Northwind", email: "sales@northwind.test", phone: "+1 555 123 4567", company: "Northwind", requirement: "ERP", value: 12000, next_follow_up_at: "2026-12-16T10:00:00Z", owner_id: "u1", stage: "Qualified", score: 100 },
  { id: "2", name: "Contoso", company: "Contoso", owner_id: "u2", stage: "New Lead", score: 15 },
  { id: "3", name: "Unassigned", owner_id: null, stage: "New Lead", score: 0 },
  { id: "4", name: "Closed", owner_id: "u1", stage: "Won", next_follow_up_at: "2026-12-01T10:00:00Z", score: 90 },
];

test("lead scoring is deterministic and exposes earned and missing signals", () => {
  const result = scoreLead({
    email: "a@example.test", phone: "+1 555", company: "Acme",
    requirement: "Accounting", value: 500, nextFollowUpAt: "2026-12-18T10:00",
  });
  assert.equal(result.score, 100);
  assert.equal(result.earned.length, 6);
  assert.equal(result.missing.length, 0);
  const incomplete = scoreLead({ name: "New lead" });
  assert.equal(incomplete.score, 0);
  assert.deepEqual(incomplete.missing.map((factor) => factor.key), ["email", "phone", "company", "requirement", "value", "followUp"]);
});

test("lead filters scope mine, unassigned, overdue, high-score and search", () => {
  const now = Date.parse("2026-12-17T10:00:00Z");
  assert.deepEqual(filterWorkspaceLeads(leads, { filter: "mine", userId: "u1", now }).map((lead) => lead.id), ["1", "4"]);
  assert.deepEqual(filterWorkspaceLeads(leads, { filter: "unassigned", userId: "u1", now }).map((lead) => lead.id), ["3"]);
  assert.deepEqual(filterWorkspaceLeads(leads, { filter: "overdue", userId: "u1", now }).map((lead) => lead.id), ["1"]);
  assert.deepEqual(filterWorkspaceLeads(leads, { filter: "high-score", userId: "u1", now }).map((lead) => lead.id), ["1", "4"]);
  assert.deepEqual(filterWorkspaceLeads(leads, { query: "northwind", now }).map((lead) => lead.id), ["1"]);
});

test("workspace lead filters safely handle missing collections and invalid dates", () => {
  assert.deepEqual(filterWorkspaceLeads(null), []);
  assert.deepEqual(filterWorkspaceLeads([{ id: "1", next_follow_up_at: "not-a-date" }], { filter: "overdue" }), []);
});
