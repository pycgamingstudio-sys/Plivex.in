import PlanLogo from "@/components/PlanLogo";
import { formatPlanPrice } from "@/global/billing/pricing.js";

export default function EnterprisePlanOffer({ countryCode, locale }) {
  const startingPrice = countryCode === "IN" ? formatPlanPrice(1_999_900, "INR", locale) : null;
  return <aside aria-label="Enterprise plan" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-violet-200 bg-violet-50 p-4">
    <div>
      <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900"><PlanLogo plan="enterprise" alt="" className="h-10 w-10"/>Enterprise</h3>
      <p className="mt-1 text-xs text-slate-700">Multi-entity reports, advanced approvals, audit exports and security setup.</p>
      <p className="mt-1 text-xs font-medium text-slate-700">
        {startingPrice ? `India contracts start at ${startingPrice} per month, plus applicable tax.` : "Request a quote for your workspace country."}
      </p>
    </div>
    <a className="inline-flex min-h-11 items-center rounded-xl border border-violet-300 bg-white px-4 text-sm font-semibold text-violet-800"
      href="mailto:support@plivex.in?subject=Plivex%20Enterprise%20enquiry">Request Enterprise quote</a>
  </aside>;
}
