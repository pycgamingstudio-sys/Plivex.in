import { useLayoutEffect, useRef } from "react"

// A top-layer dialog also isolates a nested membership prompt from its parent.
export default function WorkspaceDialog({titleId, dismiss, children}) {
  const ref=useRef(null)
  useLayoutEffect(()=>{
    const node=ref.current
    node.showModal()
    return ()=>node.close()
  },[])
  return <dialog ref={ref} aria-labelledby={titleId}
    className="m-0 h-dvh max-h-none w-full max-w-none overflow-hidden border-0 bg-transparent p-0 backdrop:bg-transparent"
    onCancel={event=>{event.preventDefault();event.stopPropagation();dismiss()}}>
    {children}
  </dialog>
}
