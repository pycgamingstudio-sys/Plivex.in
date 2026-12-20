import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { build } from "esbuild"

const { outputFiles } = await build({
  entryPoints: ["src/lib/moduleRegistry.js"], bundle: true, write: false,
  format: "esm", platform: "browser", define: { "process.env.NODE_ENV": '"production"' },
})
const { modules, appGroups, findModules, homeModules, visibleModules, enabledForWorkspace, byModule } =
  await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"))

test("every module has one group, an icon and an existing page", () => {
  assert.equal(appGroups.length, 10)
  assert.equal(modules.length, 68)
  assert.equal(byModule.messages.route, "/workspace/messages")
  assert.equal(new Set(modules.map(item => item.id)).size, modules.length)
  const app = readFileSync("src/App.jsx", "utf8")
  const platform = readFileSync("src/pages/WorkspacePlatformPage.jsx", "utf8")
  for (const item of modules) {
    assert.ok(item.icon && item.label && item.permission && item.keywords, item.id)
    assert.equal(appGroups.filter(g => g.id === item.group).length, 1)
    if (item.route.startsWith("/platform/")) {
      const [, , group, tool] = item.route.split("/")
      assert.ok(platform.includes(group + ": [") && platform.includes('slug: "' + tool + '"'), item.route)
    } else assert.ok(app.includes('path="' + item.route + '"'), item.route)
  }
})

test("existing quick actions and optional cards remain distinct", () => {
  assert.deepEqual(homeModules.filter(m => !m.defaultOff).map(m => m.id).sort(),
    ["crm","expenses","inventoryWorkspace","invoices","leads","peopleWork","quotations","reports","stock","team"])
  assert.equal(homeModules.filter(m => m.defaultOff).length, 9)
  assert.equal(findModules("customer support")[0].id, "tickets")
  assert.equal(findModules("Plivex help")[0].id, "help")
  assert.equal(byModule.team.plan, "team_management")
  assert.equal(enabledForWorkspace(byModule.stock, [], "business"), true)
  assert.equal(enabledForWorkspace(byModule.stock, [], "freelancer"), false)
})

test("owner and local taxes require explicit context", () => {
  const access = { role: "admin", canAccessRoute: () => true, canAccessTab: () => true }
  const list = visibleModules({ ...access, country: "GB" })
  assert.ok(!list.includes(byModule.owner) && !list.includes(byModule.gst))
  const owner = visibleModules({ ...access, country: "IN", controlsAuthorized: true })
  assert.ok(owner.includes(byModule.owner) && owner.includes(byModule.gst))
  const limited = visibleModules({ role: "employee", canAccessRoute: () => false, canAccessTab: () => false })
  assert.equal(limited.length, 0)
})

test("shared-page links identify their own section and tab", () => {
  const sections = {
    WorkspaceSalesDocuments: ["orders", "challans", "notes"],
    WorkspaceIndiaComplianceRecords: ["einvoice", "eway", "tds"],
    WorkspaceFinancialIntelligence: ["claims"],
    WorkspaceEnterpriseControls: ["policies"],
    WorkspaceHR: ["payroll"],
  }
  for (const [name, ids] of Object.entries(sections)) {
    const source = readFileSync("src/components/workspace/" + name + ".jsx", "utf8")
    for (const id of ids) assert.ok(source.includes('id="module-' + byModule[id].state.moduleId + '"'), id)
  }
  assert.equal(byModule.purchaseOrders.state.initialSub, "purchasing")
  assert.equal(byModule.quotations.state.initialSub, "quotations")
  assert.equal(byModule.leads.state.initialSub, "leads")
})
