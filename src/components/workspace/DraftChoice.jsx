import { useEffect, useRef } from "react"
import { getLang } from "@/lib/i18n"

export default function DraftChoice({dismiss,replace,guided=true}) {
  const ref=useRef(null)
  const hi=getLang()==="hi"
  useEffect(()=>{
    const dialog=ref.current
    dialog.showModal()
    return ()=>dialog.close()
  },[])
  return <dialog ref={ref} onCancel={dismiss} aria-labelledby="draft-choice" aria-describedby="draft-warning"
    className="m-auto w-[min(92vw,25rem)] rounded-2xl border bg-card p-5 text-card-foreground shadow-lg backdrop:bg-slate-900/25">
    <h2 id="draft-choice" className="font-heading text-lg font-bold">{hi?"नया बिल शुरू करें?":guided?"Start the guided invoice?":"Start a new invoice?"}</h2>
    <p id="draft-warning" className="my-4 text-sm">{hi?"इससे मौजूदा ड्राफ्ट बदल जाएगा। सेव किए हुए बिल सुरक्षित रहेंगे।":"This replaces your current draft. Saved invoices stay unchanged."}</p>
    <div className="flex flex-wrap justify-end gap-2">
      <button type="button" className="min-h-11 rounded-xl border px-3" onClick={dismiss}>{hi?"ड्राफ्ट रखें":"Keep draft"}</button>
      <button type="button" className="min-h-11 rounded-xl bg-primary px-3 text-primary-foreground" onClick={replace}>{hi?"ड्राफ्ट बदलें":"Replace draft"}</button>
    </div>
  </dialog>
}
