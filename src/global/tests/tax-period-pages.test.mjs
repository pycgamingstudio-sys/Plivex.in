import test from "node:test";
import assert from "node:assert/strict";
import { generateGSTR1, taxPeriodRows } from "../../lib/gstrExport.js";
import { completeTaxInvoices } from "../../lib/taxInvoicePages.js";

const current = new Date(2027, 0, 2);
const invoice = { id: "1", number: "A1", issue_date: "2027-01-01", currency: "INR",
  status: "Pending", subtotal: 250, total: 295, cgst: 22.5, sgst: 22.5, igst: 0, tax_rate: 18,
  invoice_snapshot: { client: { address: "Maharashtra" } } };
const excluded = [{ is_draft: true }, { isDraft: true },
  ...["Cancelled", "draft", "void", "pending_approval", "rejected", "awaiting_approval"].map(status => ({ status }))
].map((row, i) => ({ ...invoice, id: "x" + i, currency: "USD", ...row }));

test("issued invoices only, including unpaid sales, within calendar month", () => {
  const last = { ...invoice, issue_date: "2026-12-31" };
  const rows = [last, invoice, ...excluded, { ...invoice, issue_date: "2027-02-01" }];
  assert.deepEqual(taxPeriodRows(rows, "month", current), [invoice]);
  assert.deepEqual(taxPeriodRows(rows, "last", current), [last]);
  assert.equal(taxPeriodRows(rows, "all", current).length, 3);
});

test("GSTR-1 includes first-day GST, ignores unissued FX and blocks issued FX", () => {
  const run = rows => generateGSTR1("27AAPFU0939F1ZV", "012027", rows);
  const result = run([invoice, ...excluded]);
  assert.equal(result.b2cs[0].txval, 250);
  assert.equal(result.b2cs[0].camt + result.b2cs[0].samt, 45);
  assert.throws(() => run([{ ...invoice, currency: "USD" }]), /verified INR/);
});

test("full first batch triggers workspace-scoped paging and rejects incomplete data", async () => {
  const rows = Array.from({ length: 1001 }, (_, i) => ({ id: String(i) }));
  const initial = rows.slice(0, 1000);
  const db = {
    from(name) { assert.equal(name, "invoices"); return this; },
    select() { return this; },
    eq(key, value) { assert.deepEqual([key, value], ["workspace_id", "qa"]); return this; },
    order(key) { assert.equal(key, "id"); return this; },
    range(a, b) { return { count: rows.length, data: rows.slice(a, b + 1) }; }
  };
  const run = () => completeTaxInvoices(initial, db, "qa");
  assert.deepEqual(await run(), rows);
  assert.deepEqual(await completeTaxInvoices([invoice], null, "qa"), [invoice]);
  rows[1000] = rows[0];
  await assert.rejects(run, /load all/);
  db.range = () => ({ data: [], count: 1001 });
  await assert.rejects(run, /load all/);
});
