import { useEffect, useState } from "react";
import { usePaywall } from "@/lib/paywall";
import { supabase } from "@/api/backendClient";
import { SUPPORTED_CURRENCIES } from "@/lib/currency";

export function convertPrice(value, fromRate, toRate) {
  if(value === "" || value == null) return "";
  const units = v => {
    if(!/^\d+(?:[.]\d{1,10})?$/.test(String(v))) throw new Error("Invalid amount");
    const [whole, fraction=""] = String(v).split(".");
    return BigInt(whole + fraction.padEnd(10,"0").slice(0,10));
  };
  const divisor = units(toRate)*100000000n;
  const amount = units(value)*units(fromRate);
  return Number((amount+divisor/2n)/divisor)/100;
}

export default function InvoiceCurrency({ base, invoice, setInvoice, workspaceId, className }) {
  const {plan,verified}=usePaywall();
  const [extra,setExtra]=useState(null);
  const [choice,setChoice]=useState("");
  const [rate,setRate]=useState("");
  const [error,setError]=useState("");
  const free=!["plus","basic","pro","business","enterprise"].includes(String(plan).toLowerCase());
  useEffect(()=>{
    let active=true;
    if(free&&workspaceId) supabase.rpc("invoice_currency_choice",{p_workspace_id:workspaceId}).then(({data,error})=>{
      if(active){setExtra(error?null:(data||"")); if(error)setError("Could not check your extra currency. Reload to try again.");}
    });
    return ()=>{active=false;};
  },[workspaceId,free,invoice.id]);
  const current=invoice.currency||base;
  const target=choice||current;
  const from=current===base?1:invoice.invoiceFxRate;
  const to=target===base?1:rate;
  const valid=v=>/^[0-9]{1,9}([.][0-9]{1,10})?$/.test(String(v))&&Number(v)>0;
  function apply(){
    if(!valid(to)||!valid(from))return;
    try {
      const items=invoice.items.map(i=>({...i,rate:convertPrice(i.rate,from,to)}));
      const discount=invoice.discountType==="percent"?invoice.discount:convertPrice(invoice.discount,from,to);
      if(items.some((i,n)=>!Number.isSafeInteger(Math.round(Number(i.rate)*100)) || (Number(invoice.items[n].rate)>0 && !i.rate)))throw Error();
      setInvoice(old=>({...old,items,discount,currency:target,invoiceFxBase:base,invoiceFxRate:String(to)}));
      setChoice(""); setRate(""); setError("");
    } catch {setError("Check the rate and amounts. A price would round to zero or exceed the supported range.");}
  }
  return <div className="min-w-0 space-y-2">
    <label className="block text-xs font-semibold">Invoice currency
      <select data-testid="select-currency" className={className} value={target} disabled={!verified||!base||(free&&extra===null)}
        onChange={e=>{setChoice(e.target.value);setRate("");setError("");}}>
        {SUPPORTED_CURRENCIES.filter(c=>!free||!extra||[base,current,extra].includes(c.code)).map(c=><option key={c.code} value={c.code}>{c.label}</option>)}
      </select>
    </label>
    <p data-testid="workspace-base-currency" className="text-xs text-muted-foreground">Books in {base}{free?(extra?" · Extra currency "+extra:" · First foreign issue sets your one extra currency"):""}</p>
    {current!==base&&<p className="text-xs">1 {current} = {from} {base} · Manual rate</p>}
    {target!==current&&<div className="space-y-2 rounded-xl border bg-muted/30 p-3 text-xs">
      {target!==base&&<label className="block">1 {target} equals how many {base}?
        <input data-testid="invoice-fx-rate" inputMode="decimal" className={className} value={rate} onChange={e=>setRate(e.target.value.trim())}/>
      </label>}
      <p>Convert item prices and fixed discounts to {target}. The invoice stays in {current} until you apply.</p>
      <button type="button" disabled={!valid(to)||!valid(from)} className="min-h-11 rounded-lg bg-primary px-3 text-primary-foreground disabled:opacity-50" onClick={apply}>Apply conversion</button>
      <button type="button" className="min-h-11 px-3" onClick={()=>{setChoice("");setRate("");}}>Cancel</button>
    </div>}
    {error&&<p role="alert">{error}</p>}
  </div>;
}
