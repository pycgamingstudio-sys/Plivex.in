import { useEffect, useRef, useState } from "react"
import { usePlanBranding } from "@/lib/PlanBrandingContext"
import { celebrate, preferences, shortcut, tierOf } from "@/lib/identity.mjs"

let cold = true
export function TierMark({ plan, children, label = false, loading = false, shine = false }) {
  const tier = tierOf(plan)
  const [first] = useState(() => loading && cold)
  useEffect(() => { if (loading) cold = false }, [loading])
  return <span className="px-tier" style={{ "--tier": tier.color }} data-tier={tier.title}>
    <span className="px-emblem" data-shine={first || shine || undefined}>
      {children}
      {tier.level > 0 && <svg aria-hidden="true" viewBox="0 0 40 40" className="pointer-events-none absolute inset-0 h-full w-full" fill="none">
        <circle cx="20" cy="20" r="19" stroke="currentColor" strokeWidth="1.5"/>
        {tier.level >= 3 && <path d={tier.level === 4 ? "M32 21L34 29 40 32 34 34 32 40 29 34 23 32 29 29Z" : "M24 30L28 25H35L39 30 32 39Z"} fill="currentColor" stroke="white"/>}
      </svg>}
    </span>
    {label && <span className="text-xs font-semibold text-foreground">{tier.title}</span>}
  </span>
}

export function MotionSettings() {
  const [prefs, set] = useState(preferences)
  return <fieldset className="my-4 rounded-2xl border p-4"><legend>Interaction</legend>
    {["motion", "vibration"].map(key => <label key={key} className="flex min-h-11 items-center justify-between capitalize">
      {key}<input type="checkbox" checked={prefs[key]} onChange={({target}) => {
        const on = target.checked
        set({...prefs, [key]: on})
        if (key === "motion") document.documentElement.dataset.motion = on ? "on" : "off"
        try { localStorage.setItem("px." + key, on ? "on" : "off") } catch { /* session only */ }
      }}/>
    </label>)}
  </fieldset>
}

export function WorkspaceFeedback({workspace, ready, onShortcut}) {
  const {plan} = usePlanBranding()
  const [notice, set] = useState("")
  const previous = useRef(null)
  useEffect(() => {
    document.documentElement.dataset.motion = preferences().motion ? "on" : "off"
    const key = e => {
      const command = shortcut(e)
      if (command && !document.querySelector('[role="dialog"],[role="alertdialog"]')) onShortcut(command)
    }
    window.addEventListener("keydown", key)
    return () => window.removeEventListener("keydown", key)
  }, [onShortcut])
  useEffect(() => {
    let timer
    const show = ({detail}) => {
      if (detail.workspace !== workspace) return
      set(detail.action)
      clearTimeout(timer)
      timer = setTimeout(() => set(""), 2200)
    }
    window.addEventListener("px:first", show)
    return () => { clearTimeout(timer); window.removeEventListener("px:first", show) }
  }, [workspace])
  useEffect(() => {
    if (!ready || !workspace) return
    const level = tierOf(plan).level
    if (previous.current?.workspace === workspace && previous.current.level < level) celebrate(workspace, "Welcome to " + tierOf(plan).title)
    previous.current = {workspace,level}
  }, [workspace, plan, ready])
  if (!notice) return null
  return <div role="status" className="fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-2xl bg-card p-4 shadow-lg">
    <TierMark plan={plan} shine><img src="/plivex-loading-logo.png" className="size-8" alt=""/></TierMark>{notice}
  </div>
}

export function ActionButton({run, children, disabled, primary = true, className = ""}) {
  const busy = useRef(false)
  const [phase, set] = useState("")
  const [error, fail] = useState("")
  const timer = useRef()
  useEffect(() => () => clearTimeout(timer.current), [])
  async function act() {
    if (busy.current) return
    busy.current = true
    set("busy")
    fail("")
    try {
      await run()
      set("ok")
      timer.current = setTimeout(() => { set(""); busy.current = false }, 600)
      if (primary && preferences().vibration) {
        try { navigator.vibrate?.(12) } catch { /* optional */ }
      }
    } catch (err) {
      fail(err?.message || "Could not finish. Try again.")
      set("")
      busy.current = false
    }
  }
  return <><button type="button" className={"relative min-h-11 rounded-xl px-4 " + className}
    onClick={act} data-feedback={error ? "error" : phase} disabled={Boolean(phase) || disabled} aria-busy={phase === "busy"}>
    <span className={phase ? "opacity-0" : ""}>{children}</span>
    {phase && <span className="absolute inset-0 grid place-items-center" role="status">
      {phase === "ok" ? "✓" : <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent"><span className="sr-only">Working</span></span>}
    </span>}
  </button>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}</>
}
