import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const source = name => readFileSync(new URL(name, import.meta.url), "utf8")

test("invoice view links resolve through the existing router and access guards", () => {
  const links = source("./InvoiceNavigation.jsx")
  const app = source("../../App.jsx")
  const destinations = [...links.split("export default")[0].matchAll(/\["[^"]+", "(\/[^"]+)"\]/g)]
  assert.equal(destinations.length, 6)
  for (const [, path] of destinations) assert.ok(app.includes('path="' + path.split("?")[0] + '"'), path)
  assert.ok(links.includes("canAccessRoute(path)") && links.includes('canAccessTab("sales")'))
  assert.ok(source("../../pages/InvoiceHistory.jsx").includes('locationParams.get("view")'))
})

test("only explicit confirmation submits a reminder and Home only links to review", () => {
  const centre = source("./ReminderCentre.jsx")
  assert.match(centre, /if \(!window\.confirm\([\s\S]+?return;[\s\S]+?invoke\("confirm-payment-reminder"/)
  assert.match(centre, /if \(compact\) return[\s\S]+?to="\/workspace\/reminders"/)
  assert.ok(source("../dashboard/DashboardTab.jsx").includes("<ReminderCentre compact"))
})


test("invoice builder sidebar and editor use independent vertical scroll containers", () => {
  const home = source("../../pages/Home.jsx")
  assert.match(home, /data-testid="invoice-builder-layout"[^>]+h-\[100dvh\][^>]+overflow-hidden/)
  assert.match(home, /data-testid="invoice-builder-sidebar"[^>]+overflow-y-auto[^>]+overscroll-y-contain/)
  assert.match(home, /data-testid="invoice-builder-main"[^>]+flex-1 overflow-y-auto overscroll-y-contain/)
  assert.match(home, /flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden/)
})
