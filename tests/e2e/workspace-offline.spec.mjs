import { test, expect } from "@playwright/test";

test("installed worker shows the offline notice and returns to the workspace after reconnecting", async ({ page, context }) => {
  await page.goto("/");
  const manifest = await page.request.get("/site.webmanifest");
  expect(await manifest.json()).toMatchObject({
    start_url: "/workspace/dashboard",
    display: "standalone",
    theme_color: "#123BB0",
  });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await context.setOffline(true);
  await page.goto("/workspace/dashboard");
  await expect(page.getByRole("heading", { name: "Plivex is offline" })).toBeVisible();
  await context.setOffline(false);
  await page.getByRole("link", { name: "Open workspace" }).click();
  await expect(page.getByRole("heading", { name: "Plivex is offline" })).toHaveCount(0);
});
