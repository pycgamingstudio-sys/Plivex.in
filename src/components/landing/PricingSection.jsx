import PlanOptions from "@/components/PlanOptions";
import EnterprisePlanOffer from "@/components/EnterprisePlanOffer";
import PlanLogo from "@/components/PlanLogo";
import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { usePaywall } from "@/lib/paywall";
import { Check, Sparkles, Crown, X } from "lucide-react";
import { GLOBAL_BILLING, formatPlanPrice, resolveWorkspaceBillingContext } from "@/global/billing/pricing.js";
import { getCountryByCode, getCountryFlag, COUNTRY_REGISTRY } from "@/global/countries/country-registry.js";
import { startCashfreeCheckout } from "@/lib/cashfree";
import { startPaddleCheckout } from "@/lib/paddle";
import { supabase } from "@/api/backendClient";

const PLANS = [
  { id: "free", name: "Free", accent: false, badge: null, tagline: "For getting started with no card needed.", included: ["30 invoices / month", "20 clients and stock items", "PDF downloads with Made with Plivex footer", "Basic invoicing and expense tracking"], locked: ["WhatsApp sharing", "Team and lead pipeline", "GSTR-1 export and custom logo"] },
  { id: "basic", name: "Basic", accent: false, badge: null, tagline: "For freelancers & small shops getting started.", included: ["GST & Non-GST invoicing", "Up to 100 invoices / month", "Dynamic UPI QR codes", "HD PDF downloads", "Basic client database", "Expense tracker", "Standard email support", "Zero watermark"], locked: ["WhatsApp one-click share", "Custom business logo", "Advanced reports"] },
  { id: "pro", name: "Pro", accent: true, badge: "MOST POPULAR", tagline: "For growing businesses that need everything.", included: ["Up to 3,000 invoices / month & quotations", "WhatsApp one-click sharing", "Custom branding & logos", "Advanced reports & GSTR-1 export", "Full client CRM & lead pipeline", "Multi-currency support", "Auto payment reminders"], locked: [] },
];

export default function PricingSection() {
  const { user, isAuthenticated } = useAuth();
  const { planName, verified, planLoading, accessStatus, refreshAccessStatus } = usePaywall();
  const [released, setReleased] = useState(null);
  const [attempt,retry]=useState(0);
  useEffect(() => {
    let active=true;
    if (!isAuthenticated) Promise.resolve(supabase.rpc("plivex_plans_v2_enabled")).then(({data})=>{
      if (active) setReleased(typeof data==="boolean"?data:"error");
    }).catch(()=>{if(active)setReleased("error")});
    return ()=>{active=false;};
  }, [isAuthenticated,attempt]);
  const v2 = isAuthenticated ? accessStatus?.planVersion===2 : released;
  const [countryCode, setCountryCode] = useState("");
  const [workspaceBilling, setWorkspaceBilling] = useState({ status: "idle", countryCode: "", currencyCode: "" });
  useEffect(() => {
    if (!isAuthenticated) {
      setWorkspaceBilling({ status: "idle", countryCode: "", currencyCode: "" });
      return undefined;
    }
    let cancelled = false;
    const loadWorkspaceBilling = async () => {
      if (!user?.workspace_id) {
        setWorkspaceBilling({ status: "unavailable", countryCode: "", currencyCode: "" });
        return;
      }
      setWorkspaceBilling({ status: "loading", countryCode: "", currencyCode: "" });
      try {
        // Match the checkout Edge Function: workspace_settings is canonical;
        // business_profile is only a legacy fallback when no settings row exists.
        const { data: settings, error: settingsError } = await supabase
          .from("workspace_settings")
          .select("country_code,currency_code")
          .eq("workspace_id", user.workspace_id)
          .maybeSingle();
        if (settingsError) throw settingsError;
        let resolved = settings;
        if (!resolved) {
          const { data: business, error: businessError } = await supabase
            .from("business_profile")
            .select("country_code")
            .eq("workspace_id", user.workspace_id)
            .maybeSingle();
          if (businessError) throw businessError;
          resolved = business;
        }
        const resolvedCountry = String(resolved?.country_code || "").trim().toUpperCase();
        const resolvedCurrency = String(settings?.currency_code || "").trim().toUpperCase();
        if (!resolvedCountry || !GLOBAL_BILLING[resolvedCountry]) {
          throw new Error("Workspace billing country is not configured.");
        }
        if (!cancelled) setWorkspaceBilling({ status: "ready", countryCode: resolvedCountry, currencyCode: resolvedCurrency });
      } catch (error) {
        console.error("[Plivex] Workspace billing context could not be loaded:", error);
        if (!cancelled) setWorkspaceBilling({ status: "unavailable", countryCode: "", currencyCode: "" });
      }
    };
    loadWorkspaceBilling();
    return () => { cancelled = true; };
  }, [isAuthenticated, user?.workspace_id]);
  const [billing, setBilling] = useState("monthly");
  const [checkoutBusy, setCheckoutBusy] = useState("");
  const [checkoutError, setCheckoutError] = useState("");
  const activeCountryCode = isAuthenticated ? workspaceBilling.countryCode : countryCode;
  const billingContext = resolveWorkspaceBillingContext(activeCountryCode, isAuthenticated ? workspaceBilling.currencyCode : "");
  const country = billingContext.ok ? billingContext.config : null;
  const countryInfo = getCountryByCode(activeCountryCode);
  const locale = countryInfo?.locales?.[0] || "en";
  const hasYearly = Boolean(country?.yearly);
  const currency = billingContext.ok ? billingContext.currencyCode : "";

  const changeCountry = (value) => {
    setCountryCode(value);
    setCheckoutError("");
    if (!GLOBAL_BILLING[value]?.yearly) setBilling("monthly");
  };

  const startPaidPlan = async (plan) => {
    const planId = v2 ? plan.id : plan.id === "basic"
      ? (billing === "yearly" ? "basic_yearly" : "basic_monthly")
      : (billing === "yearly" ? "enterprise_yearly" : "pro_monthly");
    setCheckoutBusy(planId);
    setCheckoutError("");
    try {
      if (!billingContext.ok) throw new Error("Workspace country and base currency could not be verified. Please refresh or contact support.");
      if (!GLOBAL_BILLING[activeCountryCode]?.paymentEnabled) throw new Error("Subscriptions are not enabled for this country yet.");
      if (activeCountryCode === "IN") await startCashfreeCheckout({ planId });
      else await startPaddleCheckout({ planId });
    } catch (error) {
      setCheckoutError(error?.message || "Checkout could not be started. Please retry.");
    } finally {
      setCheckoutBusy("");
    }
  };

  if(isAuthenticated ? !verified : typeof released!=="boolean") {
    const loading=isAuthenticated?planLoading:released===null;
    return <section id="pricing" className="p-6 text-center" role="status">
      {loading?"Checking pricing…":<button type="button" className="min-h-11 text-blue-700" onClick={()=>{
        if(isAuthenticated)void refreshAccessStatus();
        else {setReleased(null);retry(x=>x+1)}
      }}>Pricing unavailable · Retry</button>}
    </section>;
  }
  return (
    <section id="pricing" className="plivex-public-section fade-up">
      <div className="rounded-3xl border border-[#E8E7EF] bg-white p-4 shadow-[0_12px_40px_rgba(23,73,216,.06)] sm:p-8">
        <div className="text-center">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[#1749D8]/10 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#1749D8]"><Sparkles className="h-3 w-3" />Pricing</div>
          <h2 className="mt-3 text-balance text-[22px] font-bold tracking-[-0.035em] text-slate-900 sm:text-[27px]">Simple, honest pricing for every business.</h2>
          <p className="mx-auto mt-1.5 max-w-xl text-[12px] leading-relaxed text-slate-600">Free plan, no card needed. Choose your country to see its configured plan price and checkout currency.</p>
          {isAuthenticated && <p className="mt-2 text-[11px] font-semibold text-[#1749D8]">Current plan: {planName || "Free"} · Workspace billing currency is shown below.</p>}
        </div>

        <div className="mx-auto mt-5 flex w-full max-w-sm flex-col gap-1.5 text-left">
          <label htmlFor="pricing-country" className="text-xs font-semibold text-slate-700">{isAuthenticated ? "Workspace country and billing currency" : "Select country to see pricing"}</label>
          <select id="pricing-country" disabled={isAuthenticated} value={activeCountryCode} onChange={(event) => changeCountry(event.target.value)} className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,.025)] focus:border-[#1749D8] focus:outline-none focus:ring-2 focus:ring-[#1749D8]/10">
            <option value="">🌍 Select your country</option>{COUNTRY_REGISTRY.filter(({ code }) => GLOBAL_BILLING[code]).map((entry) => <option key={entry.code} value={entry.code}>{getCountryFlag(entry.code)}  {entry.name} · {GLOBAL_BILLING[entry.code].currency}</option>)}
          </select>
        </div>

        {v2 ? <PlanOptions refresh={refreshAccessStatus} country={activeCountryCode} locale={locale} access={accessStatus}
          checkout={isAuthenticated ? startPaidPlan : null} busy={Boolean(checkoutBusy)}/> : <>
        {country && hasYearly && <div className="mx-auto mt-4 flex w-fit items-center gap-1 rounded-xl bg-slate-100 p-1">
          <button type="button" onClick={() => setBilling("monthly")} className={`rounded-lg px-4 py-2 text-xs font-bold ${billing === "monthly" ? "bg-white text-[#1749D8] shadow-sm" : "text-slate-500"}`}>Monthly</button>
          <button type="button" onClick={() => setBilling("yearly")} className={`rounded-lg px-4 py-2 text-xs font-bold ${billing === "yearly" ? "bg-white text-[#1749D8] shadow-sm" : "text-slate-500"}`}>Yearly</button>
        </div>}

        {isAuthenticated && workspaceBilling.status === "loading" && <p role="status" className="mx-auto mt-5 max-w-xl rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-5 text-slate-600">Loading your workspace country and billing currency…</p>}
        {isAuthenticated && !billingContext.ok && workspaceBilling.status !== "loading" && <p role="alert" className="mx-auto mt-5 max-w-xl rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">Workspace country and base currency could not be verified. Plivex has not substituted Indian pricing.</p>}
        {!country ? <div className="mt-7 rounded-2xl border border-dashed border-[#C9D8FF] bg-[#F5F8FF] px-5 py-9 text-center"><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-2xl shadow-sm">🌍</div><h3 className="mt-3 text-sm font-bold text-slate-900">Your pricing, in your currency</h3><p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-slate-500">Select your business country above to view the plans and prices available in your region.</p></div> : <><div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {PLANS.map((plan) => {
            const amountMinor = plan.id === "free" ? 0 : country[billing === "yearly" ? "yearly" : "monthly"]?.[plan.id];
            const price = amountMinor === 0 ? formatPlanPrice(0, currency, locale) : Number.isSafeInteger(amountMinor) ? formatPlanPrice(amountMinor, currency, locale) : "Not available";
            const checkoutPlanId = plan.id === "basic" ? (billing === "yearly" ? "basic_yearly" : "basic_monthly") : (billing === "yearly" ? "enterprise_yearly" : "pro_monthly");
            const actionClass = "mt-5 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl py-2.5 text-[12px] font-bold transition-all hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1749D8] " + (plan.accent ? "bg-[#1749D8] text-white shadow-sm hover:bg-[#123BB0]" : "border border-[#C9D8FF] bg-white text-[#1749D8] hover:border-[#1749D8] hover:bg-[#F2F6FF]");
            return (
              <div key={plan.id} className={`plivex-hover-lift relative flex min-w-0 flex-col rounded-2xl border p-4 shadow-[0_1px_2px_rgba(24,24,40,.03)] transition-all sm:p-5 ${plan.accent ? "border-[#1749D8] bg-gradient-to-br from-[#F2F6FF] via-white to-[#EAF0FF] shadow-[0_8px_28px_rgba(23,73,216,.10)]" : "border-[#E8E7EF] bg-gradient-to-br from-white to-[#FAFAFC]"}`}>
                {plan.badge && <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 rounded-full bg-[#1749D8] px-3 py-0.5 font-mono-ui text-[9px] font-bold uppercase tracking-wider text-white">{plan.badge}</span>}
                <div className="flex items-center gap-2">
                  {plan.id === "free" ? <Sparkles className="h-4 w-4 text-slate-400" /> : <PlanLogo plan={plan.id} variant="white" alt="" className="h-10 w-10 rounded-lg" />}
                  <p className="text-[14px] font-bold text-slate-900">{plan.name} Plan</p>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">{plan.tagline}</p>
                <div className="mt-3 flex items-end gap-1">
                  <p className="break-words text-[26px] font-bold leading-none tracking-[-0.04em] text-slate-900 sm:text-[29px]">{price}</p>
                  <span className="mb-0.5 text-[12px] font-medium text-slate-400">{plan.id === "free" ? "forever" : billing === "monthly" ? "/ month" : "/ year"}</span>
                </div>
                <p className="mt-1 text-[11px] font-semibold text-emerald-600">{plan.id === "free" ? "No card required" : billing === "yearly" ? "Annual billing" : "Monthly billing"}</p>
                <div className="mt-4 space-y-1.5">
                  {plan.included.map((feature) => <div key={feature} className="flex items-start gap-2 text-[11px] font-medium text-slate-700"><span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700"><Check className="h-2.5 w-2.5" /></span>{feature}</div>)}
                  {plan.locked.map((feature) => <div key={feature} className="flex items-start gap-2 text-[11px] font-medium text-slate-400"><span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-500"><X className="h-2.5 w-2.5" /></span>{feature}</div>)}
                </div>
                {plan.id === "free" || !isAuthenticated ? (
                  <Link to={plan.id === "free" ? "/register" : `/register?plan=${encodeURIComponent(checkoutPlanId)}&country=${encodeURIComponent(activeCountryCode)}`} className={actionClass}>{plan.accent ? <Crown className="h-3.5 w-3.5" /> : <Sparkles className="h-3.5 w-3.5" />}{plan.id === "free" ? "Get Free" : "Get " + plan.name}</Link>
                ) : (
                  <button type="button" onClick={() => startPaidPlan(plan)} disabled={Boolean(checkoutBusy) || !billingContext.ok || !GLOBAL_BILLING[activeCountryCode]?.paymentEnabled} className={actionClass}>{!billingContext.ok ? "Checkout unavailable" : !GLOBAL_BILLING[activeCountryCode]?.paymentEnabled ? "Coming soon" : checkoutBusy ? "Opening secure checkout…" : "Get " + plan.name}</button>
                )}
              </div>
            );
          })}
        </div>
        <EnterprisePlanOffer countryCode={activeCountryCode} locale={locale} />
        <p className="mt-4 text-center text-[10px] text-slate-400">Prices shown in {currency}. Applicable taxes, if any, are shown before payment.</p>
        </>}
        </>}
        {checkoutError && <p role="alert" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">{checkoutError}</p>}
        <p role="status" className="mt-2 text-center text-xs text-slate-500">India checkout uses Cashfree. International checkout uses Paddle with a country-specific price; plan access is activated only after the verified payment webhook.</p>
      </div>
    </section>
  );
}
