import { useRef, useState } from "react";
import { Search, X, Package, BriefcaseBusiness } from "lucide-react";

export default function CataloguePicker({ line, products, services, currency, onPick, ambiguous }) {
  const modal = useRef(null);
  const input = useRef(null);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("All");
  const [limit, setLimit] = useState(30);
  const matches = [
    ...products.map(item => ({ item, type: "stock", label: "Products" })),
    ...services.map(item => ({ item, type: "service", label: "Services" })),
  ].filter(({ item, label }) => (group === "All" || group === label) &&
    [item.name, item.sku, item.barcode].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  function manual() {
    modal.current.close();
    modal.current.parentElement.querySelector("input:not(dialog input)")?.focus();
  }
  return <>
    <button type="button" aria-haspopup="dialog" aria-label={`Choose saved product or service for line ${line}`}
      className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-2 text-sm font-semibold text-blue-800 hover:bg-blue-100"
      onClick={() => { setQuery(""); setGroup("All"); setLimit(30); modal.current.showModal(); input.current.focus(); }}>
      <Search size={16} aria-hidden="true"/> Browse stock &amp; services
    </button>
    <dialog ref={modal} aria-label="Saved products and services"
      className="fixed inset-0 m-auto w-[min(94vw,32rem)] max-h-[88dvh] rounded-2xl border bg-card p-0 text-foreground shadow-xl backdrop:bg-slate-950/35"
      onKeyDown={e=>{if(e.key==="Enter"&&e.target===input.current)e.preventDefault();}}>
      <div className="flex max-h-[86dvh] flex-col">
        <div className="space-y-3 border-b p-4">
          <div className="flex items-center justify-between gap-2"><h3 className="text-lg font-bold">Stock &amp; services</h3>
            <button type="button" aria-label="Close catalogue" className="grid size-11 place-items-center rounded-xl bg-muted" onClick={()=>modal.current.close()}><X size={18}/></button>
          </div>
          <input ref={input} type="search" aria-label="Search catalogue" placeholder="Name, SKU or barcode" value={query}
            onChange={e=>{setQuery(e.target.value);setLimit(30);}} className="min-h-11 w-full rounded-xl border bg-background px-3 text-base focus:ring-2 focus:ring-primary"/>
          <div className="flex gap-1 rounded-xl bg-muted p-1">{["All","Products","Services"].map(label=>
            <button type="button" key={label} aria-pressed={group===label} onClick={()=>{setGroup(label);setLimit(30);}}
              className={"min-h-10 flex-1 rounded-lg text-sm font-semibold "+(group===label?"bg-card text-primary shadow-sm":"text-muted-foreground")}>{label}</button>)}</div>
        </div>
        <div className="min-h-0 divide-y overflow-y-auto overscroll-contain px-3">
          {matches.slice(0,limit).map(({item,type})=>{
            const stock=type==="stock";
            const Icon=stock?Package:BriefcaseBusiness;
            return <button key={type+item.id} type="button" onClick={()=>{modal.current.close();onPick(type+":"+item.id);}}
              className="flex min-h-16 w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-blue-50 focus-visible:ring-2 focus-visible:ring-primary">
              <Icon size={18} className="shrink-0 text-primary"/>
              <span className="min-w-0 flex-1 break-words"><strong className="block text-sm">{item.name}</strong>
                <span className="text-xs text-muted-foreground">{stock?[item.sku, item.quantity+" "+(item.unit||"units")+" in stock"].filter(Boolean).join(" · "):"Service"}</span>
              </span>
              <span className="max-w-[40%] break-words text-right text-sm font-bold tabular-nums">{item.currencyCode||currency} {Number((stock?item.price:item.rate)??0).toFixed(2)}</span>
            </button>;
          })}
          {!matches.length&&<p className="p-5 text-center text-sm text-muted-foreground">No matches. You can enter an item directly on the invoice.</p>}
          {matches.length>limit&&<button type="button" className="min-h-11 w-full font-semibold text-primary" onClick={()=>setLimit(limit+30)}>Show more</button>}
          {ambiguous&&<p className="py-3 text-xs">Products sharing a name across different SKUs are hidden to prevent incorrect stock allocation.</p>}
        </div>
        <button type="button" className="min-h-12 shrink-0 border-t bg-card px-4 font-semibold text-primary" onClick={manual}>Enter item manually</button>
      </div>
    </dialog>
  </>;
}
