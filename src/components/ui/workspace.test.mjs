import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { build } from "esbuild"
import { fileURLToPath } from "node:url"
import { createElement as h } from "react"
import { renderToStaticMarkup } from "react-dom/server"

const src = fileURLToPath(new URL("../../", import.meta.url))
const css = readFileSync(src + "index.css", "utf8")

test("each group has a tint in both themes and uses the same selector across surfaces", () => {
  for (const id of ["sell", "customers", "stock", "money", "tax", "people", "insights", "nova", "connect", "settings"]) {
    assert.ok(css.includes('[data-module-group="' + id + '"]'))
    assert.equal(css.split("--ui-" + (id === "tax" ? "money" : id) + ":").length, 3)
  }
})

test("workspace primitives render semantic titles, locked actions, zero totals and retry states", async () => {
  const result = await build({
    entryPoints: [src + "components/ui/workspace.jsx"], alias: { "@": src },
    bundle: true, write: false, platform: "node", external: ["react", "react-dom"], mainFields: ["module", "main"], format: "cjs", jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"', "window.self": "undefined", "window.top": "undefined" },
  })
  const { createRequire } = await import("node:module")
  const target = { exports: {} }
  const { runInNewContext } = await import("node:vm")
  runInNewContext(result.outputFiles[0].text, { module: target, require: createRequire(import.meta.url), setTimeout, clearTimeout })
  const { PageShell, ModuleCard, MetricCard, ErrorState } = target.exports
  const html = renderToStaticMarkup(h(PageShell, { title: "Sales", group: "sell" },
    h(MetricCard, { label: "Due", value: 0 }),
    h(ModuleCard, { title: "Team", onUnlock() {}, group: "people" }),
    h(ErrorState, { message: "Try again", onRetry() {} })))
  for (const term of ["<h1", "Sales", ">0</dd>", "Available in Pro", 'role="alert"', ">Retry<"]) {
    assert.ok(html.includes(term), term)
  }
  assert.ok(!html.includes("href="))
  assert.match(renderToStaticMarkup(h(ErrorState, { busy: true })), /disabled=/)
})
