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

async function mockWorkspace(page) {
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
    if (path === "/rest/v1/workspace_settings") return json([settings]);
    if (path === "/auth/v1/logout") return route.fulfill({ status: 204 });
    if (path === "/auth/v1/user") return json(user);
    if (path.startsWith("/functions/v1/")) return json({ ok: true, items: [], records: [], data: [] });
    return json([]);
  });
  return {
    setPlan(value, expiry = expiresAt) { plan = value; expiresAt = expiry; },
    failVerification() { verificationAvailable = false; },
  };
}

const refocus = (page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));
const shellMark = (page) => page.locator("header img[data-branding-plan]:visible").first();

test("verified workspace branding and entitlement badges follow a plan change and expiry", async ({ page }) => {
  const backend = await mockWorkspace(page);
  await page.goto("/platform/security");
  await expect(shellMark(page)).toHaveAttribute("src", /basic-transparent-192\.webp$/);
  const team = page.getByRole("link", { name: /Team management/ });
  await expect(team.locator("[data-feature-plan]")).toHaveAttribute("data-feature-plan", "pro");
  await expect(team.locator("[data-feature-plan]")).toHaveAttribute("data-feature-locked", "true");

  backend.setPlan("pro");
  await refocus(page);
  await expect(shellMark(page)).toHaveAttribute("src", /pro-transparent-192\.webp$/);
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
    await expect(loader.locator("img")).toHaveAttribute("src", /pro-transparent-192\.webp$/);
    const animation = await loader.evaluate((mark) => getComputedStyle(mark, "::after").animationName);
    expect(animation).toBe("none");
  } finally {
    releaseChunk();
  }
  await expect(page).toHaveURL(/\/team-management$/);
});
