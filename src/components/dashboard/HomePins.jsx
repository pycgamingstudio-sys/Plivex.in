import { toast } from "@/components/ui/use-toast"
import { ToastAction } from "@/components/ui/toast"
import { useState } from "react"
import { Link } from "react-router-dom"
import { Lock, Pin } from "lucide-react"
import { Dialog, DialogTitle, DialogContent, DialogTrigger, DialogClose } from "@/components/ui/dialog"
import { appGroups, findModules } from "@/lib/moduleRegistry"
import { pinLimit, togglePin, visiblePins } from "./homePreferences"

function storedPins(storageKey) {
  try { return JSON.parse(localStorage.getItem(storageKey)) } catch { return null }
}

export default function HomePins({ storageKey, items, openPaywall }) {
  const [saved, setSaved] = useState(() => storedPins(storageKey))
  const [temporary, setTemporary] = useState(false)
  const [query, setQuery] = useState("")
  const pinned = visiblePins(saved, items)
  const ids = pinned.map(item => item.id)
  const available = findModules(query, items.filter(item => item.enabled || item.locked))
  function toggle(id) {
    const next = togglePin(ids, id)
    setSaved(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
      setTemporary(false)
      toast({title:"Pinned apps updated",action:<ToastAction altText="Undo pinned apps change" onClick={()=>{
        try {
          if(localStorage.getItem(storageKey)!==JSON.stringify(next))return
          localStorage.setItem(storageKey,JSON.stringify(ids))
          setSaved(ids)
        } catch {setTemporary(true)}
      }}>Undo</ToastAction>})
    } catch { setTemporary(true) }
  }
  return <div>
    <div className="mb-2 flex items-center justify-between gap-2">
      <h2 className="font-heading font-bold">Pinned apps</h2>
      <Dialog onOpenChange={() => setQuery("")}>
        <DialogTrigger className="flex min-h-11 items-center gap-2 px-2 text-sm font-semibold text-primary">
          <Pin size={15} aria-hidden="true" /> Edit pins
        </DialogTrigger>
        <DialogContent className="max-h-[85dvh] w-[calc(100%-2rem)] gap-3 overflow-hidden rounded-2xl" aria-describedby={undefined}>
          <DialogTitle>Choose pinned apps</DialogTitle>
          <p role="status" className="text-sm">{ids.length} of {pinLimit} selected{temporary && " · This session only"}</p>
          <input type="search" aria-label="Find apps to pin" className="min-h-11 w-full rounded-xl border bg-card px-3 focus:ring-2" placeholder="Find an app" value={query} onChange={e => setQuery(e.target.value)} />
          <div className="max-h-[40dvh] overflow-y-auto">
            {appGroups.map(group => {
              const groupItems = available.filter(item => item.group === group.id)
              return groupItems.length > 0 && <fieldset key={group.id} className="my-3">
                <legend className="text-sm font-bold">{group.label}</legend>
                {groupItems.map(item => <label className="flex min-h-11 items-center gap-3" key={item.id}>
                  <input type="checkbox" className="h-5 w-5" checked={ids.includes(item.id)}
                    disabled={ids.length >= pinLimit && !ids.includes(item.id)} onChange={() => toggle(item.id)} />
                  {item.label}{item.locked && <Lock size={14} aria-label={item.lockLabel} />}
                </label>)}
              </fieldset>
            })}
            {!available.length && <p>No matching apps</p>}
          </div>
          <DialogClose className="min-h-11 rounded-xl bg-primary font-semibold text-primary-foreground">Done</DialogClose>
        </DialogContent>
      </Dialog>
    </div>
    <div className="grid grid-cols-3 gap-2 lg:grid-cols-6">
      {pinned.map(item => {
        const props = { "data-module-group": item.group, className: "flex min-h-20 min-w-0 flex-col items-center justify-center gap-2 rounded-xl bg-[var(--ui-tint)] p-2 text-center text-xs font-semibold text-foreground [overflow-wrap:anywhere]" }
        const content = <><item.icon aria-hidden="true" size={21} />{item.label}
          {item.locked && <span className="text-[10px]">{item.lockLabel}</span>}</>
        return item.locked || item.id === "billing" ?
          <button type="button" key={item.id} {...props} onClick={() => openPaywall()}>{content}</button> :
          <Link key={item.id} {...props} to={item.route} state={item.state}>{content}</Link>
      })}
    </div>
    {!pinned.length && <p className="text-sm">Use Edit pins to keep your favourite apps here.</p>}
  </div>
}
