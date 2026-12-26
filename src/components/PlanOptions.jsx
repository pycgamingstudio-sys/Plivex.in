import {ChartNoAxesCombined, Layers, Minus, Plus, ShoppingBag, Sparkles, Users} from "lucide-react";
import UsageMeter from "./UsageMeter";
import PayrollDemo from "./workspace/payroll/PayrollDemo";
import SubscriptionChanges from "./SubscriptionChanges";
import PlanLogo from "@/components/PlanLogo";
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { audit, availability, limits, markets, minimum, monthly, names, price, support, tiers } from "@/lib/billing/registry.mjs";
import { formatPlanPrice } from "@/global/billing/pricing.js";

const benefits = [
  ["invoices","Invoices, quotes and phone sharing"], ["reports","Sales and outstanding reports"],
  ["books","Books and banking"],["taxSummary","Tax summary"],["gstr1_export","GSTR-1 JSON export"],
  ["crm.pipelines","Multiple pipelines"],["signature","Contracts and e-signatures"],
  ["automations","Workflow automation"],["einvoice","IRN preparation"],["eway","E-way bill preparation"],["hr","Attendance and leave"],
  ["api","API and webhooks"],["sandbox","Sandbox workspace"],
];
const count = n => n === -1 ? "Unlimited" : n == null ? "Custom" : n.toLocaleString("en");
const action = "mt-auto flex min-h-11 items-center justify-center rounded-xl bg-blue-700 px-3 text-sm font-semibold text-white disabled:bg-slate-400";

export default function PlanOptions({country, locale, checkout, busy, access, reason, refresh, separateViews=false}) {
  const [period, setPeriod] = useState(access?.planId?.endsWith("_yearly")?"yearly":"monthly");
  const preview=useRef(null);
  const [billing,setBilling]=useState(null);
  const [compare,setCompare]=useState(false);
  const market = markets[country];
  if (!market) return <p className="p-4 text-center">Select your workspace country for local pricing.</p>;
  const resource=reason?.startsWith("usage:")?reason.slice(6):"";
  const required = minimum[reason];
  const annual = period === "yearly";
  const paid = access?.plan && access.plan !== "free" && !access.trialActive;
  const target = price(country,tiers[required],period);
  const description = groups.flatMap(([,items])=>items).find(([key])=>key===reason)?.[1]
    || benefits.find(([key])=>key===reason)?.[1] || descriptions[reason] || String(reason || "").replaceAll("."," ");
  const changeButton=(tier,i)=>{
    if(!billing) return <span>Checking billing…</span>;
    if(billing.managed===false || billing.plan!==access.planId) return <Link className={action} to="/contact-us">Ask about {names[i]}</Link>;
    if(billing.pending) return <p>Review pending change above</p>;
    if(i>0 && billing.period!==(annual?"year":"month")) return <p>Switch back to your billing cycle to change plans.</p>;
    if(!billing.auto && i<tiers.indexOf(access.plan)) return <p>{i===0?"Free after expiry":"Available at expiry"}</p>;
    const choice=i===0?access.plan: tier;
    return <button type="button" className={action} onClick={()=>{
      setCompare(true);
      preview.current?.(choice);
    }}>{i===0?"Review cancellation":(i>tiers.indexOf(access.plan)?"Upgrade to ":"Downgrade to ")+names[i]}</button>;
  };
  const focused=required>0 && (!paid || required>tiers.indexOf(access.plan)) && !compare && !access?.features?.[reason];
  return <section className="space-y-4 text-slate-800">
    {paid && checkout && <SubscriptionChanges preview={preview} access={access} onStatus={setBilling} key={[access.workspaceId,country,access.planId,access.expiresAt].join("/")} country={country} locale={locale} refresh={refresh}/>}
    {resource && <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
      <strong>{metrics[resource]||resource.replaceAll("_"," ")} · Allowance reached</strong>
      <p>Existing records are still available. Compare plans or contact support about extra capacity.</p>
      {monthly.includes(resource) && <p>Your allowance renews next cycle.</p>}
    </div>}
    {checkout && access?.workspaceId && !access.features?.payroll && (!focused || reason==="payroll") && <PayrollDemo key={access.workspaceId} workspace={access.workspaceId}/> }
    {focused && <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-blue-100 bg-blue-50 p-4 text-sm">
      <PlanLogo plan={tiers[required]} alt="" className="h-11 w-11"/>
      <div className="flex-1"><strong>{description}</strong>
        {availability(reason,country)==="Coming soon" ? <p>Coming soon · No upgrade needed today</p> :
          <p>Available in {names[required]} · {target ? formatPlanPrice(target.amountMinor,target.currency,locale)+" / "+target.period : "Annual contract"}</p>}
      </div>
      {checkout && availability(reason,country)!=="Coming soon" && (paid || !target
        ? paid && target ? changeButton(tiers[required],required)
          : <Link className={action} to="/contact-us">Request upgrade</Link>
        : <button type="button" className={action} disabled={busy} onClick={()=>checkout(target)}>{busy?"Opening…":"Upgrade to "+names[required]}</button>)}
    </div>}
    {focused && <button type="button" className="min-h-11 w-full rounded-xl border font-semibold text-blue-800" onClick={()=>setCompare(true)}>Compare all plans</button>}
    {!focused && <>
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
        return <article key={tier} className={"flex flex-col gap-3 rounded-2xl border bg-white p-5 text-left shadow-sm "+((access?.plan===tier || (!access && i===2))?"border-blue-500 ring-2 ring-blue-100":"border-slate-200")}>
          <h3 className="flex items-center gap-3 text-lg font-bold"><PlanLogo plan={tier} alt="" className="h-12 w-12"/>{names[i]}</h3>
          <p className="text-2xl font-bold tracking-tight">{formatPlanPrice(offer?.amountMinor ?? 0,market[0],locale)}<span className="text-xs font-normal"> / {annual?"year":"month"}</span></p>
          <ul className="space-y-2 text-sm leading-5 text-slate-600">
            <li>{limits.team_members[i]} user{limits.team_members[i]===1?"":"s"} · {limits.accountants[i]} accountant seat{limits.accountants[i]===1?"":"s"}</li>
            <li>{count(limits.documents[i])} documents / month</li>
            <li>{count(limits.nova[i])} Nova messages / month</li>
            <li>{limits.ocr[i]} OCR pages / month · Beta</li>
            <li>{limits.storageGB[i]} GB storage</li>
            {benefits.filter(([k])=>i>=minimum[k] && availability(k,country)!=="Coming soon").map(([k,label])=>
              <li key={k}>{label}{availability(k,country)==="Beta"?" · Beta":""}</li>)}
            {i===3 && <li className="rounded-lg bg-blue-50 p-2 font-medium text-blue-900">Up to {limits.employees[i]} employees · {availability("payroll",country)==="Beta"?"Payroll and payslips in beta":"Payroll coming soon"}</li>}
            <li>{support[i]}</li>
          </ul>
          {!checkout ? <Link className={action} to={"/register?country="+country+"&plan="+(offer?.id||"free")}>Get {names[i]}</Link>
            : paid ? access.plan===tier ? <p className="mt-auto text-center font-semibold">Current plan</p> : changeButton(tier,i)
            : offer ? <button className={action} disabled={busy} onClick={()=>checkout(offer)}>{busy?"Opening…":"Upgrade to "+names[i]}</button>
            : <p className="mt-auto text-sm">Free after trial</p>}
        </article>;
      })}
    </div>
    <div className="rounded-2xl border p-4 text-sm"><h3 className="mb-2 flex items-center gap-3 text-lg font-bold"><PlanLogo plan="enterprise" alt="" className="h-12 w-12"/>Enterprise</h3>
      Annual contract from {formatPlanPrice(market[4]*100,country==="AE"?"AED":market[0],locale)} per month · Business features, custom employee limits, unlimited locations, sandbox and a dedicated manager
      <Link className="ml-2 font-semibold text-blue-700 underline" to="/contact-us">Request a quote</Link></div>
    <p className="text-xs text-slate-600">Extra seat · {formatPlanPrice(market[5]*100,country==="AE"?"AED":market[0],locale)} per month. Accountant seats only include accounting access.</p>
    <p className="text-xs text-slate-600">New workspaces get 14 days of Pro without a card. Unlimited usage is subject to fair use. WhatsApp credits are separate.</p>
    <p className="text-xs text-slate-600">Roadmap · Bank feeds, SAML and OIDC{country==="IN"?", live IRN and e-way submission":", return filing files"}{availability("payroll",country)==="Coming soon"?", payroll":""}</p>
    <p className="rounded-xl bg-slate-50 p-3 text-sm">Payroll and payslips · Business and Enterprise · {availability("payroll",country)==="Beta" ? "Beta in this country. Payroll rules are subject to review." : "Coming soon in this country. Payroll calculations are unavailable."}</p>
    {!separateViews && <Comparison country={country}/>}
    {!separateViews && access?.planVersion===2 && <Usage access={access}/> }
    </>}
  </section>;
}

export function Usage({access}) {
  const keys=Object.keys(metrics).filter(key=>Object.hasOwn(access.usage||{},key) &&
    (access.limits?.[key]>0 || access.limits?.[key]===-1));
  return <section className="space-y-5 text-left text-slate-900">
    <h3 className="text-lg font-bold tracking-tight">Workspace usage</h3>
    {!keys.length && <p className="text-sm text-slate-600">No usage data available yet.</p>}
    {["Monthly usage","Workspace capacity"].map((title,index)=>{
      const rows=keys.filter(key=>monthly.includes(key)===(index===0));
      return rows.length>0 && <section key={title}>
        <h4 className="border-b border-slate-200 pb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">{title}</h4>
        <div className="grid items-start gap-x-10 sm:grid-cols-2">
          {rows.map(key=><UsageMeter compact key={key} resource={key} label={metrics[key].replace(" / month","")} usage={access.usage} limits={access.limits}/>)}
        </div>
      </section>;
    })}
  </section>;
}

const groups = [
  ["Sales and customers", [
    ["invoices","Tax invoices, PDF, print, secure links and phone sharing"],["quotations","Quotes and conversion to invoices"],
    ["orders","Sales orders and delivery challans"],["notes","Credit and debit notes"],["remove_footer","Remove the Plivex PDF footer"],
    ["reminders.auto","Automatic email reminders"],["payment.links","Invoice payment links"],["portal","Customer portal"],
    ["contracts","Contracts and renewals"],["portal.support","Portal tickets and contracts"],["leads","Lead tracking"],
    ["crm.pipelines","Multiple pipelines, forecasting and lead scoring"],["tickets","Support tickets and SLA"],
    ["crm.assignment","Round-robin assignment"],["campaigns.whatsapp","WhatsApp campaigns with separate credits"]]],
  ["Purchases, accounting and tax", [
    ["expenses","Expenses and income summary"],["purchases","Supplier bills and purchases"],["purchaseOrders","Purchase orders and goods receipts"],
    ["serial","Batch and serial tracking"],["inventory.forecast","Stock forecasting"],["books","Journal, P&L, balance sheet and trial balance"],
    ["banking","CSV bank import and manual matching"],["banking.rules","Rule-based matching"],["banking.approvals","Matching approvals"],
    ["multi_currency","Multi-currency and FX"],["budgets","Budgets and profitability"],["taxSummary","Tax summary"],
    ["gstr1_export","GSTR-1 JSON export"],["gstr3b","GSTR-3B worksheet"],["gst.itc","ITC matching"],["tds","TDS"],["einvoice","IRN preparation"],["eway","E-way bill preparation"],["taxRules","Accountant verification of tax rules"]]],
  ["People, payroll and reports", [
    ["team","Standard team roles"],["roles.custom","Custom roles and branch access"],["tasks","Personal tasks"],["tasks.team","Shared tasks"],
    ["projects","Project boards"],["approvals","Simple approvals"],["enterprise.approvals","Multi-level approvals"],
    ["hr","Attendance, holidays and leave"],["payroll","Payroll and payslips"],["reports","Sales and outstanding reports"],
    ["reports.collections","Collections and expense reports"],["analytics","Scheduled reports and analytics"]]],
  ["Nova, integrations and security", [
    ["brief","Nova insights and owner brief"],["nova.queue","Nova action queue"],["nova.whatsapp","Nova on WhatsApp"],
    ["nova.agents","Specialist agents and scheduled reports"],["imports.formats","Zoho, Tally and Salesforce imports"],
    ["api","Public API, webhooks and MCP"],["shopify","Store integrations"],["two_factor","Two-factor login"],
    ["security.enforce","Mandatory team two-factor login"],["google.sso","Google SSO"],["backups","Scheduled backups"],
    ["markets","Several markets in a workspace"],["sandbox","Sandbox workspace"]]],
];
const metrics = {
  team_members:"Full users", accountants:"Accountant seats", employees:"HR and payroll employees", documents:"Documents / month",
  recurring:"Active recurring invoices", templates:"Invoice templates", clients:"Clients", stock:"Items", warehouses:"Locations", entities:"Legal entities",
  nova:"Nova messages / month", ocr:"OCR pages / month · Beta", signatures:"E-signatures / month", emails:"Campaign emails / month",
  rules:"Automation rules", runs:"Automation runs / month", storageGB:"Vault storage (GB)", views:"Saved views per list",
  reports:"Custom reports", csvRows:"CSV import rows", pins:"Pinned apps",
};
const categoryIcons=[Layers,Users,ShoppingBag,ChartNoAxesCombined,Sparkles];
export function Comparison({country}) {
  return <div className="space-y-2 text-left text-slate-900">
    <h3 className="text-lg font-bold">Compare all five plans</h3>
    <p className="text-sm text-slate-600">Every plan includes data export, two-factor login, Hindi and English, dark mode and Nova. Accountant seats are for accounting only.</p>
    <div className="divide-y divide-slate-100 border-y border-slate-200">
    {[[ "Workspace limits and support",null ], ...groups].map(([title,rows],index)=>{
      const Icon=categoryIcons[index]||Layers;
      return <details key={title} className="group min-w-0 bg-white">
        <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 py-3 text-sm font-semibold leading-5 hover:text-blue-700 group-open:text-blue-700 [&::-webkit-details-marker]:hidden">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-700"><Icon className="h-[18px] w-[18px]" aria-hidden/></span>
          {title}
          <Plus className="ml-auto h-4 w-4 shrink-0 text-slate-500 group-open:hidden" aria-hidden/>
          <Minus className="ml-auto hidden h-4 w-4 shrink-0 group-open:block" aria-hidden/>
        </summary>
        <p className="pb-2 text-xs text-slate-500 sm:hidden">Swipe across the table to see all five plans.</p>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={title}>
          <table className="w-full min-w-[660px] text-center text-sm">
            <thead className="bg-slate-50"><tr><th scope="col" className="sticky left-0 bg-slate-50 p-3 text-left">Feature</th>
              {names.map(name=><th className="p-2" key={name} scope="col">{name}</th>)}</tr></thead>
            <tbody>{(rows || [...Object.entries(metrics),["audit","Audit history"],["support","Support"]]).map(([key,label])=>{
              const status=availability(key,country);
              if(rows && status==="Coming soon") return null;
              return <tr className="border-t border-slate-100" key={key}>
                <th scope="row" className="sticky left-0 w-40 bg-white p-3 text-left font-medium">{label}{status==="Beta" && rows && <span className="ml-1 text-xs text-blue-700">Beta</span>}</th>
                {tiers.map((tier,i)=><td key={tier} className="p-2">
                  {rows ? i>=minimum[key] ? <span className="font-semibold text-blue-700">Yes</span> : <span aria-label="Unavailable">—</span>
                    : key==="support" ? support[i] : key==="audit" ? audit[i] : key==="templates" && i>=2 ? (i===2?"All":"All + custom") : count(limits[key][i])}
                </td>)}
              </tr>;
            })}</tbody>
          </table>
        </div>
      </details>;})}
    </div>
  </div>;
}

const descriptions = {
  pipelines:"Track deals across multiple sales pipelines", campaigns:"Send email campaigns to opted-in customers",
  suppliers:"Manage suppliers and bills", inventoryWorkspace:"Manage warehouse stock and transfers",
  finance:"See your cash forecast and financial health", entities:"Consolidate your legal entities",
  claims:"Review employee expense claims", gst:"Prepare GST summaries and worksheets",
  usage:"Track workspace usage and activity", signals:"Review Nova business insights",
  whatsapp:"Connect Nova to WhatsApp", email:"Set up email reminders", webhooks:"Send updates to connected apps",
  signature:"Send contracts for electronic signatures", enterprise:"Manage multiple markets in one workspace",
  policies:"Set approval policies and enterprise controls", recurring:"Schedule recurring invoices",
};
