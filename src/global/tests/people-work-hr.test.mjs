import test from "node:test";
import assert from "node:assert/strict";
import { documentExpiryState, filterEmployees, safeDocumentFilename } from "../../components/workspace/hr/hrModel.mjs";

const employees = [
  { name: "Asha Rao", employee_code: "EMP-01", employment_status: "active", job_title: "Designer", department_name: "Product" },
  { name: "Kabir Das", employee_code: null, employment_status: "probation", job_title: "Analyst", department_name: "Finance" },
  { name: "Mina", employment_status: "terminated", work_email: "mina@example.test" },
];

test("employee directory filters by profile fields and employment status", () => {
  assert.deepEqual(filterEmployees(employees, "finance").map((item) => item.name), ["Kabir Das"]);
  assert.deepEqual(filterEmployees(employees, "", "active").map((item) => item.name), ["Asha Rao"]);
  assert.deepEqual(filterEmployees(employees, "mina@example.test").map((item) => item.name), ["Mina"]);
});

test("document expiry states handle expired, near-expiry and no-expiry records", () => {
  const today = new Date("2026-12-17T12:00:00Z");
  assert.equal(documentExpiryState("2026-12-16", today), "expired");
  assert.equal(documentExpiryState("2027-01-16", today), "expiring");
  assert.equal(documentExpiryState("2027-02-01", today), "current");
  assert.equal(documentExpiryState(null, today), "no-expiry");
});

test("uploaded document filenames are reduced to safe basename characters", () => {
  assert.equal(safeDocumentFilename("../../my id.pdf"), "my_id.pdf");
  assert.equal(safeDocumentFilename("passport scan.png"), "passport_scan.png");
});
