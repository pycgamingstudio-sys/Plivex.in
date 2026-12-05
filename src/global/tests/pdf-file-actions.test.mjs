import test from "node:test";
import assert from "node:assert/strict";
import { canSharePdf, sharePreparedPdf } from "../../lib/pdfFileActions.js";

const pdf = {
  file: new File(["%PDF-1.7"], "Plivex_TEST.pdf", { type: "application/pdf" }),
  title: "Quotation TEST",
  text: "Document ready",
};

test("an expired PDF preparation tap waits for a new tap and shares the existing file", async () => {
  const sent = [];
  const browser = {
    userActivation: { isActive: false },
    canShare: () => true,
    share: (document) => { sent.push(document); return Promise.resolve(); },
  };
  assert.equal(await sharePreparedPdf(browser, pdf), "needs-tap");
  assert.equal(sent.length, 0);
  browser.userActivation.isActive = true;
  const handoff = sharePreparedPdf(browser, pdf, { fromClick: true });
  assert.deepEqual(sent, [{ files: [pdf.file], title: pdf.title, text: pdf.text }]);
  assert.equal(await handoff, "shared");
});

test("browsers without a user activation API use a fresh explicit click", async () => {
  let calls = 0;
  const browser = { canShare: () => true, share: () => { calls += 1; } };
  assert.equal(await sharePreparedPdf(browser, pdf), "needs-tap");
  assert.equal(calls, 0);
  assert.equal(await sharePreparedPdf(browser, pdf, { fromClick: true }), "shared");
  assert.equal(calls, 1);
});

test("native file share cancellation and permission failures have separate outcomes", async () => {
  const browser = {
    userActivation: { isActive: true },
    canShare: () => true,
    share: () => Promise.reject(new DOMException("Cancelled", "AbortError")),
  };
  assert.equal(await sharePreparedPdf(browser, pdf), "cancelled");
  browser.share = () => Promise.reject(new DOMException("Tap expired", "NotAllowedError"));
  assert.equal(await sharePreparedPdf(browser, pdf), "needs-tap");
  assert.equal(await sharePreparedPdf(browser, pdf, { fromClick: true }), "unavailable");
  browser.canShare = () => { throw new Error("Blocked"); };
  assert.equal(canSharePdf(browser, pdf.file), false);
  assert.equal(await sharePreparedPdf(browser, pdf), "unavailable");
});
