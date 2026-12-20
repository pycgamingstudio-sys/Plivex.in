import test from "node:test"
import assert from "node:assert/strict"
import { gzipSync } from "node:zlib"
import { readFileSync } from "node:fs"
import { shortcut, tierOf } from "../../lib/identity.mjs"
test("verified tier display, aliases and safe fallbacks", () => {
  assert.equal(tierOf("basic"),tierOf("plus"))
  assert.deepEqual(["free","plus","pro","business","enterprise"].map(x=>tierOf(x).level),[0,1,2,3,4])
  assert.equal(tierOf("constructor").level,0)
})
test("workspace hotkeys do not hijack editors or command chords",()=>{
  assert.equal(shortcut({key:"n"}),"invoice")
  for (const state of [{ctrlKey:true},{repeat:true},{target:{tagName:"SELECT"}},{target:{isContentEditable:true}}])
    assert.equal(shortcut({key:"n",...state}),null)
})
test("motion source stays below 30 KiB compressed and respects device preferences",()=>{
  const source=["../../index.css","../../lib/identity.mjs","../../components/ui/Experience.jsx"].map(p=>readFileSync(new URL(p,import.meta.url),"utf8")).join("")
  assert.match(source,/prefers-reduced-motion:reduce/)
  assert.ok(gzipSync(source).length < 30*1024)
})
