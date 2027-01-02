import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

const workerConfig = JSON.parse(readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8"));
const origin = new URL(process.env.VITE_SUPABASE_URL || workerConfig.vars.VITE_SUPABASE_URL).origin;
const sessionKey = `sb-${new URL(origin).hostname.split(".")[0]}-auth-token`;
const user = { id: "9ab0db80-8eb7-467a-98b1-46dca82985f3", email: "branding-test@example.test", user_metadata: {}, app_metadata: {} };
const catalog = ["free", "basic", "pro"].flatMap((plan) => [
  { plan, feature: "lead_pipeline", allowed: plan !== "free" },
  { plan, feature: "team", allowed: plan === "pro" },
  { plan, feature: "premium_designs", allowed: plan === "pro" },
  { plan, feature: "whatsapp_share", allowed: plan === "pro" },
]);
const settings = {
  country_code: "IN", currency_code: "INR", locale_code: "en-IN", workspace_type: "business",
  optional_features: ["crm", "leads", "team", "reports"], onboarding_version: 1,
};

async function mockWorkspace(page, { invoices = [], quotations = [], workspaceSettings = settings } = {}) {
  let plan = "basic";
  let verificationAvailable = true;
  let expiresAt = new Date(Date.now() + 86_400_000).toISOString();
  await page.addInitScript(({ sessionKey, user }) => {
    if (!sessionStorage.getItem("test-auth-initialized")) {
      localStorage.setItem(sessionKey, JSON.stringify({
        user, access_token: "test-access-token", refresh_token: "test-refresh-token",
        token_type: "bearer", expires_at: Math.floor(Date.now() / 1_000) + 3_600,
      }));
      sessionStorage.setItem("test-auth-initialized", "1");
    }
    localStorage.setItem("plivex:lang", "en");
    localStorage.setItem(`plivex:welcomeSeen:${user.id}`, "1");
    localStorage.setItem("plivex:plan", "pro");
  }, { sessionKey, user });

  await page.route(`${origin}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (value) => route.fulfill({ json: value });
    if (path === "/rest/v1/rpc/get_access_status") {
      if (!verificationAvailable) return route.fulfill({ status: 503, json: { message: "Unavailable" } });
      return json({
        plan, expiresAt, startedAt: "2026-01-01T00:00:00Z",
        features: Object.fromEntries(catalog.filter((row) => row.plan === plan).map((row) => [row.feature, row.allowed])),
        limits: {}, usage: {},
      });
    }
    if (path === "/rest/v1/plan_features") return json(catalog);
    if (path === "/rest/v1/profiles") return json([{ workspace_id: "branding-test-workspace", role: "admin", full_name: "Branding test" }]);
    if (path === "/rest/v1/workspace_settings") return json([workspaceSettings]);
    if (path === "/functions/v1/list-invoices") return json({ invoices });
    if (path === "/functions/v1/workspace-records" && route.request().postDataJSON()?.table === "quotations") {
      return json({ records: quotations });
    }
    if (path === "/auth/v1/logout") return route.fulfill({ status: 204 });
    if (path === "/auth/v1/user") return json(user);
    if (path.startsWith("/functions/v1/")) return json({ ok: true, items: [], records: [], data: [] });
    return json([]);
  });
  return {
    setPlan(value, expiry = expiresAt) { plan = value; expiresAt = expiry; },
    failVerification() { verificationAvailable = false; },
    restoreVerification() { verificationAvailable = true; },
  };
}

const refocus = (page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));
const shellMark = (page) => page.locator("header img[data-branding-plan]:visible, aside img[data-branding-plan]:visible").first();

test("verified workspace branding and entitlement badges follow a plan change and expiry", async ({ page }) => {
  const backend = await mockWorkspace(page);
  await page.goto("/platform/security");
  await expect(shellMark(page)).toHaveAttribute("data-branding-plan", "basic");
  const team = page.getByRole("link", { name: /Team management/ });
  await expect(team.locator("[data-feature-plan]")).toHaveAttribute("data-feature-plan", "pro");
  await expect(team.locator("[data-feature-plan]")).toHaveAttribute("data-feature-locked", "true");

  backend.setPlan("pro");
  await refocus(page);
  await expect(shellMark(page)).toHaveAttribute("data-branding-plan", "pro");
  await expect(team.locator("[data-feature-plan]")).toHaveAttribute("data-feature-locked", "false");

  const expiringAt = new Date(Date.now() + 2_000).toISOString();
  backend.setPlan("basic", expiringAt);
  await refocus(page);
  await expect(shellMark(page)).toHaveAttribute("data-branding-plan", "basic");
  backend.failVerification();
  await expect(shellMark(page)).toHaveAttribute("data-branding-plan", "free", { timeout: 7_000 });
});

test("public pricing uses plan card logos and the normal site mark during a paid session", async ({ page }) => {
  await mockWorkspace(page);
  await page.goto("/pricing");
  await expect(shellMark(page)).toHaveAttribute("data-branding-plan", "free");
  for (const plan of ["basic", "pro"]) {
    const logo = page.locator(`img[src="/plan-branding/${plan}-white-192.webp"]`);
    await expect(logo).toBeVisible();
    await expect.poll(() => logo.evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
  }
});

test("main workspace pricing renders both white-background plan marks on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockWorkspace(page);
  await page.goto("/dashboard");
  await expect(page.getByTestId("mobile-workspace-identity").getByRole("img", { name: "Plivex Basic" })).toBeVisible();
  await page.getByRole("button", { name: "Manage plan", exact: true }).first().click();
  for (const plan of ["basic", "pro"]) {
    await expect(page.locator(`img[src="/plan-branding/${plan}-white-192.webp"]`)).toBeVisible();
  }
});


test("desktop dashboard sidebar and main content scroll independently and stay viewport-anchored", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockWorkspace(page);
  await page.goto("/dashboard");
  const root = page.getByTestId("dashboard-layout");
  const sidebar = page.getByTestId("dashboard-sidebar");
  const main = page.getByTestId("dashboard-main");
  await expect(root).toBeVisible();
  await expect(sidebar).toBeVisible();
  await expect(main).toBeVisible();

  const contract = await page.evaluate(() => ({
    sidebarPosition: getComputedStyle(document.querySelector('[data-testid="dashboard-sidebar"]')).position,
    sidebarOverflow: getComputedStyle(document.querySelector('[data-testid="dashboard-sidebar"]')).overflowY,
    mainOverflow: getComputedStyle(document.querySelector('[data-testid="dashboard-main"]')).overflowY,
    shellHeight: document.querySelector('[data-testid="dashboard-layout"]').clientHeight,
    viewportHeight: window.innerHeight,
    pageScrollTop: document.scrollingElement.scrollTop,
  }));
  expect(contract.sidebarPosition).not.toBe("fixed");
  expect(["auto", "scroll"]).toContain(contract.sidebarOverflow);
  expect(["auto", "scroll"]).toContain(contract.mainOverflow);
  expect(contract.shellHeight).toBeGreaterThanOrEqual(contract.viewportHeight - 1);
  expect(contract.pageScrollTop).toBe(0);

  await page.evaluate(() => {
    const sidebarNode = document.querySelector('[data-testid="dashboard-sidebar"]');
    const mainNode = document.querySelector('[data-testid="dashboard-main"]');
    const sidebarSpacer = document.createElement("div");
    sidebarSpacer.style.height = "1200px";
    const mainSpacer = document.createElement("div");
    mainSpacer.style.height = "1600px";
    sidebarNode.append(sidebarSpacer);
    mainNode.append(mainSpacer);
    mainNode.scrollTop = 400;
  });
  const mainScroll = await main.evaluate((node) => node.scrollTop);
  expect(mainScroll).toBeGreaterThan(0);
  expect(await sidebar.evaluate((node) => node.scrollTop)).toBe(0);
  await sidebar.evaluate((node) => { node.scrollTop = 250; });
  expect(await sidebar.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  expect(await main.evaluate((node) => node.scrollTop)).toBe(mainScroll);
  expect(await page.evaluate(() => document.scrollingElement.scrollTop)).toBe(0);
});

test("workspace route loading uses verified shine and respects reduced motion", async ({ page }) => {
  const backend = await mockWorkspace(page);
  backend.setPlan("pro");
  await page.goto("/platform/security");
  await expect(shellMark(page)).toHaveAttribute("data-branding-plan", "pro");
  let releaseChunk;
  const chunkGate = new Promise((resolve) => { releaseChunk = resolve; });
  await page.route("**/assets/TeamManagement-*.js", async (route) => {
    await chunkGate;
    await route.continue();
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  try {
    await page.getByRole("link", { name: /Team management/ }).click();
    const loader = page.locator('[data-loader-plan="pro"]');
    await expect(loader).toBeVisible();
    await expect(loader.locator("img")).toHaveAttribute("src", "/plivex-loading-logo.png");
    await expect(loader.locator('[data-tier="Pro"]')).toBeVisible();
    const animation = await loader.evaluate((mark) => getComputedStyle(mark, "::after").animationName);
    expect(animation).toBe("none");
  } finally {
    releaseChunk();
  }
  await expect(page).toHaveURL(/\/team-management$/);
});

test("mobile Sales shares prepared invoice and quotation PDFs after the first tap expires", async ({ page }) => {
  test.setTimeout(120_000);
  const invoice = { id: "invoice-test", number: "INV-001", client_name: "Test client", business_name: "Test shop", currency: "GBP", total: 20, issue_date: "2026-11-20", items: [{ description: "Service", quantity: 1, rate: 20 }] };
  const quotation = { id: "quotation-test", number: "QT-001", client_name: "Test client", currency_code: "GBP", total: 20, date: "2026-11-20", items: invoice.items };
  await page.setViewportSize({ width: 390, height: 844 });
  const backend = await mockWorkspace(page, { invoices: [invoice], quotations: [quotation] });
  backend.setPlan("pro");
  await page.addInitScript(() => {
    let lastPressed;
    window.__sharedFiles = [];
    window.__pdfBusy = new Set();
    new MutationObserver(() => {
      for (const button of document.querySelectorAll('button[aria-busy="true"]')) {
        if (button.getBoundingClientRect().width > 0) window.__pdfBusy.add(button.getAttribute("aria-label"));
      }
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-busy"] });
    window.addEventListener("pointerdown", (event) => { lastPressed = event.target; }, true);
    Object.defineProperty(navigator, "userActivation", { configurable: true, value: {
      get isActive() { return Boolean(lastPressed?.closest('[role="dialog"]')); },
    } });
    Object.defineProperty(navigator, "canShare", { configurable: true, value: ({ files }) => files[0]?.type === "application/pdf" });
    Object.defineProperty(navigator, "share", { configurable: true, value: async ({ files }) => {
      if (!navigator.userActivation.isActive) throw new DOMException("Expired tap", "NotAllowedError");
      window.__sharedFiles.push({ name: files[0].name, size: files[0].size });
    } });
  });

  const requests = [];
  await page.route(origin + "/rest/v1/rpc/record_invoice_pdf_download**", route => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    requests.push(route.request().postDataJSON());
    return route.fulfill({ json: true });
  });
  await page.goto("/workspace/sales");
  for (const [kind, filename] of [["invoice", "Plivex_INV-001.pdf"], ["quotation", "Plivex_QT-001.pdf"]]) {
    if (kind === "quotation") await page.getByRole("button", { name: "Quotations", exact: true }).click();
    await page.evaluate(() => window.__pdfBusy.clear());
    const share = page.getByRole("button", { name: `Share ${kind} PDF`, exact: true });
    await expect(share).toBeVisible();
    await share.click();
    const shareDialog = page.getByRole("dialog", { name: /PDF is ready/ });
    await expect(shareDialog).toBeVisible({ timeout: 35_000 });
    expect(await page.evaluate(() => window.__pdfBusy.has("Sharing…"))).toBe(true);
    await shareDialog.getByRole("button", { name: "Share PDF", exact: true }).click();
    await expect(shareDialog).toBeHidden();
    const shared = await page.evaluate(() => window.__sharedFiles.at(-1));
    expect(shared.name).toBe(filename);
    expect(shared.size).toBeGreaterThan(0);
    expect(requests).toHaveLength(kind === "invoice" ? 0 : 1);

    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: `Download ${kind} PDF`, exact: true }).click();
    expect((await download).suggestedFilename()).toBe(filename);
    expect(requests).toEqual([{ p_invoice_id: invoice.id, p_request_id: expect.stringMatching(/^[0-9a-f-]{36}$/i) }]);
    expect(await page.evaluate(() => window.__pdfBusy.has("Downloading…"))).toBe(true);
  }
});

test("commercial invoice confirmation has a full-size checkbox and a tappable label", async ({ page }) => {
  test.skip(process.env.VITE_APP_EDITION !== "unified", "International Main Workspace requires the unified build");
  await page.setViewportSize({ width: 390, height: 844 });
  await mockWorkspace(page, { workspaceSettings: { ...settings, country_code: "GB", currency_code: "GBP", locale_code: "en-GB" } });
  await page.goto("/invoice-builder");
  await page.getByTestId("global-tax-mode").selectOption("no_tax");
  const checkbox = page.getByTestId("global-no-tax-confirm");
  const box = await checkbox.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(24);
  expect(box?.height).toBeGreaterThanOrEqual(24);
  await page.getByText("I confirm I am not required to charge tax on this sale.", { exact: true }).click();
  await expect(checkbox).toBeChecked();
  await expect(page.getByTestId("button-native-share-topbar").locator("[data-feature-plan]")).toHaveCount(0);
});

test("Sell invoice navigation separates history, reminder history, reminders and shared links", async ({ page }) => {
  await mockWorkspace(page);
  await page.goto("/workspace/sales");
  const tabs = () => page.locator('nav[aria-label="Invoice workspace tabs"]:visible').first();
  await expect(tabs()).toBeVisible();
  await tabs().getByRole("link", { name: "History" }).click();
  await expect(page).toHaveURL(/invoice-history$/);
  await expect(page.getByRole("heading", { name: "Invoice history" })).toBeVisible();
  await page.getByRole("tab", { name: /Reminder history/ }).click();
  await expect(page).toHaveURL(/invoice-history\?view=reminders/);
  await expect(page.getByRole("heading", { name: "Reminder history" })).toBeVisible();
  await expect(tabs()).toBeVisible();
  await tabs().getByRole("link", { name: "Shared links" }).click();
  await expect(page).toHaveURL(/invoice-shares/);
  await expect(tabs()).toBeVisible();
  await tabs().getByRole("link", { name: "Reminders" }).click();
  await expect(page).toHaveURL(/workspace\/reminders/);
  await expect(page.getByRole("navigation", { name: "Reminder destinations" })).toBeVisible();
  await tabs().getByRole("link", { name: "All", exact: true }).click();
  await expect(page).toHaveURL(/workspace\/sales/);
});

test("Step 6 modules fit a 360px viewport without page-level horizontal overflow", async ({ page }) => {
  await mockWorkspace(page);
  await page.setViewportSize({ width: 360, height: 800 });
  for (const route of ["/workspace/sales", "/invoice-history", "/invoice-shares", "/workspace/reminders",
    "/platform/finance/bank-accounting", "/platform/integrations/whatsapp-cloud", "/platform/security/enterprise-controls"]) {
    await page.goto(route, { waitUntil: "domcontentloaded" });
    await expect.poll(() => page.locator("body").innerText()).toContain("Plivex");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    expect(overflow, "horizontal overflow on " + route).toBe(false);
  }
});

test("all registered module destinations render at 360px without page-level horizontal overflow", async ({ page }) => {
  test.setTimeout(120_000);
  await mockWorkspace(page);
  await page.setViewportSize({ width: 360, height: 800 });
  const registry = readFileSync(new URL("../../src/lib/moduleRegistry.js", import.meta.url), "utf8");
  const routes = [...registry.matchAll(/entry\("[^"]+",\s*"[^"]+",\s*"[^"]+",\s*"([^"]+)"/g)].map(match => match[1]);
  for (const route of [...new Set(routes)]) {
    await page.goto(route, { waitUntil: "domcontentloaded" });
    await expect.poll(async () => (await page.locator("body").innerText()).trim().length).toBeGreaterThan(0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    expect(overflow, "horizontal overflow on module route " + route).toBe(false);
  }
});

test("incomplete finance responses leave the workspace usable", async ({ page }) => {
  (await mockWorkspace(page)).setPlan("pro");
  await page.setViewportSize({ width: 360, height: 800 });
  for (const [route, message] of [
    ["/platform/finance/bank-accounting", "Could not load journal entries"],
    ["/workspace/financial-intelligence", "Could not load the budget report"],
    ["/workspace/financial-intelligence/entities", "Could not load FX positions"],
    ["/platform/finance/gst-compliance", "Could not load GST records"],
  ]) {
    await page.goto(route);
    await expect(page.getByRole("alert").filter({ hasText: message })).toBeVisible();
    await expect(shellMark(page)).toBeVisible();
    await expect(page.getByText(/Plivex couldn.t load this page/)).toHaveCount(0);
  }
});

test("reviewing a reminder uses current invoice details and requires confirmation", async ({ page }) => {
  await mockWorkspace(page);
  await page.setViewportSize({ width: 360, height: 800 });
  const invoice = { number: "INV-QA", currency: "GBP", total: 50, reminder_enabled: true,
    status: "Unpaid", client_email: "current@example.test" };
  let sends = 0;
  let projection = "";
  await page.route(origin + "/rest/v1/invoice_reminder_events**", route => {
    projection = new URL(route.request().url()).searchParams.get("select");
    return route.fulfill({ json: [
      { id: "due", invoice, scheduled_for: "2026-01-01", recipient_email: "old@example.test" },
      { id: "paused", invoice: { ...invoice, number: "INV-PAUSED", reminder_hold: true } },
      { id: "invalid", invoice: { ...invoice, number: "INV-NOEMAIL", client_email: "" } },
    ] });
  });
  await page.route(origin + "/functions/v1/confirm-payment-reminder", route => {
    expect(route.request().postDataJSON()).toEqual({ eventId: "due" });
    sends++;
    return route.fulfill({ json: { emailSent: true } });
  });
  await page.goto("/workspace/reminders");
  const centre = page.getByRole("region", { name: "Payment reminder centre" });
  await expect(centre).toContainText("current@example.test");
  expect(projection).toMatch(/invoice:invoices!inner\(.*client_email.*currency/);
  await expect(centre).toContainText("£50.00");
  await expect(centre).not.toContainText("old@example.test");
  await expect(centre).not.toContainText("INV-PAUSED");
  await expect(centre.getByRole("button").last()).toBeDisabled();
  const send = centre.getByRole("button", { name: /Still unpaid/ }).first();
  await send.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("current@example.test");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  expect(sends).toBe(0);
  await send.click();
  await dialog.getByRole("button", { name: "Send reminder" }).click();
  await expect(centre).toContainText("Reminder email sent.");
  expect(sends).toBe(1);
});

test("settings theme switch exposes the active choice", async ({ page }) => {
  await mockWorkspace(page);
  await page.goto("/settings");
  const toggle = page.getByRole("switch", { name: "Dark theme" });
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await toggle.click();
  await expect(toggle).not.toBeChecked();
});

test("mobile payment logs validate amounts and support status changes and cancelled deletion", async ({ page }) => {
  await mockWorkspace(page, { workspaceSettings: { ...settings, optional_features: ["expenses"] } });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/payment-logs");
  await page.getByRole("button", { name: "Manual logs" }).click();
  await page.getByRole("button", { name: "Log payment" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Invoice no.").fill("INV-LOG-1");
  const save = dialog.getByRole("button", { name: "Save log" });
  await save.click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await dialog.getByLabel("Amount (INR)").fill("1234.50");
  await save.click();
  await expect(page.getByText("₹1,234.50", { exact: true })).toBeVisible();
  await page.getByLabel("Payment status for INV-LOG-1").selectOption("paid");
  await expect(page.getByText("₹1,234.50", { exact: true })).toHaveCount(2);
  const remove = page.getByRole("button", { name: "Delete payment log" });
  await remove.click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await remove.click();
  await dialog.getByRole("button", { name: "Delete log" }).click();
  await expect(page.getByText("No payments logged yet.")).toBeVisible();
});

test("service catalog explains invalid entries and saves a corrected service", async ({ page }) => {
  await mockWorkspace(page);
  await page.goto("/service-catalog");
  await page.locator("#catalog-services-tab").click();
  await page.getByRole("button", { name: "Add service" }).click();
  const dialog = page.getByRole("dialog");
  const save = dialog.getByRole("button", { name: "Save service" });
  await save.click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await dialog.getByLabel("Service name").fill("Sample repair");
  await dialog.getByLabel("Rate (INR)").fill("-50");
  await save.click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await dialog.getByLabel("Rate (INR)").fill("250");
  await save.click();
  await expect(page.getByText("Sample repair")).toBeVisible();
  await expect(page.getByText("₹250.00")).toBeVisible();
});

test("bank accounting loads monthly periods and confirms a full month before closing", async ({ page }) => {
  await mockWorkspace(page);
  await page.setViewportSize({ width: 360, height: 800 });
  const closes = [];
  let directReads = 0;
  await page.route(origin + "/rest/v1/workspace_accounting_periods**", route => {
    directReads++;
    return route.fulfill({ status: 400, json: { code: "42703" } });
  });
  await page.route(origin + "/rest/v1/rpc/main_workspace_list_journal_entries", route =>
    route.fulfill({ json: { entries: [] } }));
  await page.route(origin + "/rest/v1/rpc/main_workspace_list_accounting_periods", route =>
    route.fulfill({ json: { ok: true, periods: [
      { id: "prior", status: "closed", period_start: "2024-01-01", period_end: "2024-01-31" },
    ] } }));
  await page.route(origin + "/rest/v1/rpc/main_workspace_close_accounting_period", route => {
    closes.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true, status: "closed" } });
  });
  await page.goto("/platform/finance/bank-accounting");
  await expect(page.getByText(/2024-01-01 to 2024-01-31/)).toBeVisible();
  await page.getByLabel("Completed month").fill("2024-02");
  const review = page.getByRole("button", { name: "Review & close month" });
  await review.click();
  const dialog = page.getByRole("dialog", { name: "Review accounting month" });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(closes).toHaveLength(0);
  await review.click();
  await dialog.getByRole("button", { name: "Close month" }).click();
  await expect(page.getByText("Accounting month closed.")).toBeVisible();
  expect(closes).toHaveLength(1);
  expect(closes[0]).toMatchObject({
    p_workspace_id: "branding-test-workspace", p_period_start: "2024-02-01", p_period_end: "2024-02-29",
  });
  expect(directReads).toBe(0);
});

test("Sales excludes unissued drafts from balances and payment actions", async ({ page }) => {
  const base = { currency: "GBP", issue_date: "2026-12-19", status: "Pending", items: [] };
  await mockWorkspace(page, { invoices: [
    { ...base, id: "issued", number: "INV-GB-01", client_name: "Issued example", total: 5000, is_draft: false },
    { ...base, id: "draft", number: "TEST-DRAFT", client_name: "Draft example", total: 20595, is_draft: true },
  ] });
  await page.goto("/workspace/sales");
  await expect(page.locator("article").getByText("TEST-DRAFT")).toBeVisible();
  await expect(page.getByText("£25,595.00")).toHaveCount(0);
  await expect(page.getByText("1 due", { exact: true })).toBeVisible();
  const card = page.locator("article").filter({ hasText: "TEST-DRAFT" });
  await expect(card.getByText("Draft", { exact: true })).toBeVisible();
  await expect(card.getByRole("button", { name: /Reminder|Record payment|Cancel invoice|Send for signature/i })).toHaveCount(0);
});

test("Mobile plan tabs keep usage and comparison readable without native progress bars", async ({page})=>{
  await page.setViewportSize({width:360,height:780});
  await mockWorkspace(page);
  await page.route(origin+"/rest/v1/rpc/get_access_status**",route=>route.fulfill({json:{
    plan:"pro",planName:"Pro",planVersion:2,countryCode:"IN",expiresAt:new Date(Date.now()+86400000).toISOString(),
    features:{payroll:true},limits:{documents:1500,stock:-1,clients:-1,nova:1500,ocr:200,warehouses:3,storageGB:25},
    usage:{documents:5,stock:37,clients:19,nova:1300,ocr:0,warehouses:1,storageGB:4},
  }}));
  await page.goto("/dashboard");
  const dashboard=page.getByRole("region",{name:"Plan usage"});
  await expect(dashboard.getByRole("progressbar",{name:"Documents this month"})).toHaveAttribute("aria-valuenow","5");
  await expect(dashboard.getByText("Unlimited",{exact:true})).toHaveCount(2);
  await page.getByRole("button",{name:"Manage plan",exact:true}).first().click();
  const dialog=page.getByRole("dialog",{name:"Plan and billing"});
  const section=name=>dialog.getByRole("button",{name,exact:true});
  await section("Usage").click();
  await expect(dialog.getByRole("progressbar",{name:"OCR pages · Beta"})).toHaveAttribute("aria-valuenow","0");
  await expect(dialog.getByText("Vault storage (GB)")).toBeVisible();
  await expect(dialog.getByText(/wait for reset/)).toBeVisible();
  await expect(dialog.locator("progress")).toHaveCount(0);
  await section("Compare").click();
  const summary=dialog.locator("summary").filter({hasText:"Workspace limits and support"});
  await summary.press("Enter");
  await expect(dialog.getByRole("columnheader",{name:"Enterprise"})).toBeVisible();
  expect(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBeTruthy();
  await section("Plans").click();
  await expect(section("Monthly")).toBeVisible();
  await section("Close pricing").click();
  await expect(dialog).toBeHidden();
});

test("Apps offers a retry instead of showing Free on failed plan verification", async ({ page }) => {
  const backend = await mockWorkspace(page);
  backend.setPlan("pro");
  backend.failVerification();
  await page.goto("/workspace/apps");
  const main = page.getByRole("main");
  await expect(main.getByText(/verify your workspace plan/i)).toBeVisible({ timeout: 20000 });
  await expect(main.getByText("Free", { exact: true })).toHaveCount(0);
  backend.restoreVerification();
  await main.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(main.getByRole("heading", { name: "All Apps" })).toBeVisible();
  await expect(main.getByText("Pro", { exact: true })).toBeVisible();
});
