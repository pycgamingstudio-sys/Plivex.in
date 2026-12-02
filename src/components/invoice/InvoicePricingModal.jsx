import CurrentPlanCard from "@/components/CurrentPlanCard";
import { getBillingForCountry } from "@/global/billing/pricing.js";
import { getCountryByCode } from "@/global/countries/country-registry.js";
import { Check, Info, LockKeyhole, ShieldCheck, Sparkles, X, Zap } from "lucide-react";

const PRICING_PLANS = [
  { id: "basic_monthly", name: "Basic Monthly", price: 199, period: "month", amount: 19900, badge: null, accent: false,
    included: ["Up to 50 Invoices & Quotations / month","Dynamic UPI QR Code Generation","Instant WhatsApp Sharing","Standard HD PDF Downloads","Basic Client Database","Expense Tracker","Standard Customer Support"],
    locked: ["GSTR-1 Tax Reports","Custom Business Logo","Multi-Currency Support"] },
  { id: "pro_monthly", name: "Pro Monthly", price: 249, period: "month", amount: 24900, badge: "MOST POPULAR", accent: true,
    included: ["Up to 3,000 invoices per month","Dynamic UPI QR Code & Online Payments","WhatsApp, Gmail & SMS Manual Invoice Sharing","Ultra HD PDF Downloads with Custom Logo","Full Client CRM & Lead Pipeline Management","Advanced Expense & Profit/Loss Analytics","GSTR-1 Ready Excel/CSV Exports","Multi-Currency & Tax Breakdown (CGST/SGST/IGST)","Auto Payment Reminders"],
    locked: [] },
  { id: "basic_yearly", name: "Basic Yearly", price: 999, period: "year", amount: 99900, badge: "SAVE 58%", accent: false,
    included: ["Includes ALL ₹199 Basic Plan features for 1 FULL YEAR (12 Months Access)","Up to 600 Invoices & Quotations / year","Dynamic UPI QR Codes","Instant WhatsApp Share & HD PDFs","Expense Management","Annual Savings (Cost-effective for individuals)","Standard Support"],
    locked: [] },
  { id: "enterprise_yearly", name: "Enterprise Yearly", price: 1599, period: "year", amount: 159900, badge: "BEST VALUE", accent: true,
    included: ["Pro plan features for one year","Custom Invoice Templates & Advanced Branding","Multi-User / Team Access","Cloud-synced business records","Priority WhatsApp & Call Support"],
    locked: [] },
];

export function PricingModal({ onClose, onCheckout, checkoutNotice, currentPlan, userEmail, countryCode = "", currencyCode = "", profileLoading = false }) {
  const normalizedCountryCode = String(countryCode || "").trim().toUpperCase();
  const normalizedCurrencyCode = String(currencyCode || "").trim().toUpperCase();
  const isIndiaPricing = normalizedCountryCode === "IN";
  const isGlobalPricing = Boolean(normalizedCountryCode && !isIndiaPricing);
  const isVirendraAccount = String(userEmail || "").trim().toLowerCase() === "virendra.sharma99978@gmail.com";
  const billingConfig = getBillingForCountry(normalizedCountryCode);
  const displayCurrency = billingConfig?.currency || normalizedCurrencyCode;
  const billingLocale = getCountryByCode(normalizedCountryCode)?.locales?.[0] || "en";
  // Pricing is shown only when both the canonical workspace country and its
  // exact base currency are verified. A blank currency is never treated as a match.
  // UAE invoices remain in AED, while Paddle subscription prices are charged in USD.
  const currencyMatches = isIndiaPricing
    ? normalizedCurrencyCode === "INR"
    : Boolean(billingConfig && normalizedCurrencyCode === (normalizedCountryCode === "AE" ? "AED" : billingConfig.currency));
  const pricingVerified = !profileLoading && (isIndiaPricing ? currencyMatches : Boolean(isGlobalPricing && billingConfig && currencyMatches));
  const displayPlans = isIndiaPricing && pricingVerified
    ? PRICING_PLANS.map((plan) => isVirendraAccount && plan.id === "basic_monthly" ? { ...plan, price:25, amount:2500, badge:"SPECIAL PRICE" } : plan)
    : isGlobalPricing && pricingVerified ? [
        { ...PRICING_PLANS[0], id:"basic_global", name:"Basic", price:billingConfig.monthly.basic/100, amount:billingConfig.monthly.basic, period:"month", badge:null, accent:false, included:["Workspace base currency", "Invoices and quotations", "Client and product records", "Inventory and expense tracking", "Regional number and date formats"], locked:["Additional invoice currencies", "Automated tax calculations without verified jurisdiction rules"] },
        { ...PRICING_PLANS[1], id:"pro_global", name:"Pro", price:billingConfig.monthly.pro/100, amount:billingConfig.monthly.pro, period:"month", badge:"MOST POPULAR", accent:true, included:["Everything in Basic", "Advanced CRM and business reports", "Expanded invoice and inventory limits", "Additional currencies when enabled", "Priority support"], locked:[] },
      ] : [];
  const priceLabel = (price) => {
    if (!displayCurrency) return "Price unavailable";
    return new Intl.NumberFormat(billingLocale, {
      style:"currency",
      currency:displayCurrency,
      minimumFractionDigits:displayCurrency === "INR" ? 0 : 2,
      maximumFractionDigits:displayCurrency === "INR" ? 0 : 2,
    }).format(price);
  };

  const activePlan = currentPlan?.planId ? PRICING_PLANS.find((plan) => plan.id === currentPlan.planId) : null;
  return (
    <div className="app-chrome fixed inset-0 z-50 flex items-start justify-center bg-[#1f1c35]/55 p-4 backdrop-blur-md sm:items-center">
      <div className="w-full max-w-[620px] overflow-hidden rounded-3xl border bg-card text-card-foreground shadow-[0_30px_120px_rgba(23,18,60,.4)]">
        <div className="relative overflow-hidden bg-gradient-to-br from-primary via-primary to-[#4c1d95] p-7 text-primary-foreground">
          <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
          <div className="absolute -bottom-12 -left-8 h-40 w-40 rounded-full bg-accent/30 blur-2xl" />
          <button data-testid="button-close-pricing" onClick={onClose} className="absolute right-4 top-4 rounded-lg p-2 text-primary-foreground/80 transition-colors hover:bg-white/10" aria-label="Close pricing"><X className="h-4 w-4" /></button>
          <div className="relative">
            <div className="flex items-center gap-2"><Sparkles className="h-4 w-4" /><p className="font-mono-ui text-[10px] font-medium uppercase tracking-[0.18em]">{isGlobalPricing ? "Plivex Global" : isIndiaPricing ? "Plivex Pro" : "Plivex"}</p></div>
            <h3 className="mt-2 text-[22px] font-bold leading-tight tracking-[-0.04em]">Choose your subscription</h3>
            <p className="mt-1.5 text-[12px] leading-relaxed text-primary-foreground/85">{isGlobalPricing ? "Country-based workspace plans and regional features." : isIndiaPricing ? "Unlock unlimited invoices, WhatsApp sharing &amp; premium features." : "Workspace pricing is being verified."}</p>
          </div>
        </div>
        <div className="max-h-[60vh] overflow-y-auto px-4 py-5 sm:px-6">
          {currentPlan?.active && (
            <CurrentPlanCard planName={currentPlan.planName} benefits={activePlan?.included || []} startedAt={currentPlan.startedAt} expiresAt={currentPlan.expiresAt} />
          )}
          {profileLoading && <p className="rounded-xl border border-dashed p-5 text-center text-sm text-muted-foreground">Loading your verified Workspace country and currency…</p>}
          {!profileLoading && isGlobalPricing && pricingVerified && <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-[11px] leading-relaxed text-amber-950">{normalizedCountryCode === "AE" ? "UAE subscriptions are charged in USD. Your workspace invoices and records remain in AED." : "Prices are displayed for your verified workspace country. International subscriptions are charged through Paddle."} Invoice base-currency documents remain separate from subscription currency.</p>}
          {!profileLoading && !normalizedCountryCode && <p className="rounded-xl border border-dashed p-5 text-center text-sm text-muted-foreground">Your workspace country is still being verified. Plivex will not substitute Indian pricing. Your saved invoice data remains available.</p>}
          {!profileLoading && normalizedCountryCode && !pricingVerified && <p className="rounded-xl border border-dashed p-5 text-center text-sm text-muted-foreground">Workspace country and currency do not match a verified pricing configuration. No substitute pricing is shown.</p>}
          {!profileLoading && isGlobalPricing && !pricingVerified && <p className="rounded-xl border border-dashed p-5 text-center text-sm text-muted-foreground">Subscription pricing for this workspace country is not available or could not be verified. Plivex has not substituted Indian pricing. Your workspace base-currency invoices and PDF downloads remain available.</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            {displayPlans.map((plan) => (
              <div key={plan.id} className={`relative flex flex-col rounded-2xl border p-4 ${plan.accent ? "border-primary bg-primary/[.05]" : "border-border bg-background/40"}`}>
                {plan.badge && <span className={`absolute -top-2.5 right-4 rounded-full px-2.5 py-0.5 font-mono-ui text-[9px] font-bold uppercase tracking-wider text-primary-foreground ${plan.accent ? "bg-primary" : "bg-muted-foreground"}`}>{plan.badge}</span>}
                <p className="text-[12px] font-bold uppercase tracking-wider text-muted-foreground">{plan.name}</p>
                <p className="mt-2 text-[26px] font-bold leading-none tracking-[-0.03em]">{priceLabel(plan.price)}<span className="text-[12px] font-medium text-muted-foreground">/{plan.period}</span></p>
                <div className="mt-3 space-y-1.5">
                  {plan.included.map((f) => <div key={f} className="flex items-start gap-2 text-[11px] font-medium text-foreground"><span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700"><Check className="h-2.5 w-2.5" /></span>{f}</div>)}
                  {plan.locked.map((f) => <div key={f} className="flex items-start gap-2 text-[11px] font-medium text-muted-foreground/70"><span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-600"><X className="h-2.5 w-2.5" /></span>{f} (Locked)</div>)}
                </div>
                <button data-testid={`button-checkout-${plan.id}`} onClick={() => onCheckout(plan)} disabled={isGlobalPricing && !billingConfig?.paymentEnabled} className={`mt-4 flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-[12px] font-bold transition-transform hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-60 ${plan.accent ? "bg-primary text-primary-foreground" : "border border-primary text-primary hover:bg-secondary"}`}>{plan.accent ? <Zap className="h-3.5 w-3.5" /> : <LockKeyhole className="h-3.5 w-3.5" />}{isGlobalPricing && !billingConfig?.paymentEnabled ? "International checkout not active" : `Buy ${priceLabel(plan.price)}/${plan.period}`}</button>
              </div>
            ))}
          </div>
        </div>
        {checkoutNotice && <div className="mx-6 mb-4 flex items-start gap-2 rounded-lg border border-accent/40 bg-accent/10 p-3 text-[11px] leading-relaxed text-foreground"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-foreground" /><span>{checkoutNotice}</span></div>}
        <div className="border-t px-6 py-4">
          <button data-testid="button-close-pricing-text" onClick={onClose} className="w-full text-center text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground">Close</button>
        </div>
        <div className="flex items-center justify-center gap-1 border-t px-6 py-3 text-[10px] text-muted-foreground"><ShieldCheck className="h-3.5 w-3.5" />{isGlobalPricing ? (billingConfig?.paymentEnabled ? "Secure checkout via Paddle" : "International checkout is not active yet") : "Secure checkout via Cashfree"}</div>
      </div>
    </div>
  );
}
