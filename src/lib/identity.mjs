export const tiers = Object.freeze({
  free: { title: "Free", color: "transparent", level: 0 },
  plus: { title: "Plus", color: "#9caec4", level: 1 },
  pro: { title: "Pro", color: "#b18a40", level: 2 },
  business: { title: "Business", color: "#90173b", level: 3 },
  enterprise: { title: "Enterprise", color: "#a6b5ca", level: 4 }
})
export function tierOf(plan) {
  if (plan === "basic") return tiers.plus
  return Object.hasOwn(tiers, plan) ? tiers[plan] : tiers.free
}
export function shortcut(e) {
  if (e.defaultPrevented || e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.altKey ||
    e.target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName)) return null
  return e.key === "?" ? "help" : e.key?.toLowerCase() === "n" ? "invoice" : null
}
export function preferences() {
  try { return { motion: localStorage.getItem("px.motion") !== "off", vibration: localStorage.getItem("px.vibration") === "on" } }
  catch { return { motion: true, vibration: false } }
}
export function celebrate(workspace, action) {
  if (!workspace) return
  const key = "px.first." + workspace + "." + action
  try {
    if (localStorage.getItem(key)) return
    localStorage.setItem(key, "1")
    window.dispatchEvent(new CustomEvent("px:first", {detail: {workspace, action}}))
  } catch { /* No storage means no repeatable celebration. */ }
}
