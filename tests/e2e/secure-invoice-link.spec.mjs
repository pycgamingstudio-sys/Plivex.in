import { test, expect } from "@playwright/test";

test("secure invoice link is read-only and rechecks access before PDF download", async ({ page }) => {
  const valid = "a".repeat(64);
  const expired = "b".repeat(64);
  const revoked = "c".repeat(64);
  let active = true;
  await page.route("https://plivex-fixture.invalid/**", async route => {
    const request = route.request();
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (new URL(request.url()).pathname !== "/functions/v1/invoice-share") return route.fulfill({ status: 404, headers: cors, json: {} });
    const { token, action } = request.postDataJSON() || {};
    if (token !== valid || !active) return route.fulfill({ status: 404, headers: cors, json: { error: "Link unavailable" } });
    if (action === "track") return route.fulfill({ headers: cors, json: { ok: true } });
    return route.fulfill({ headers: cors, json: { invoice: { number: "FIXTURE-1", currency: "USD", total: 65,
      subtotal: 65, invoice_snapshot: { business: { name: "Fixture seller" }, items: [{ description: "Training", quantity: 1, rate: 65 }] } } } });
  });

  await page.goto("/i/" + valid);
  await expect(page.getByText("#FIXTURE-1")).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  expect((await download).suggestedFilename()).toBe("Plivex-invoice.pdf");
  active = false;
  await page.getByRole("button", { name: "Download PDF" }).click();
  await expect(page.getByRole("alert")).toContainText("Could not download");
  for (const token of [expired, revoked, "wrong-token"]) {
    await page.goto("/i/" + token);
    await expect(page.getByRole("heading", { name: "Invoice unavailable" })).toBeVisible();
  }
});
