import test from "node:test"
import assert from "node:assert/strict"
import { preferenceKey, visiblePins, togglePin, defaults } from "./homePreferences.js"

test("Home scopes pins to both identities and never writes an anonymous preference", () => {
  assert.notEqual(preferenceKey("a", "b"), preferenceKey("b", "b"))
  assert.notEqual(preferenceKey("a", "b"), preferenceKey("a", "c"))
  assert.notEqual(preferenceKey("a:", "b"), preferenceKey("a", ":b"))
  assert.equal(preferenceKey(null, "b"), null)
})

test("pin limit, ordering, role changes, opt-out and plan locks", () => {
  const items = defaults.map(id => ({ id, enabled: true }))
  assert.equal(visiblePins(null, items)[0].id, "stock")
  assert.deepEqual(visiblePins([], items), [])
  assert.deepEqual(togglePin(defaults, "extra"), defaults)
  assert.equal(togglePin(defaults, "crm").length, 5)
  const locked = { id: "team", locked: true }
  assert.deepEqual(visiblePins(["invalid", "team", "team"], [locked]), [locked])
  assert.deepEqual(visiblePins(["team"], []), [])
})
