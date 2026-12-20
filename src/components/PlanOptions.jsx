import { useState } from "react";
import { Link } from "react-router-dom";
import { availability, limits, markets, meter, minimum, monthly, names, price, support, tiers } from "@/lib/billing/registry.mjs";
import { formatPlanPrice } from "@/global/billing/pricing.js";

const benefits = [
  ["invoices","Invoices, quotes and phone sharing"], ["reports","Sales and outstanding reports"],
  ["books","Books and banking"],["taxSummary","Tax summary"],["gstr1_export","GSTR-1 JSON export"],
  ["crm.pipelines","Multiple pipelines"],["signature","Contracts and e-signatures"],
  ["automations","Workflow automation"],["hr","Attendance and leave"],["payroll","Employee payroll"],
  ["api","API and webhooks"],["sandbox","Sandbox workspace"],
];
const count = n => n === -1 ? "Unlimited" : n == null ? "Custom" : n.toLocaleString("en");
const action = "mt-auto flex min-h-11 items-center justify-center rounded-xl bg-blue-700 px-3 text-sm font-semibold text-white disabled:bg-slate-400";

export default function PlanOptions({country, locale, checkout, busy, access, reason}) {
  const [period, setPeriod] = useState("monthly");
  const market = markets[country];
  if (!market) return <p className="p-4 text-center">Select your workspace country for local pricing.</p>;
  const required = minimum[reason];
  const annual = period === "yearly";
  const paid = access?.plan && access.plan !== "free" && !access.trialActive;
  return <section className="space-y-4 py-4 text-slate-800">
    {required > 0 && <p className="rounded-xl bg-blue-50 p-3 text-sm">
      {availability(reason,country)==="Coming soon" ? "On the roadmap" :
        (benefits.find(([key])=>key===reason)?.[1] || reason.replaceAll("."," "))+" · Available in "+names[required]}
    </p>}
    {access?.trialActive && <p className="rounded-xl bg-blue-50 p-3 text-sm">Pro trial through {new Date(access.expiresAt).toLocaleDateString(locale)} · Automatically returns to Free</p>}
    <div className="mx-auto flex w-fit gap-1 rounded-xl bg-slate-100 p-1">
      {["monthly","yearly"].map(p=><button type="button" key={p} aria-pressed={period===p}
        onClick={()=>setPeriod(p)} className={"min-h-11 rounded-lg px-4 text-sm font-semibold "+(period===p?"bg-white text-blue-800 shadow-sm":"")}>
        {p==="monthly"?"Monthly":"Yearly · Pay for 10 months"}</button>)}
    </div>
    <p className="text-center text-sm">Per workspace, excluding tax · {country==="IN"?"Cashfree":"Paddle"}{country==="AE"?" · USD subscriptions, AED invoices":""}</p>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {tiers.slice(0,4).map((tier,i)=>{
        const offer=price(country,tier,period);
        return <article key={tier} className={"flex flex-col gap-3 rounded-2xl border bg-white p-4 "+(i===2?"border-blue-600 shadow-sm":"border-slate-200")}>
          <h3 className="font-bold">{names[i]}</h3>
          <p className="text-xl font-bold">{formatPlanPrice(offer?.amountMinor ?? 0,market[0],locale)}<span className="text-xs font-normal"> / {annual?"year":"month"}</span></p>
          <ul className="space-y-2 text-sm">
            <li>{limits.team_members[i]} users · {limits.accountants[i]} accountant seats</li>
            <li>{count(limits.documents[i])} documents / month</li>
            <li>{count(limits.nova[i])} Nova messages / month</li>
            <li>{limits.ocr[i]} OCR pages / month · Beta</li>
            <li>{limits.storageGB[i]} GB storage</li>
            {benefits.filter(([k])=>i>=minimum[k] && availability(k,country)!=="Coming soon").map(([k,label])=>
              <li key={k}>{label}{availability(k,country)==="Beta"?" · Beta":""}</li>)}
            <li>{support[i]}</li>
          </ul>
          {!checkout ? <Link className={action} to={"/register?country="+country+"&plan="+(offer?.id||"free")}>Get {names[i]}</Link>
            : paid ? access.plan===tier ? <p className="mt-auto text-center font-semibold">Current plan</p> : <Link className={action} to="/contact-us">Request plan change</Link>
            : offer ? <button className={action} disabled={busy} onClick={()=>checkout(offer)}>{busy?"Opening…":"Upgrade to "+names[i]}</button>
            : <p className="mt-auto text-sm">Free after trial</p>}
        </article>;
      })}
    </div>
    <div className="rounded-2xl border p-4 text-sm"><strong>Enterprise</strong> · Annual contract from {formatPlanPrice(market[4]*100,country==="AE"?"AED":market[0],locale)} per month · Custom usage and support
      <Link className="ml-2 font-semibold text-blue-700 underline" to="/contact-us">Request a quote</Link></div>
    <p className="text-xs text-slate-600">Extra seat · {formatPlanPrice(market[5]*100,country==="AE"?"AED":market[0],locale)} per month. Accountant seats only include accounting access.</p>
    <p className="text-xs text-slate-600">New workspaces get 14 days of Pro without a card. Unlimited usage is subject to fair use. WhatsApp credits are separate.</p>
    <p className="text-xs text-slate-600">Roadmap · Bank feeds, SAML and OIDC{country==="IN"?", e-invoices and e-way bills":", return filing files"}{availability("payroll",country)==="Coming soon"?", payroll":""}</p>
    {access?.planVersion===2 && <Usage access={access}/>}
  </section>;
}

function Usage({access}) {
  return <section className="rounded-2xl border p-4 text-sm">
    <h3 className="font-semibold">Workspace usage</h3>
    {Object.entries(access.usage || {}).map(([key,used])=>{
      if (!Object.hasOwn(limits,key)) return null;
      const cap=access.limits[key];
      if (!cap || cap<0) return null;
      const {remaining,warning}=meter(cap,used,monthly.includes(key));
      return <div key={key} className="mt-3">
        <div className="flex justify-between"><span className="capitalize">{key.replaceAll("_"," ")}</span><span>{used} / {cap}</span></div>
        <progress className="w-full accent-blue-700" value={Math.min(used,cap)} max={cap}/>
        {warning && <p className="text-amber-800" role="status">{remaining ? remaining+" left including any grace." : "Creation paused. Existing records remain available."} Upgrade, request a pack{monthly.includes(key)?" or wait for reset":""}.</p>}
      </div>;
    })}
  </section>;
}
