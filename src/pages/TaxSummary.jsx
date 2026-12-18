import { formatMoney } from "@/lib/currency";
import { useEffect, useState, useMemo } from "react";
import { Receipt, Download } from "lucide-react";
import PageShell from "@/components/PageShell";
import { backend } from "@/api/backendClient";
import { useAuth } from "@/lib/AuthContext";
import { getCountryExperience } from "@/global/countries/country-experience.js";
import { getGlobalTaxCapability } from "@/global/tax/global-tax-capabilities.js";
import { downloadGSTR1Json } from "@/lib/gstrExport";
import { inputCls } from "@/lib/ui";

const money = (v, currency = "INR", locale) => formatMoney(Number(v) || 0, currency, locale);
const PERIODS = [{ id: "month", label: "This month" }, { id: "last", label: "Last month" }, { id: "all", label: "All time" }];
function Card({ label, value, accent }) {
  return <div className={`rounded-xl border bg-card p-4 ${accent ? "border-accent/40 bg-accent/10" : ""}`}><p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p><p className="mt-1 text-[20px] font-bold">{value}</p></div>;
}
export default function TaxSummary() {
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [period, setPeriod] = useState("month");
  const [gstin, setGstin] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  useEffect(() => {
    if (user?.country_code !== "IN" || !user?.workspace_id) return;
    let active = true;
    setLoading(true); setLoadError("");
    Promise.all([
      backend.functions.invoke("listInvoices", { limit: 1000 }),
      backend.functions.invoke("workspaceRecords", { table: "business_profile", action: "get" }),
    ]).then(([invoiceResult, profileResult]) => {
      const invoices = invoiceResult?.data?.invoices;
      if (!Array.isArray(invoices)) throw new Error("Workspace invoices could not be loaded.");
      if (!active) return;
      setItems(invoices.map((invoice) => ({
        ...invoice,
        issueDate: invoice.issueDate || invoice.issue_date,
        createdDate: invoice.createdDate || invoice.created_at,
        currency: invoice.currency || user.currency_code,
      })));
      const profile = profileResult?.data?.record;
      if (profile?.gstin) setGstin(String(profile.gstin).toUpperCase());
    }).catch((error) => {
      if (active) setLoadError(error?.message || "Tax summary could not be loaded from the active Main Workspace.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [user?.workspace_id, user?.country_code, user?.currency_code]);

  const now = new Date();
  const [fp, setFp] = useState(`${String(now.getMonth() + 1).padStart(2, "0")}${now.getFullYear()}`);
  const filtered = useMemo(() => {
    const current = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    const previous = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1);
    return items.filter((it) => {
      const d = new Date(it.issueDate || it.createdDate);
      if (period === "all") return true;
      if (period === "month") return d >= current;
      if (period === "last") return d >= previous && d < current;
      return true;
    });
  }, [items, period]);
  const taxByCurrency = useMemo(() => {
    const totals = new Map();
    filtered.forEach((it) => {
      const currency = String(it.currency || user?.currency_code || "").trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(currency)) return;
      const current = totals.get(currency) || { cgst: 0, sgst: 0, igst: 0 };
      current.cgst += Number(it.cgst || 0);
      current.sgst += Number(it.sgst || 0);
      current.igst += Number(it.igst || 0);
      totals.set(currency, current);
    });
    return [...totals.entries()].sort(([a], [b]) => a === user?.currency_code ? -1 : b === user?.currency_code ? 1 : a.localeCompare(b));
  }, [filtered, user?.currency_code]);
  const formatTaxTotal = (field) => taxByCurrency
    .map(([currency, totals]) => money(totals[field], currency, user?.locale_code))
    .join(" · ") || money(0, user?.currency_code || "INR", user?.locale_code);
  const totalTaxByCurrency = taxByCurrency.map(([currency, totals]) => ({
    currency,
    amount: totals.cgst + totals.sgst + totals.igst,
  }));
  const hasForeignCurrencyInvoices = filtered.some((it) => String(it.currency || "").trim().toUpperCase() !== "INR");
  const exportReport = async () => {
    setExportError(""); setExporting(true);
    try {
      const [invoiceResult, clientResult, profileResult] = await Promise.all([
        backend.functions.invoke("listInvoices", { limit: 1000 }),
        backend.functions.invoke("workspaceRecords", { table: "clients", action: "list" }),
        backend.functions.invoke("workspaceRecords", { table: "business_profile", action: "get" }),
      ]);
      const invoices = invoiceResult?.data?.invoices;
      const clients = clientResult?.data?.records;
      const profile = profileResult?.data?.record;
      if (!Array.isArray(invoices) || !Array.isArray(clients)) throw new Error("Could not retrieve verified workspace records. Please refresh and try again.");
      const ownGstin = String(gstin || profile?.gstin || "").trim().toUpperCase();
      if (!gstin && ownGstin) setGstin(ownGstin);
      downloadGSTR1Json(ownGstin, fp, invoices, clients);
    } catch (error) {
      setExportError(error?.message || "GSTR-1 export failed. Please try again.");
    } finally { setExporting(false); }
  };

  if (user?.country_code !== "IN") {
    const experience = getCountryExperience(user?.country_code);
    const capability = getGlobalTaxCapability(user?.country_code);
    const calculationLabel = capability.calculation === "standard_rate_baseline"
      ? "Standard-rate baseline only"
      : capability.calculation === "verified_jurisdiction_rule_required"
        ? "Verified local jurisdiction rules required"
        : "Not configured";
    const issuanceLabel = capability.issuance === "disabled" || capability.issuance === "not_configured"
      ? "Disabled until country rules are verified"
      : capability.issuance === "code_ready_database_migration_pending"
        ? "Awaiting verified release readiness"
        : "Available through the existing country adapter";
    return (
      <PageShell icon={Receipt} title={experience ? `${experience.business.taxName} summary` : "Tax summary"} subtitle={experience ? `Tax capability for your ${experience.countryName} workspace.` : "Your workspace country could not be verified."}>
        <div className="rounded-xl border bg-card p-5 space-y-3">
          <div><p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Tax calculation</p><p className="mt-1 text-base font-semibold">{calculationLabel}</p></div>
          <div><p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Invoice issuance</p><p className="mt-1 text-base font-semibold">{issuanceLabel}</p></div>
          <p className="text-sm leading-6 text-muted-foreground">{capability.note}</p>
        </div>
        <p className="text-xs text-muted-foreground">Plivex does not infer tax registration or legal obligations from country selection. Country-specific reports will appear only when their calculation and reporting rules are verified.</p>
      </PageShell>
    );
  }

  return (
    <PageShell icon={Receipt} title="Tax summary" subtitle="Breakdown of CGST, SGST and IGST collected.">
      {loadError && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{loadError}</p>}
      {loading && <p className="text-xs text-muted-foreground">Loading invoices from your Main Workspace…</p>}
      <div className="flex gap-1.5 rounded-lg border bg-card p-1">
        {PERIODS.map((p) => <button key={p.id} onClick={() => setPeriod(p.id)} className={`flex-1 rounded-md py-2 text-[11px] font-bold transition-colors ${period === p.id ? "bg-secondary text-primary" : "text-muted-foreground"}`}>{p.label}</button>)}
      </div>
      <div className="grid gap-3 sm:grid-cols-3"><Card label="CGST collected" value={formatTaxTotal("cgst")} /><Card label="SGST collected" value={formatTaxTotal("sgst")} /><Card label="IGST collected" value={formatTaxTotal("igst")} accent /></div>
      <div className="rounded-xl border bg-card p-5">
        <div className="flex items-center justify-between"><p className="text-[13px] font-bold">Total tax</p><p className="text-[22px] font-bold tracking-[-0.03em] text-primary">{totalTaxByCurrency.map((entry) => money(entry.amount, entry.currency, user?.locale_code)).join(" · ") || money(0, user?.currency_code || "INR", user?.locale_code)}</p></div>
        <p className="mt-1 text-[11px] text-muted-foreground">{filtered.length} invoice(s) in this period.</p>{!loading&&filtered.length===0&&<p className="mt-3 rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">No issued invoices in this period. Issue an invoice with a verified tax breakdown to populate this summary.</p>}
        {taxByCurrency.length > 1 && <p className="mt-2 text-[11px] text-muted-foreground">Amounts are grouped by recorded invoice currency. No foreign-exchange conversion is performed.</p>}
        {hasForeignCurrencyInvoices && <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-[11px] text-amber-900">GSTR-1 export is paused for periods containing foreign-currency invoices. Verify the required INR amounts before filing; Plivex will not guess an exchange rate.</p>}
      </div>
      <div className="rounded-xl border bg-card p-5">
        <h3 className="text-[13px] font-bold">Tax rules & filing readiness</h3>
        <p className="mt-2 text-xs leading-5 text-muted-foreground">GST totals are derived from the tax values saved on issued invoices and remain grouped by their recorded currency. Before filing, verify the business GSTIN, place of supply, exemptions and each invoice's tax treatment against the applicable GST rules.</p>
        <p className="mt-2 text-xs text-muted-foreground">GSTR-1 export is a review file, not an automatic filing. Periods containing foreign-currency invoices are paused until their required INR values are verified; Plivex does not guess an exchange rate.</p>
        <p className="mt-2 text-xs font-semibold text-amber-700">Status: Review tax treatment and filing readiness before submission.</p>
      </div>
      <div className="rounded-xl border bg-card p-5">
        <div className="mb-4 flex items-center gap-2"><Download className="h-4 w-4 text-primary" /><h3 className="text-[13px] font-bold">Export GSTR-1 Return (JSON)</h3></div>
        <p className="mb-4 text-[11px] text-muted-foreground">Uses the latest invoices, customers and business GSTIN fetched from your signed-in workspace. Draft and cancelled invoices are excluded.</p>
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <label className="block text-[12px] font-semibold text-muted-foreground">Your GSTIN<input className={inputCls} value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} placeholder="07AAAAA0000A1Z5" maxLength={15} /></label>
          <label className="block text-[12px] font-semibold text-muted-foreground">Filing Period (MMYYYY)<input className={inputCls} value={fp} onChange={(e) => setFp(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))} placeholder="102026" maxLength={6} inputMode="numeric" /></label>
        </div>
        {exportError && <p role="alert" className="mb-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-[12px] text-destructive whitespace-pre-wrap">{exportError}</p>}
        <button onClick={exportReport} disabled={exporting || !gstin || fp.length !== 6} className="flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-[12px] font-bold text-primary-foreground hover:opacity-90 disabled:opacity-50">
          <Download className="h-3.5 w-3.5" />{exporting ? "Preparing report…" : "Export GSTR-1 JSON"}
        </button>
      </div>
    </PageShell>
  );
}
