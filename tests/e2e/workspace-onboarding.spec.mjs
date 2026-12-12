import { test, expect } from "@playwright/test";

const apiOrigin = "https://plivex-fixture.invalid";
const user = {
  id: "aaaaaaaa-1234-4aaa-8aaa-aaaaaaaaaaaa",
  aud: "authenticated",
  role: "authenticated",
  email: "workspace-onboarding@example.invalid",
  app_metadata: {},
  user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
};

const countries = [
  ["IN", "India", "INR", "hi-IN"],
  ["US", "United States", "USD", "es-US"],
  ["GB", "United Kingdom", "GBP", "en-GB"],
  ["AE", "United Arab Emirates", "AED", "ar-AE"],
  ["CA", "Canada", "CAD", "fr-CA"],
  ["AU", "Australia", "AUD", "en-AU"],
  ["SG", "Singapore", "SGD", "ta-SG"],
];

const templates = {
  IN: ["retail", ["expenses", "reports", "inventoryWorkspace"]],
  US: ["wholesale", ["expenses", "crm", "reports", "inventoryWorkspace"]],
  GB: ["services", ["expenses", "crm", "leads", "reports"]],
  AE: ["manufacturing", ["expenses", "reports", "inventoryWorkspace"]],
};
const restrictedRoles = ["employee", "manager", "accountant", "storekeeper"];

for (const [countryCode, countryName, currency, localeCode] of countries) {
  test(`Main Workspace onboarding submits ${countryCode} and displays ${currency}`, async ({ page }) => {
    test.setTimeout(60_000);
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    const tokenPart = data => Buffer.from(JSON.stringify(data)).toString("base64url");
    const session = {
      access_token: `${tokenPart({ alg: "HS256", typ: "JWT" })}.${tokenPart({ sub: user.id, exp: expiresAt })}.fixture`,
      refresh_token: "fixture-refresh-token",
      token_type: "bearer",
      expires_at: expiresAt,
      expires_in: 3600,
      user,
    };
    await page.addInitScript((value) => {
      localStorage.setItem("sb-plivex-fixture-auth-token", JSON.stringify(value));
    }, session);

    let submission;
    let quotation;
    let gstImport;
    let role = "admin";
    const workspaceId = `WS-${user.id.toUpperCase()}`;
    await page.route(`${apiOrigin}/**`, async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (request.method() === "OPTIONS") {
        return route.fulfill({ status: 204, headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": request.headers()["access-control-request-headers"] || "*",
          "access-control-allow-methods": "GET, POST, OPTIONS",
        }});
      }
      const respond = json => route.fulfill({ json, headers: { "access-control-allow-origin": "*" } });
      if (path === "/auth/v1/user") return respond(user);
      if (path === "/rest/v1/profiles") return respond(submission ? {
        id: user.id, role, workspace_id: workspaceId, full_name: submission.businessName,
        trial_expires_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
      } : { id: user.id, role: "admin", workspace_id: null });
      if (path === "/rest/v1/workspace_settings") return respond({
        country_code: countryCode, locale_code: localeCode, currency_code: currency, workspace_type: "business",
        optional_features: submission?.optionalFeatures || [], onboarding_version: 1, migration_status: "ready",
      });
      if (path === "/functions/v1/workspace-quotation-tax") {
        const payload = request.postDataJSON();
        const subtotal = payload.items.reduce((sum, item) => sum + item.unit_price_minor * item.quantity, 0);
        const tax = subtotal / 5;
        return respond({
          ok: true, status: "verified", subtotal_minor: subtotal, discount_minor: 0, shipping_minor: 0,
          tax_minor: tax, tax_rate_bps: 2000, total_minor: subtotal + tax,
          tax_snapshot: { countryCode, version: "fixture-1", status: "verified" },
        });
      }
      if (path === "/functions/v1/workspace-records") {
        const payload = request.postDataJSON();
        if (payload.action === "create" && payload.table === "quotations") {
          quotation = { ...payload.values, currency_code: currency, id: "bbbbbbbb-1234-4bbb-8bbb-bbbbbbbbbbbb" };
          return respond({ record: quotation });
        }
        if (payload.action === "list" && payload.table === "quotations") return respond({ records: quotation ? [quotation] : [] });
      }
      if (path === "/rest/v1/rpc/main_workspace_list_automation_lead_proposals") {
        return respond({ ok: true, proposals: [{ task_id: "fixture-approval", lead_name: "Test lead", status: "pending", requested_by: "another-user" }] });
      }
      if (path === "/rest/v1/rpc/main_workspace_list_gst_compliance") {
        return respond({ gstr1_drafts: [], gstr2b_imports: [], gstr2b_lines: [], gstr3b_worksheets: [], calendar: [] });
      }
      if (path === "/rest/v1/rpc/main_workspace_import_gstr2b") {
        gstImport = request.postDataJSON();
        return respond({ ok: true });
      }
      if (path === "/functions/v1/ensure-owner-role") {
        submission = request.postDataJSON();
        return respond({ ok: true, workspaceId, role: "admin" });
      }
      return respond([]);
    });

    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Choose your country." })).toBeVisible();
    await page.getByRole("button", { name: "Skip · Continue in English", exact: true }).click();
    await page.getByRole("button", { name: new RegExp(`^${countryName} ${currency}`) }).click();
    const next = page.getByRole("button", { name: "Continue", exact: true });
    await next.click();
    await page.getByRole("textbox", { name: /Business or professional name/ }).fill(`Fixture ${countryCode}`);
    await next.click();
    await expect(page.getByText(currency, { exact: true })).toBeVisible();
    const regionalFormat = page.getByLabel("Regional number and date format");
    if (await regionalFormat.count()) await regionalFormat.selectOption(localeCode);
    await expect(page.getByText(`Regional format: ${localeCode}`, { exact: true })).toBeVisible();
    await next.click();
    await page.getByRole("button", { name: /^Business For shops/ }).click();
    const template = templates[countryCode];
    if (template) await page.getByLabel("Industry template").selectOption(template[0]);
    await next.click();
    await expect(page.getByRole("heading", { name: "Your workspace is ready to be created." })).toBeVisible();
    const provisioned = page.waitForResponse(response => response.url().endsWith("/functions/v1/ensure-owner-role") && response.request().method() === "POST");
    const hydrated = page.waitForResponse(response => new URL(response.url()).pathname === "/rest/v1/workspace_settings");
    await page.getByRole("button", { name: "Create my workspace" }).click();
    expect((await provisioned).ok()).toBe(true);
    expect(submission).toMatchObject({
      countryCode, localeCode, businessName: `Fixture ${countryCode}`, businessType: "business", phone: null,
    });
    if (template) expect(submission.optionalFeatures).toEqual(template[1]);
    else expect(submission.optionalFeatures).toContain("inventoryWorkspace");
    expect((await hydrated).ok()).toBe(true);
    await page.goto("/settings", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();

    if (countryCode === "IN") {
      await page.goto("/platform/finance/gst-compliance");
      await page.getByLabel("Period start").fill("2026-04-01");
      await page.getByLabel("Period end").fill("2026-04-30");
      await page.getByLabel("GSTR-2B statement file").setInputFiles({
        name: "gstr2b.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({
          gstin: "09ABCDE1234F1Z5", rtnprd: "042026",
          docdata: {
            b2b: [{ ctin: "27ABCDE1234F1Z5", inv: [
              { inum: "FIXTURE-INVOICE", dt: "15-04-2026", itcavl: "Y", rev: "N", txval: "200", iamt: "36" },
            ] }],
            cdnr: [{ ctin: "27ABCDE1234F1Z5", nt: [{ ntnum: "FIXTURE-CREDIT", ntdt: "16-04-2026" }] }],
          },
        })),
      });
      await page.getByRole("button", { name: "Preview statement" }).click();
      await page.getByText("Review 1 excluded entries", { exact: true }).click();
      await expect(page.getByText(/FIXTURE-CREDIT/)).toBeVisible();
      await page.getByRole("button", { name: "Import reviewed file" }).click();
      await expect.poll(() => gstImport?.p_rows.map(row => row.invoice_number)).toEqual(["FIXTURE-INVOICE"]);
      await expect(page.getByRole("button", { name: "Download full GSTR-2B review CSV" })).toBeVisible();
      await page.goto("/platform/security");
      await page.getByRole("link", { name: /Automation approvals/ }).click();
      await page.getByRole("button", { name: "Load review queue" }).click();
      await expect(page.getByText("Test lead", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Approve qualification" })).toBeVisible();
    }

    if (countryCode === "GB") {
      await page.goto("/quotations", { waitUntil: "domcontentloaded" });
      await page.getByRole("button", { name: "New quotation", exact: true }).click();
      await page.getByRole("textbox", { name: "Client name" }).fill("Quotation Test Customer");
      await page.getByPlaceholder("Description", { exact: true }).fill("Fixture service");
      await page.getByPlaceholder("Rate", { exact: true }).fill("100");
      await page.getByLabel("Quotation tax").selectOption("published");
      const save = page.getByRole("button", { name: "Save quotation", exact: true });
      await expect(save).toBeDisabled();
      await page.getByRole("button", { name: "Calculate tax estimate" }).click();
      await expect(save).toBeEnabled();
      await page.getByPlaceholder("Rate", { exact: true }).fill("125");
      await expect(save).toBeDisabled();
      await page.getByRole("button", { name: "Calculate tax estimate" }).click();
      await expect(save).toBeEnabled();
      await save.click();
      await expect.poll(() => quotation?.tax_estimate).toMatchObject({
        rule: { countryCode: "GB", status: "verified", version: "fixture-1" },
        taxMinor: 2500, totalMinor: 15000,
      });
    }
    for (const restrictedRole of restrictedRoles) {
      role = restrictedRole;
      await page.goto("/settings", { waitUntil: "domcontentloaded" });
      await expect(page, `${countryCode} ${restrictedRole} should be redirected from Settings`).toHaveURL("/");
    }
  });
}
