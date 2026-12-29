import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

const publicRoutes = [
  "/",
  "/login",
  "/register",
  "/forgot-password",
  "/privacy-policy",
  "/terms-of-service",
  "/cancellation-and-refund",
  "/contact-us",
  "/about",
  "/features",
  "/pricing",
  "/help-center",
  "/i/qa-smoke-token",
  "/sign/qa-smoke-token",
  "/supplier-onboarding/qa-smoke-token",
];

const moduleRegistrySource = readFileSync(new URL("../../src/lib/moduleRegistry.js", import.meta.url), "utf8");
const registeredModuleRoutes = [...moduleRegistrySource.matchAll(/entry\("[^"]+",\s*"[^"]+",\s*"[^"]+",\s*"([^"]+)"/g)].map(match => match[1]);

const authenticatedRoutes = [
  "/dashboard",
  "/workspace/sales",
  "/workspace/purchase",
  "/workspace/reports",
  "/workspace/crm",
  "/workspace/stock",
  "/workspace/warehouses",
  "/workspace/reconciliation",
  "/workspace/apps", "/workspace/reminders", "/workspace/tasks", "/workspace/hr",
  "/workspace/campaigns", "/workspace/pipelines", "/workspace/contracts", "/workspace/support",
  "/workspace/financial-intelligence", "/workspace/financial-intelligence/entities", "/workspace/import",
  "/platform/finance/bank-accounting", "/platform/integrations/whatsapp-cloud",
  "/platform/security/enterprise-controls", "/platform/security/automation-approvals",
  "/platform/operations/sales-documents", "/platform/operations/supplier-portal",
  "/invoice-history",
  "/invoice-shares",
  "/business-profile",
  "/client-database",
  "/crm",
  "/inventory-procurement",
  "/team-management",
  "/platform",
  "/settings",
];

for (const route of publicRoutes) {
  test(`public route ${route} renders without an unhandled browser exception`, async ({ page }) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const response = await page.goto(route, { waitUntil: "domcontentloaded" });
    expect(response?.status() ?? 0).toBeLessThan(500);
    await expect.poll(async () => (await page.locator("body").innerText()).trim().length).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });
}

for (const route of [...new Set([...authenticatedRoutes, ...registeredModuleRoutes])]) {
  test(`workspace route ${route} resolves safely for an unauthenticated visitor`, async ({ page }) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const response = await page.goto(route, { waitUntil: "domcontentloaded" });
    expect(response?.status() ?? 0).toBeLessThan(500);
    await expect.poll(async () => (await page.locator("body").innerText()).trim().length).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });
}

for (const route of ["/", "/login", "/register", "/pricing", "/features"]) {
  test(`mobile viewport has no page-level horizontal overflow on ${route}`, async ({ browser }) => {
    const page = await browser.newPage({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
    await page.goto(route, { waitUntil: "domcontentloaded" });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    expect(overflow).toBe(false);
    await page.close();
  });
}


for (const route of ["/", "/login", "/register", "/pricing", "/features"]) {
  test(`accessibility smoke checks named controls and image alternatives on ${route}`, async ({ page }) => {
    await page.goto(route, { waitUntil: "domcontentloaded" });
    const issues = await page.evaluate(() => {
      const visible = (element) => {
        const style = getComputedStyle(element);
        return style.display !== "none" && style.visibility !== "hidden"
          && element.getClientRects().length > 0;
      };
      const unnamedButtons = [...document.querySelectorAll("button,[role='button']")]
        .filter(visible)
        .filter((element) => !(
          element.getAttribute("aria-label")?.trim()
          || element.getAttribute("aria-labelledby")
          || element.getAttribute("title")?.trim()
          || element.innerText?.trim()
          || element.querySelector("img[alt]:not([alt='']),svg[aria-label]")
        ))
        .map((element) => element.outerHTML.slice(0, 180));
      const imagesWithoutAlt = [...document.querySelectorAll("img:not([alt])")]
        .filter(visible)
        .map((element) => element.outerHTML.slice(0, 180));
      return { unnamedButtons, imagesWithoutAlt };
    });
    expect(issues.unnamedButtons, "Visible buttons must have accessible names").toEqual([]);
    expect(issues.imagesWithoutAlt, "Images must expose alt text or an explicit empty alt").toEqual([]);
  });
}

test("Enterprise pricing offers local quotes and preserves Pro checkout", async ({ page }) => {
  await page.route("**/rest/v1/rpc/plivex_plans_v2_enabled**", route => route.fulfill({json:false}));
  await page.goto("/pricing");
  const country = page.getByLabel("Select country to see pricing");
  await country.selectOption("IN");
  const offer = page.getByRole("complementary", { name: "Enterprise plan" });
  await expect(offer.getByText(/19,999.*per month/)).toBeVisible();
  await expect(offer.getByRole("link", { name: "Request Enterprise quote" })).toHaveAttribute("href", /^mailto:support@plivex\.in\?/);
  await page.getByRole("button", { name: "Yearly", exact: true }).click();
  await expect(page.getByRole("link", { name: "Get Pro", exact: true })).toHaveAttribute("href", /plan=enterprise_yearly/);
  await country.selectOption("US");
  await expect(offer.getByText("Request a quote for your workspace country.")).toBeVisible();
  await expect(offer.getByText(/19,999/)).toHaveCount(0);
});

test("mobile landing sign-in clears dismissed credentials and links to password reset", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  const signIn = page.getByRole("button", { name: "Sign in", exact: true });
  await signIn.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Password", { exact: true }).fill("fixture-only");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await signIn.click();
  await expect(dialog.getByLabel("Password", { exact: true })).toHaveValue("");
  await dialog.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page).toHaveURL(/\/forgot-password$/);
  await page.getByRole("link", { name: "Back to log in" }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test("Released pricing uses the shared country and plan registry", async ({ page }) => {
  await page.route("**/rest/v1/rpc/plivex_plans_v2_enabled**", route => route.fulfill({json:true}));
  await page.goto("/pricing");
  const country = page.getByLabel("Select country to see pricing");
  await country.selectOption("IN");
  await expect(page.getByText(/Annual contract from.*7,999/)).toBeVisible();
  await page.getByRole("button", {name:/Yearly · Pay for 10 months/}).click();
  await expect(page.getByRole("link", {name:"Get Pro",exact:true})).toHaveAttribute("href", /plan=v2_pro_yearly/);
  await country.selectOption("US");
  await expect(page.getByText(/Annual contract from.*249/)).toBeVisible();
});

test("mobile storefront connects the order demo, catalogue and regional guide", async ({page}) => {
  await page.setViewportSize({width:360,height:800});
  await page.goto("/");
  await page.getByRole("link",{name:"Take the tour"}).click();
  const tour = page.locator("#tour");
  await tour.getByRole("button",{name:"Payment",exact:true}).first().click();
  await expect(tour).toContainText("A partial payment arrives");
  await page.getByLabel("Find a feature").fill("GST");
  await expect(page.locator("#catalogue a")).toHaveCount(1);
  await page.getByRole("link",{name:"India INR"}).click();
  await expect(page.getByRole("heading",{level:1})).toContainText("India");
  await expect(page.locator("body")).toContainText("Pune furniture order");
});

test("free business tool calculates a sample margin in the browser", async ({page}) => {
  await page.goto("/tools/");
  await page.locator("#calculator select").selectOption({label:"Gross margin"});
  await page.getByLabel("Revenue").fill("100");
  await page.getByLabel("Cost of sales").fill("60");
  await page.getByRole("button",{name:"Calculate"}).click();
  await expect(page.locator("output")).toContainText("40%");
});
