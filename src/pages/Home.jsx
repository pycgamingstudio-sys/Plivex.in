import PdfActionButton from "@/components/PdfActionButton";
import PdfShareDialog from "@/components/PdfShareDialog";
import usePdfShare from "@/lib/usePdfShare";
import { downloadPdfFile, sharePreparedPdf } from "@/lib/pdfFileActions";
import PlanFeatureIcon from "@/components/PlanFeatureIcon";
import { useEffect, useMemo, useRef, useState } from "react";
import { money, dateLabel, computeTotal, normalizePhone } from "@/lib/invoice-document-utils.js";
import { INVOICE_WIDTH, InvoicePreview } from "@/components/invoice/InvoicePreview.jsx";
export { InvoicePreview } from "@/components/invoice/InvoicePreview.jsx";
import { SignatureModal, Toast, WhatsAppNumberModal } from "@/components/invoice/InvoiceDialogs.jsx";
import { InvoiceEditor } from "@/components/invoice/InvoiceEditor.jsx";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { KEYS, pushItem, genId, deductStockForInvoice, loadState, removeState, tenantKey, saveInvoiceToServer } from "@/lib/stores";
import { useAuth } from "@/lib/AuthContext";
import { usePaywall } from "@/lib/paywall";
import { createInvoiceShareLink } from "@/lib/invoiceShare";
import { trackStaffAction } from "@/lib/staffTracking";
import PresenceBeacon from "@/components/PresenceBeacon";
import Logo from "@/components/Logo";
import { DEFAULT_DESIGN_ID, isPremiumDesign } from "@/components/invoice/designs";
import { SUPPORTED_CURRENCIES } from "@/lib/currency";
import { backend } from "@/api/backendClient";
import { calculateInvoiceGlobalTax, resolveInvoiceCurrencyForWorkspace } from "@/global/tax/invoice-tax-integration.js";
import { invoiceSaveSignature } from "@/global/tax/invoice-save-signature.js";
import { getCountryByCode } from "@/global/countries/country-registry.js";
import { getBillingForCountry, formatPlanPrice } from "@/global/billing/pricing.js";
import { getCountryExperience } from "@/global/countries/country-experience.js";
import { getGlobalInvoiceTaxValidationError } from "@/global/tax/invoice-export-policy.js";
import {
  FilePenLine,
  FilePlus2,
  FileText,
  History,
  Layers3,
  LayoutDashboard,
  LockKeyhole,
  Mail,
  Menu,
  MessageCircle,
  MessageSquareText,
  Moon,
  MoreHorizontal,
  Settings2,
  Sparkles,
  Sun,
  X,
  Zap,
} from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

const initialInvoice = {
  business: { name: "", email: "", phone: "", gstin: "", address: "" },
  client: { name: "", company: "", email: "", phone: "", gstin: "", address: "" },
  number: "", issueDate: "", dueDate: "", currency: "", globalDraftRequestId: crypto.randomUUID(),
  items: [
    { id: "item-1", description: "", quantity: "", rate: "", gstRate: 18, unitCode: "OTH" },
  ],
  taxRate: 18, taxMode: "split", discountType: "percent", discount: "",
  notes: "", terms: "", upiId: "", shareUpiPayment: false, design: "classic",
};

function useStored(key, fallback, resetMarker) {
  const scopedKey = tenantKey(key);
  const [value, setValue] = useState(() => {
    try {
      if (resetMarker && localStorage.getItem(tenantKey(resetMarker)) !== "1") {
        localStorage.removeItem(scopedKey);
        localStorage.setItem(tenantKey(resetMarker), "1");
        return fallback;
      }
      const stored = localStorage.getItem(scopedKey);
      return stored ? JSON.parse(stored) : fallback;
    } catch { return fallback; }
  });
  useEffect(() => { try { localStorage.setItem(scopedKey, JSON.stringify(value)); } catch { /* local persistence is best effort */ } }, [scopedKey, value]);
  return [value, setValue];
}

function Sidebar({ onNew, onPricing }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const regionalBilling = getBillingForCountry(user?.country_code);
  const regionalLocale = getCountryByCode(user?.country_code)?.locales?.[0] || "en";
  const regionalPricingText = !user?.country_code
    ? "Choose and verify your Workspace country to see regional pricing."
    : user.country_code !== "IN"
      ? regionalBilling
        ? `Basic ${formatPlanPrice(regionalBilling.monthly.basic, regionalBilling.currency, regionalLocale)} · Pro ${formatPlanPrice(regionalBilling.monthly.pro, regionalBilling.currency, regionalLocale)}/month. Secure international checkout via Paddle.${user.country_code === "AE" ? " Workspace invoices remain in AED." : ""}`
        : `Workspace currency ${user.currency_code || ""}. Pricing is unavailable until country and currency are verified.`
      : "Three polished PDF exports, then keep going for ₹249/month.";
  return (
    <aside className="app-chrome hidden w-[228px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground md:sticky md:top-0 md:h-screen md:max-h-screen md:overflow-y-auto md:flex">
      <div className="flex items-center gap-2.5 px-5 py-6">
        <Logo className="h-8 w-8" />
        <div><p className="text-[15px] font-bold tracking-[-0.04em]">Plivex</p><p className="text-[10px] text-sidebar-foreground/55">Billing, without the drag.</p></div>
      </div>
      <div className="px-3">
        <button data-testid="button-new-invoice-sidebar" onClick={onNew} className="flex w-full items-center justify-center gap-2 rounded-lg bg-sidebar-primary px-3 py-2.5 text-[12px] font-bold text-sidebar-primary-foreground transition-transform hover:-translate-y-0.5"><FilePlus2 className="h-4 w-4" />New invoice</button>
      </div>
      <nav className="mt-8 space-y-1 px-3" aria-label="Primary">
        <Link to="/" className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[12px] text-sidebar-foreground/65 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"><LayoutDashboard className="h-4 w-4" />← Dashboard</Link>
        <div className="flex items-center gap-3 rounded-lg bg-sidebar-accent px-3 py-2.5 text-[12px] font-semibold text-sidebar-accent-foreground"><FilePenLine className="h-4 w-4 text-sidebar-primary" />Invoice desk<span className="ml-auto rounded bg-sidebar-primary/15 px-1.5 py-0.5 font-mono-ui text-[10px] text-sidebar-primary">draft</span></div>
        <button data-testid="button-invoices-sidebar" onClick={() => navigate("/invoice-history")} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[12px] text-sidebar-foreground/65 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"><Layers3 className="h-4 w-4" />All invoices<span className="ml-auto font-mono-ui text-[10px]">01</span></button>
        <Link to="/invoice-history" className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[12px] text-sidebar-foreground/65 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"><History className="h-4 w-4" />Invoice history</Link>
        <button data-testid="button-settings-sidebar" onClick={() => navigate("/settings")} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[12px] text-sidebar-foreground/65 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"><Settings2 className="h-4 w-4" />Workspace settings</button>
      </nav>
      <div className="mt-auto p-3">
        <div className="rounded-xl border border-sidebar-border bg-sidebar-accent/60 p-3.5">
          <div className="mb-2 flex items-center gap-2 text-[11px] font-bold"><Sparkles className="h-3.5 w-3.5 text-sidebar-primary" />Free workspace</div>
          <p className="text-[11px] leading-relaxed text-sidebar-foreground/55">{regionalPricingText}</p>
          <button data-testid="button-upgrade-sidebar" onClick={onPricing} className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-sidebar-primary px-3 py-2.5 text-[11px] font-bold text-sidebar-primary-foreground transition-transform hover:-translate-y-0.5"><Sparkles className="h-3.5 w-3.5" />Pricing Plans</button>
        </div>
        <div className="mt-4 flex items-center gap-2 border-t border-sidebar-border pt-4">{user?.profilePicture ? <img src={user.profilePicture} alt="avatar" className="h-7 w-7 rounded-full object-cover" /> : <div className="flex h-7 w-7 items-center justify-center rounded-full bg-sidebar-primary/15 text-[10px] font-bold text-sidebar-primary">{(user?.full_name || user?.email || "U").charAt(0).toUpperCase()}</div>}<div className="min-w-0"><p className="truncate text-[11px] font-semibold">{user?.full_name || "Account"}</p><p className="truncate text-[10px] text-sidebar-foreground/45">{user?.email || ""}</p></div><MoreHorizontal className="ml-auto h-4 w-4 text-sidebar-foreground/45" /></div>
      </div>
    </aside>
  );
}

function Topbar({ isDark, isPremium, onToggleTheme, onDownload, onWhatsApp, onEmail, onSms, onNativeShare, onCopySecureLink, onPricing, onMenu, canDownload = true, planName = "Free", whatsappSending = false, manualShareBusy = false, pdfSharingBusy = false, pdfDownloading = false }) {
  return (
    <header className="app-chrome sticky top-0 z-20 flex min-w-0 flex-wrap items-center justify-between gap-1 border-b bg-background/90 px-2.5 backdrop-blur-xl sm:gap-3 sm:px-7">
      <div className="flex min-w-0 shrink-0 items-center gap-2 sm:gap-3"><button data-testid="button-mobile-menu" onClick={onMenu} className="rounded-md p-2 hover:bg-secondary md:hidden"><Menu className="h-5 w-5" /></button><div className="flex items-center gap-2 md:hidden"><Logo className="h-7 w-7" /><p className="text-[15px] font-bold tracking-[-0.04em]">Pli<span className="text-primary">vex</span></p></div><div className="hidden md:block"><h1 className="text-[16px] font-bold tracking-[-0.03em]">New invoice <span className="ml-1 rounded-md bg-accent/20 px-1.5 py-0.5 font-mono-ui text-[9px] font-medium text-accent-foreground">DRAFT</span></h1></div></div>
      <div className="ml-auto flex min-w-0 shrink items-center gap-1 sm:gap-3"><div className="hidden items-center gap-1.5 rounded-full border bg-card px-3 py-1.5 text-[11px] text-muted-foreground sm:flex"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />Saved locally <span className="font-mono-ui text-[10px] text-foreground/70">just now</span></div><div data-testid="usage-badge" className="flex shrink-0 items-center gap-1 rounded-full border bg-card px-1.5 py-1.5 text-[10px] font-semibold sm:gap-1.5 sm:px-2.5 sm:text-[11px]"><Zap className="h-3.5 w-3.5 text-accent-foreground" /><span className="font-mono-ui">{isPremium ? "∞" : "Free"}</span><span className="hidden sm:inline text-muted-foreground">{isPremium ? planName : "Free plan"}</span></div><button data-testid="button-toggle-theme" onClick={onToggleTheme} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border bg-card text-muted-foreground sm:h-9 sm:w-9 transition-colors hover:border-primary/40 hover:text-primary" aria-label="Toggle dark mode">{isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}</button><button data-testid="button-pricing-topbar-mobile" onClick={onPricing} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border bg-card text-primary sm:h-9 sm:w-9 transition-colors hover:border-primary/45 sm:hidden" aria-label="Pricing plans"><Sparkles className="h-4 w-4" /></button>
<button data-testid="button-pricing-topbar" onClick={onPricing} className="hidden rounded-lg border px-3 py-2 text-[12px] font-semibold text-foreground transition-colors hover:border-primary/45 hover:text-primary sm:block">{isPremium ? `${planName} plan` : "Pricing"}</button><DropdownMenu><DropdownMenuTrigger asChild><button type="button" data-testid="button-more-sharing-options" aria-label="More invoice sharing options" title="More sharing options" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border bg-card text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary disabled:opacity-60" disabled={manualShareBusy || whatsappSending || pdfSharingBusy || pdfDownloading}><MoreHorizontal className="h-4 w-4" /></button></DropdownMenuTrigger><DropdownMenuContent align="end" sideOffset={8} className="z-[60] w-52"><DropdownMenuItem data-testid="menu-share-whatsapp" onSelect={onWhatsApp} className="relative cursor-pointer py-2.5 pe-12"><MessageCircle className="h-4 w-4 text-emerald-600" />Share via WhatsApp<PlanFeatureIcon feature="whatsapp_share" /></DropdownMenuItem><DropdownMenuItem data-testid="menu-share-gmail" onSelect={onEmail} className="relative cursor-pointer py-2.5 pe-12"><Mail className="h-4 w-4 text-rose-600" />Share via Gmail<PlanFeatureIcon feature="whatsapp_share" /></DropdownMenuItem><DropdownMenuItem data-testid="menu-share-sms" onSelect={onSms} className="relative cursor-pointer py-2.5 pe-12"><MessageSquareText className="h-4 w-4 text-blue-600" />Share via SMS<PlanFeatureIcon feature="whatsapp_share" /></DropdownMenuItem><DropdownMenuItem data-testid="menu-copy-secure-link" onSelect={onCopySecureLink} className="cursor-pointer py-2.5">Copy secure link</DropdownMenuItem></DropdownMenuContent></DropdownMenu><PdfActionButton action="share" data-testid="button-native-share-topbar" onClick={onNativeShare}
          busy={pdfSharingBusy || manualShareBusy || whatsappSending} disabled={pdfDownloading}
          aria-label="Share invoice PDF" title="Share invoice PDF"
          className="h-9 min-w-9 shrink-0 justify-center rounded-lg border bg-card px-2 text-emerald-700 hover:bg-emerald-50" />
        <PdfActionButton action="download" data-testid="button-download-topbar" onClick={onDownload}
          busy={pdfDownloading} disabled={pdfSharingBusy || manualShareBusy || whatsappSending}
          aria-label="Download PDF"
          className={`min-h-9 shrink-0 justify-center rounded-lg px-2 py-2 text-[12px] font-bold text-primary-foreground sm:px-3.5 ${canDownload ? "bg-primary" : "bg-muted"}`}>
          <span className="sm:hidden">PDF</span><span className="hidden sm:inline">Download PDF</span>
          {!canDownload && <LockKeyhole className="h-3.5 w-3.5" />}
        </PdfActionButton></div>
    </header>
  );
}

function MobileMenu({ open, onClose, onNew, onPricing }) {
  if (!open) return null;
  return (
    <div className="app-chrome fixed inset-0 z-40 bg-sidebar/30 backdrop-blur-sm md:hidden" onClick={onClose}><div className="flex h-full w-[275px] flex-col bg-sidebar p-4 text-sidebar-foreground" onClick={(event) => event.stopPropagation()}><div className="flex items-center justify-between px-2 py-3"><div className="flex items-center gap-2"><Logo className="h-8 w-8" rounded="rounded-lg" /><span className="font-bold">Plivex</span></div><button data-testid="button-close-mobile-menu" onClick={onClose} className="rounded-md p-2 hover:bg-sidebar-accent"><X className="h-4 w-4" /></button></div><button data-testid="button-new-invoice-mobile" onClick={onNew} className="mt-6 flex items-center justify-center gap-2 rounded-lg bg-sidebar-primary py-3 text-xs font-bold text-sidebar-primary-foreground"><FilePlus2 className="h-4 w-4" />New invoice</button><Link to="/" className="mt-6 flex items-center gap-3 rounded-lg px-3 py-3 text-xs font-semibold text-sidebar-foreground/70 hover:bg-sidebar-accent"><LayoutDashboard className="h-4 w-4" />← Dashboard</Link>
<div className="mt-8 flex items-center gap-3 rounded-lg bg-sidebar-accent px-3 py-3 text-xs font-semibold"><FilePenLine className="h-4 w-4 text-sidebar-primary" />Invoice desk</div><Link to="/invoice-history" className="mt-1 flex items-center gap-3 rounded-lg px-3 py-3 text-left text-xs text-sidebar-foreground/70 hover:bg-sidebar-accent"><History className="h-4 w-4" />Workspace manager</Link>
<button data-testid="button-mobile-pricing" onClick={onPricing} className="mt-1 flex items-center gap-3 rounded-lg px-3 py-3 text-left text-xs text-sidebar-foreground/70 hover:bg-sidebar-accent"><Sparkles className="h-4 w-4" />Pricing & exports</button></div></div>
  );
}

let pdfLibraryPromise;
const loadPdfLibraries = () => {
  if (!pdfLibraryPromise) {
    pdfLibraryPromise = Promise.all([import("html2canvas"), import("jspdf")]).catch((error) => {
      pdfLibraryPromise = null;
      throw error;
    });
  }
  return pdfLibraryPromise;
};

function downloadPdfBlob(pdf, filename) {
  return downloadPdfFile(pdf.output("blob"), filename);
}

async function waitForInvoicePreview(timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const preview = document.querySelector("[data-testid='invoice-preview']");
    if (preview) return preview;
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
  return null;
}

// Draws the invoice at its true A4 width and shrinks it to fit whatever space is available,
// so the whole preview is always visible without sideways scrolling.
export default function Home() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { canAccess, isPremium, planName, planId, planStartedAt, planExpiresAt, limits, usage, remaining, openPaywall: openCanonicalPaywall, refreshAccessStatus } = usePaywall();
  // Invoice Desk upgrades preserve the existing post-checkout PDF continuation.
  const openPaywall = (reason = "") => openCanonicalPaywall(reason, { resumeInvoiceDownload: true });
  const [invoice, setInvoice] = useStored("invoicepulse-draft", initialInvoice, "invoicepulse-empty-draft-v1");
  const [workspaceTaxProfile, setWorkspaceTaxProfile] = useState(null);
  const [workspaceTaxProfileLoading, setWorkspaceTaxProfileLoading] = useState(true);
  const [isDark, setIsDark] = useStored("invoicepulse-dark", false);
  const [mobileTab, setMobileTab] = useState("edit");
  const [signatureOpen, setSignatureOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [whatsappOpen, setWhatsappOpen] = useState(false);
  const [whatsappNumber, setWhatsappNumber] = useState("");
  const [whatsappSending, setWhatsappSending] = useState(false);
  const [manualShareBusy, setManualShareBusy] = useState(false);
  const pdfSharing = usePdfShare();
  const [pdfDownloading, setPdfDownloading] = useState(false);
  const [taxConfirmationBusy, setTaxConfirmationBusy] = useState(false);
  const [taxResolutionBusy, setTaxResolutionBusy] = useState(false);
  const [taxPreviewSignature, setTaxPreviewSignature] = useState("");

  useEffect(() => {
    const countryCode = String(workspaceTaxProfile?.countryCode || "").trim().toUpperCase();
    const currencyCode = String(workspaceTaxProfile?.currencyCode || "").trim().toUpperCase();
    if (!countryCode || !currencyCode) return;
    const baseCurrency = resolveInvoiceCurrencyForWorkspace(countryCode, currencyCode);
    if (!baseCurrency) return;
    setInvoice((current) => current.currency === baseCurrency ? current : { ...current, currency: baseCurrency });
  }, [workspaceTaxProfile?.countryCode, workspaceTaxProfile?.currencyCode]);

  const [toast, setToast] = useState(null);
  const [errors, setErrors] = useState({});
  const toastTimer = useRef(undefined);

  useEffect(() => {
    let idleId;
    let timerId;
    const warmPdfTools = () => { void loadPdfLibraries().catch(() => {}); };
    if ("requestIdleCallback" in window) idleId = window.requestIdleCallback(warmPdfTools, { timeout: 1800 });
    else timerId = window.setTimeout(warmPdfTools, 900);
    return () => {
      if (idleId !== undefined && "cancelIdleCallback" in window) window.cancelIdleCallback(idleId);
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, []);
  useEffect(() => {
    let active = true;
    if (!user?.workspace_id) {
      setWorkspaceTaxProfile(null);
      setWorkspaceTaxProfileLoading(false);
      return undefined;
    }

    // AuthContext.db.auth.me() already hydrates these fields from the canonical
    // workspace_settings row. Re-querying workspace_settings here created a second
    // pricing gate and could leave pricing blank even after auth had resolved it.
    const countryCode = String(user?.country_code || "").trim().toUpperCase();
    const currencyCode = String(user?.currency_code || "").trim().toUpperCase();
    const localeCode = String(user?.locale_code || "").trim();
    const regionalProfile = countryCode && /^[A-Z]{3}$/.test(currencyCode)
      ? {
          countryCode,
          currencyCode,
          localeCode: localeCode || getCountryExperience(countryCode)?.defaultLocale || getCountryByCode(countryCode)?.locales?.[0] || "",
          registrationNumber: "",
          registrationType: "",
          registrationStatus: "unregistered",
          registrationEffectiveFrom: "",
          registeredJurisdiction: "",
        }
      : { countryCode: "", currencyCode: "", localeCode: "", loadError: true };

    // Country pricing is immediately driven by the selected Workspace country.
    setWorkspaceTaxProfile(regionalProfile);
    setWorkspaceTaxProfileLoading(false);
    if (countryCode && /^[A-Z]{3}$/.test(currencyCode)) {
      setInvoice((old) => ({
        ...old,
        currency: resolveInvoiceCurrencyForWorkspace(countryCode, currencyCode),
      }));
    }

    // Tax-registration details are optional and load independently; they can
    // never delay or invalidate the country-based pricing display.
    (async () => {
      try {
        const response = await backend.functions.invoke("workspaceRecords", { table: "business_profile", action: "get" });
        if (!active || response?.error || !response?.data?.record) return;
        const record = response.data.record;
        setWorkspaceTaxProfile((current) => {
          if (!current || current.countryCode !== countryCode || current.currencyCode !== currencyCode) return current;
          return {
            ...current,
            registrationNumber: record.tax_registration_number || "",
            registrationType: record.tax_registration_type || "",
            registrationStatus: record.tax_registration_status || "unregistered",
            registrationEffectiveFrom: record.tax_registration_effective_from || "",
            registeredJurisdiction: record.tax_jurisdiction_code || "",
          };
        });
      } catch {
        // Optional tax metadata never blocks pricing or base-currency resolution.
      }
    })();

    return () => { active = false; };
  }, [user?.workspace_id, user?.country_code, user?.currency_code, user?.locale_code]);
  // Canonical workspace_settings is the only source of country and base currency.
  // Never let stale auth/profile metadata override a manually selected workspace country.
  const effectiveWorkspaceTaxProfile = workspaceTaxProfile;
  const activeWorkspaceCountry = String(effectiveWorkspaceTaxProfile?.countryCode || "").trim().toUpperCase();
  const isGlobalWorkspace = Boolean(activeWorkspaceCountry && activeWorkspaceCountry !== "IN");
  const taxInputSignature = useMemo(
    () => invoiceSaveSignature({ ...invoice, globalTaxProfileSnapshot: effectiveWorkspaceTaxProfile }),
    [invoice, effectiveWorkspaceTaxProfile],
  );
  const taxPreviewReady = Boolean(
    invoice.invoiceSnapshot?.globalTaxCalculation?.ok === true
    && taxPreviewSignature === taxInputSignature,
  );
  const globalTaxCalculation = useMemo(() => {
    if (!effectiveWorkspaceTaxProfile || activeWorkspaceCountry === "IN" || !activeWorkspaceCountry) return null;
    if (invoice.documentStatus === "issued" && invoice.invoiceSnapshot?.globalTaxCalculation?.ok === true) {
      return invoice.invoiceSnapshot.globalTaxCalculation;
    }
    if (taxPreviewReady) return invoice.invoiceSnapshot.globalTaxCalculation;
    return calculateInvoiceGlobalTax(invoice, effectiveWorkspaceTaxProfile);
  }, [invoice, effectiveWorkspaceTaxProfile, activeWorkspaceCountry, taxPreviewReady]);
  const invoiceForPreview = useMemo(() => ({
    ...invoice,
    ...(invoice.documentStatus === "issued" && invoice.invoiceSnapshot && typeof invoice.invoiceSnapshot === "object"
      ? invoice.invoiceSnapshot
      : {}),
    id: invoice.id,
    number: invoice.invoiceSnapshot?.number || invoice.number,
    documentStatus: invoice.documentStatus,
    invoiceSnapshot: invoice.invoiceSnapshot,
    // Non-India workspaces are single-base-currency until additional-currency
    // support is explicitly enabled for that jurisdiction.
    ...(activeWorkspaceCountry && activeWorkspaceCountry !== "IN" && effectiveWorkspaceTaxProfile?.currencyCode
      ? { currency: effectiveWorkspaceTaxProfile.currencyCode }
      : {}),
    workspaceCountryCode: activeWorkspaceCountry,
    workspaceCurrencyCode: effectiveWorkspaceTaxProfile?.currencyCode || "",
    workspaceLocaleCode: effectiveWorkspaceTaxProfile?.localeCode || "",
    ...(isGlobalWorkspace ? {
      globalTax: { ...(invoice.globalTax || {}), countryCode: activeWorkspaceCountry, mode: invoice.globalTax?.mode || (["US", "CA"].includes(activeWorkspaceCountry) ? "manual" : "automatic") },
      globalTaxCalculation,
      globalTaxProfileSnapshot: effectiveWorkspaceTaxProfile,
    } : {}),
  }), [invoice, activeWorkspaceCountry, effectiveWorkspaceTaxProfile, isGlobalWorkspace, globalTaxCalculation]);
  useEffect(() => { document.documentElement.classList.toggle("dark", isDark); }, [isDark]);
  useEffect(() => () => { if (toastTimer.current) window.clearTimeout(toastTimer.current); }, []);
  // Business profile is the single source of defaults for every invoice.
  // Fill only blank fields so a user's invoice-specific edits are never overwritten.
  const applyBusinessProfile = (invoiceDraft) => {
    const profile = loadState(KEYS.businessProfile, {}) || {};
    const business = invoiceDraft.business || {};
    return {
      ...invoiceDraft,
      business: {
        ...business,
        name: business.name || profile.name || "",
        email: business.email || profile.email || "",
        phone: business.phone || profile.phone || "",
        gstin: business.gstin || profile.gstin || "",
        address: business.address || profile.address || "",
      },
      logo: invoiceDraft.logo || profile.logo || "",
      upiId: invoiceDraft.upiId || profile.upiId || "",
    };
  };
  useEffect(() => {
    setInvoice((old) => applyBusinessProfile(old));
  }, [user?.id]);
  useEffect(() => {
    try {
      const pending = loadState(KEYS.pendingClient, null);
      if (pending) { setInvoice((old) => ({ ...old, client: { ...old.client, ...pending } })); removeState(KEYS.pendingClient); }
    } catch { /* ignore malformed pending client */ }
  }, []);
  const notify = (message, kind = "success", duration = 3200) => { setToast({ message, kind }); if (toastTimer.current) window.clearTimeout(toastTimer.current); toastTimer.current = duration > 0 ? window.setTimeout(() => setToast(null), duration) : undefined; };
  const validate = ({ allowGlobalDraftExport = false } = {}) => {
    const next = {};
    if (!activeWorkspaceCountry) next.workspaceCountry = "Your workspace country is not verified. Complete Workspace setup before creating an invoice.";
    const workspaceCurrency = String(effectiveWorkspaceTaxProfile?.currencyCode || "").trim().toUpperCase();
    if (!SUPPORTED_CURRENCIES.some((entry) => entry.code === workspaceCurrency) || resolveInvoiceCurrencyForWorkspace(activeWorkspaceCountry, workspaceCurrency) !== workspaceCurrency) {
      next.workspaceCurrency = "Your Workspace base currency is still loading or does not match the selected country. Please retry after Workspace settings finish loading.";
    }
    if (!invoice.business.name.trim()) next.businessName = "This field is required";
    if (!invoice.client.name.trim()) next.clientName = "This field is required";
    invoice.items.forEach((item) => {
      if (!item.description.trim()) next[`item.${item.id}.description`] = "This field is required";
      if (item.rate === "" || item.rate === null || item.rate === undefined) next[`item.${item.id}.rate`] = "Please enter rate";
    });
    if (!invoice.issueDate) next.issueDate = "Please select an invoice date";
    const globalTaxError = getGlobalInvoiceTaxValidationError({
      countryCode: activeWorkspaceCountry,
      taxCalculation: globalTaxCalculation,
      allowDraftExport: allowGlobalDraftExport,
    });
    if (globalTaxError) next.globalTax = globalTaxError;
    if (!invoice.items.length) next.items = "Add at least one item";
    setErrors(next);
    return next;
  };
  const requireValid = (options = {}) => {
    const validationErrors = validate(options);
    const valid = Object.keys(validationErrors).length === 0;
    if (!valid) {
      notify(Object.values(validationErrors)[0] || "Please complete the required invoice details.", "error");
      setMobileTab("edit");
    }
    return valid;
  };
  const recordInvoice = async ({ issueInvoice = false, refreshTax = false } = {}) => {
    const total = computeTotal(invoiceForPreview);
    const taxValue = globalTaxCalculation?.ok && globalTaxCalculation.status !== "india_legacy"
      ? globalTaxCalculation.taxMinor / 100
      : Math.max(0, total - invoice.items.reduce((sum, item) => sum + Math.max(0, Number(item.quantity) || 0) * Math.max(0, Number(item.rate) || 0), 0));
    const savedInvoice = issueInvoice && isGlobalWorkspace && invoice.documentStatus === "issued"
      && invoice.id && invoice.invoiceSnapshot
      ? {
          id: invoice.id,
          number: invoice.invoiceSnapshot.number || invoice.number,
          issued: true,
          invoiceSnapshot: invoice.invoiceSnapshot,
          total,
          taxValue,
        }
      : await saveInvoiceToServer({ ...invoiceForPreview, total, taxValue }, { issueInvoice, forceRefresh: refreshTax });
    await refreshAccessStatus();
    const isGlobalDraft = isGlobalWorkspace && !savedInvoice.issued;
    trackStaffAction({
      label: isGlobalDraft
        ? `Draft invoice ${savedInvoice.number || "DRAFT"} saved for ${invoice.client.name || "client"}`
        : `Invoice ${savedInvoice.number || invoice.number || "INV"} generated for ${invoice.client.name || "client"}`,
      type: isGlobalDraft ? "invoice-draft" : "invoice",
      ...(!isGlobalDraft ? { revenue: total } : {}),
    });
    return savedInvoice;
  };
  const resolveTaxSummary = async () => {
    if (taxResolutionBusy || taxConfirmationBusy || !isGlobalWorkspace) return;
    if (!requireValid({ allowGlobalDraftExport: true })) return;
    const taxConfig = invoice.globalTax || {};
    const noTax = taxConfig.taxMode === "no_tax";
    if (noTax ? taxConfig.noTaxConfirmed !== true : taxConfig.taxDetailsConfirmed !== true) {
      notify("Confirm the tax registration, treatment and place-of-supply details first.", "error");
      return;
    }
    setTaxResolutionBusy(true);
    try {
      const saved = await recordInvoice({ issueInvoice: false, refreshTax: true });
      const serverCalculation = saved?.invoiceSnapshot?.globalTaxCalculation;
      setInvoice((current) => ({
        ...current,
        id: saved.id,
        number: saved.number || current.number,
        documentStatus: "draft",
        documentType: "draft_invoice",
        invoiceSnapshot: saved.invoiceSnapshot || current.invoiceSnapshot,
      }));
      setTaxPreviewSignature(taxInputSignature);
      if (serverCalculation?.ok !== true) {
        throw new Error(serverCalculation?.message || "The server could not resolve a tax summary for this invoice. It remains a draft.");
      }
      notify("Tax Summary calculated by the server. Review it, then confirm to issue the invoice.");
    } catch (error) {
      notify(error?.message || "Tax calculation failed. The invoice remains a draft.", "error");
    } finally {
      setTaxResolutionBusy(false);
    }
  };
  const confirmTaxSummary = async () => {
    if (taxConfirmationBusy || taxResolutionBusy || !isGlobalWorkspace) return;
    if (!requireValid({ allowGlobalDraftExport: true })) return;
    const taxConfig = invoice.globalTax || {};
    const noTax = taxConfig.taxMode === "no_tax";
    if (noTax ? taxConfig.noTaxConfirmed !== true : taxConfig.taxDetailsConfirmed !== true) {
      notify("Confirm the tax registration, treatment and place-of-supply details first.", "error");
      return;
    }
    if (!taxPreviewReady || globalTaxCalculation?.ok !== true || !["not_applicable","calculated"].includes(globalTaxCalculation.status)) {
      notify("Calculate the current server Tax Summary before issuing this invoice.", "error");
      return;
    }
    setTaxConfirmationBusy(true);
    try {
      const saved = await recordInvoice({ issueInvoice: true });
      if (!saved?.issued) throw new Error("The server did not confirm invoice issuance. Your document remains a draft.");
      setInvoice((current) => ({
        ...current,
        id: saved.id,
        number: saved.number || current.number,
        documentStatus: "issued",
        documentType: globalTaxCalculation.status === "calculated" ? "tax_invoice" : "commercial_invoice",
        invoiceSnapshot: saved.invoiceSnapshot || current.invoiceSnapshot,
      }));
      notify(`${globalTaxCalculation.status === "calculated" ? "Tax invoice" : "Commercial invoice"} ${saved.number || ""} issued successfully.`);
    } catch (error) {
      notify(error?.message || "Tax confirmation failed. The invoice remains a draft.", "error");
    } finally {
      setTaxConfirmationBusy(false);
    }
  };
  const recordActivity = (label, type = "action") => pushItem(KEYS.activity, { id: genId("act"), type, label, date: new Date().toISOString() });
  const filename = `Plivex_${(invoice.number || "INV-000").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "")}.pdf`;
  const renderPdfDocument = async () => {
    const source = await waitForInvoicePreview();
    if (!source) throw new Error("Invoice preview could not be prepared. Please wait for the invoice to finish loading, then try again.");
    const [{ default: html2canvas }, { jsPDF }] = await loadPdfLibraries();
    const stage = document.createElement("div");
    stage.style.cssText = `position:fixed;left:0;top:0;width:${INVOICE_WIDTH}px;z-index:-1;pointer-events:none;background:#fff;`;
    const copy = source.cloneNode(true);
    copy.style.width = `${INVOICE_WIDTH}px`;
    stage.appendChild(copy);
    document.body.appendChild(stage);
    let canvas;
    let qrBounds = null;
    try {
      if (document.fonts?.ready) await document.fonts.ready;
      const images = [...copy.querySelectorAll("img")];
      await Promise.all(images.map((img) => img.decode?.().catch(() => undefined)));
      const qrImage = copy.querySelector('img[alt="UPI payment QR code"]');
      if (qrImage && !qrImage.naturalWidth) throw new Error("UPI QR image could not be loaded. Check your connection and retry the PDF.");
      const base = copy.getBoundingClientRect();
      const keepTogether = [...copy.querySelectorAll('[data-pdf-keep-together="upi"]')].map((section) => {
        const box = section.getBoundingClientRect();
        return { top: Math.max(0, box.top - base.top), bottom: Math.max(0, box.bottom - base.top) };
      });
      canvas = await html2canvas(copy, { scale: 2, useCORS: true, backgroundColor: "#ffffff", logging: false, windowWidth: INVOICE_WIDTH, imageTimeout: 5000 });
      const scaleRatio = canvas.width / INVOICE_WIDTH;
      qrBounds = keepTogether.map((bounds) => ({ top: Math.floor(bounds.top * scaleRatio), bottom: Math.ceil(bounds.bottom * scaleRatio) }));
    } finally {
      document.body.removeChild(stage);
    }
    const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
    pdf.setProperties({ title: `Plivex Invoice ${invoice.number || ""}`, subject: "Invoice", creator: "Plivex — Smart Invoicing & Business OS", author: "Plivex" });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const addPdfFooters = () => {
      const pages = pdf.getNumberOfPages();
      const footerMargin = 8;
      for (let page = 1; page <= pages; page += 1) {
        pdf.setPage(page);
        pdf.setFontSize(7);
        pdf.setTextColor(120);
        if (planName === "Free") pdf.text("Made with Plivex", footerMargin, pageHeight - 4);
        pdf.text(`Page ${page} of ${pages}`, pageWidth - footerMargin, pageHeight - 4, { align: "right" });
      }
    };
    const toPng = (c) => c.toDataURL("image/png");
    // Always produce exactly one A4 sheet. Fit the complete invoice proportionally
    // inside printable margins instead of splitting totals/UPI blocks onto page two.
    const marginX = 7;
    const marginTop = 7;
    const marginBottom = 12;
    const fitScale = Math.min((pageWidth - marginX * 2) / canvas.width, (pageHeight - marginTop - marginBottom) / canvas.height);
    const fittedWidth = canvas.width * fitScale;
    const fittedHeight = canvas.height * fitScale;
    const x = (pageWidth - fittedWidth) / 2;
    const y = marginTop + Math.max(0, (pageHeight - marginTop - marginBottom - fittedHeight) / 2);
    pdf.addImage(toPng(canvas), "PNG", x, y, fittedWidth, fittedHeight, undefined, "FAST");
    addPdfFooters();
    return pdf;
  };
  const generatePdf = async (shouldValidate = true) => {
    if (shouldValidate && !requireValid()) return;
    try {
      notify("Preparing invoice PDF… please wait.", "info", 0);
      const isGlobalDraft = isGlobalWorkspace;
      if (isGlobalDraft) {
        const saved = await recordInvoice({ issueInvoice: invoice.documentStatus === "issued" });
        setInvoice((current) => ({
          ...current,
          id: saved.id,
          number: saved.number,
          globalDraftRequestId: current.globalDraftRequestId,
          documentStatus: saved.issued ? "issued" : "draft",
          documentType: saved.issued ? (globalTaxCalculation.status === "calculated" ? "tax_invoice" : "commercial_invoice") : "draft_invoice",
        }));

        // Commercial and verified tax issuance are atomic and server-validated.
        const issuedInvoice = saved.issued ? { invoice_number: saved.number } : null;
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const pdf = await renderPdfDocument();
        if (!pdf) return;
        const exportNumber = issuedInvoice?.invoice_number || saved.number || "invoice";
        const exportFilename = issuedInvoice
          ? `Plivex_${String(exportNumber).replace(/[^a-zA-Z0-9]+/g, "-")}.pdf`
          : `Plivex_DRAFT_${String(exportNumber).replace(/[^a-zA-Z0-9]+/g, "-")}.pdf`;
        downloadPdfBlob(pdf, exportFilename);
        recordActivity(issuedInvoice ? "Workspace invoice issued and PDF exported" : "Workspace invoice draft exported");
        if (issuedInvoice) {
          notify(`${globalTaxCalculation.status === "calculated" ? "Tax invoice" : "Commercial invoice"} ${issuedInvoice.invoice_number} issued and PDF downloaded. Payment-provider collection is not connected yet.`);
        } else {
          const reason = activeWorkspaceCountry === "GB" && !globalTaxCalculation?.ok
            ? "Tax details are incomplete, so this document remains a draft."
            : activeWorkspaceCountry === "GB"
              ? "Server-side UK issuance is not activated yet."
              : "Tax issuance for this country is not enabled yet.";
          notify(`Draft PDF downloaded. ${reason} This is not an issued tax invoice; payment-provider collection is not connected yet.`);
        }
        return;
      }
      // India retains its existing save, stock and invoice-sharing workflow.
      const [, pdf] = await Promise.all([recordInvoice(), renderPdfDocument()]);
      if (!pdf) return;
      notify("PDF ready — starting download…", "info", 0);
      downloadPdfBlob(pdf, filename);
      deductStockForInvoice(invoice);
      recordActivity("Invoice generated");
      notify(`Downloaded ${filename}`);
    } catch (error) {
      const message = String(error?.message || "");
      if (message.startsWith("PLAN_LIMIT_REACHED|")) openPaywall("Invoice limit reached: " + message.split("|").slice(1).join(" · "));
      else if (message.startsWith("PLAN_FEATURE_LOCKED|")) openPaywall("This feature requires an upgrade: " + message.split("|").slice(1).join(" · "));
      else notify(message || "PDF export failed. Please try again.", "error");
    }
  };
  const download = async () => {
    if (pdfDownloading || manualShareBusy || whatsappSending || pdfSharing.busyKey) return;
    if (Number.isFinite(remaining("invoices_monthly")) && remaining("invoices_monthly") <= 0 || Number.isFinite(remaining("invoices")) && remaining("invoices") <= 0) { openPaywall("Invoice limit reached for your current plan."); return; }
    const isGlobalDraftExport = isGlobalWorkspace;
    if (!requireValid({ allowGlobalDraftExport: isGlobalDraftExport })) return;
    setPdfDownloading(true);
    notify("Download pending — your invoice is being prepared…", "info", 0);
    try { await generatePdf(false); }
    finally { setPdfDownloading(false); }
  };
  // Returning from Cashfree: premium is now active on the server, so resume the
  // download that the upgrade was started for.
  useEffect(() => {
    if (!isPremium) return;
    let pending = false;
    try { pending = sessionStorage.getItem("plivex:pendingDownload") === "1"; } catch { /* ignore */ }
    if (!pending) return;
    try { sessionStorage.removeItem("plivex:pendingDownload"); } catch { /* ignore */ }
    generatePdf();
  }, [isPremium]);
  const newInvoice = () => {
    const preferredCurrency = canAccess("multi_currency")
      ? (loadState(KEYS.settings, { currency: "INR" })?.currency || "INR")
      : "INR";
    const defaultCurrency = resolveInvoiceCurrencyForWorkspace(
      activeWorkspaceCountry,
      effectiveWorkspaceTaxProfile?.currencyCode || user?.currency_code || preferredCurrency,
    );
    setInvoice(applyBusinessProfile({ ...initialInvoice, globalDraftRequestId: crypto.randomUUID(), currency: defaultCurrency, items: [{ ...initialInvoice.items[0], id: `item-${Date.now()}` }] }));
    setErrors({});
    setMobileMenuOpen(false);
    setMobileTab("edit");
    notify("Fresh invoice started with your saved business details");
  };
  useEffect(() => {
    if (!location.state?.newInvoice) return;
    newInvoice();
    navigate(location.pathname, { replace: true, state: null });
  }, [location.key]);
  const handleWhatsApp = () => {
    if (!canAccess("whatsapp_share")) { openPaywall("WhatsApp sharing is available on Pro."); return; }
    if ((Number.isFinite(remaining("invoices_monthly")) && remaining("invoices_monthly") <= 0) || (Number.isFinite(remaining("invoices")) && remaining("invoices") <= 0)) { openPaywall("Invoice limit reached for your current plan."); return; }
    if (!requireValid({ allowGlobalDraftExport: isGlobalWorkspace })) return;
    const existing = normalizePhone(invoice.client.phone, activeWorkspaceCountry);
    if (existing) {
      sendWhatsApp(existing);
    } else {
      setWhatsappNumber(invoice.client.phone || "");
      setWhatsappOpen(true);
    }
  };
  const sendWhatsApp = async (phone) => {
    if (!canAccess("whatsapp_share")) { openPaywall("WhatsApp sharing is available on Pro."); return; }
    if ((Number.isFinite(remaining("invoices_monthly")) && remaining("invoices_monthly") <= 0) || (Number.isFinite(remaining("invoices")) && remaining("invoices") <= 0)) { openPaywall("Invoice limit reached for your current plan."); return; }
    if (!requireValid({ allowGlobalDraftExport: isGlobalWorkspace })) return;
    const digits = normalizePhone(phone, activeWorkspaceCountry);
    if (!digits) { notify("Please enter a valid WhatsApp number with its country code.", "error"); return; }
    // Open the WhatsApp window synchronously (within the user gesture) to avoid
    // popup blockers, then navigate it to the final URL once the PDF link is ready.
    const waWindow = window.open("", "_blank");
    setWhatsappSending(true);
    notify("Saving invoice and preparing PDF…", "info", 0);
    try {
      // Persist first: the server assigns the official invoice number and deducts stock
      // exactly once. This prevents WhatsApp sharing from creating an unsaved invoice.
      const savedInvoice = await recordInvoice({ issueInvoice: isGlobalWorkspace && invoice.documentStatus === "issued" });
      if (!savedInvoice?.id) throw new Error("Invoice could not be saved. Please try again.");
      const shareLink = await createInvoiceShareLink(savedInvoice.id);
      setInvoice((current) => ({
        ...current,
        id: savedInvoice.id,
        number: savedInvoice.number || current.number,
        documentStatus: savedInvoice.issued ? "issued" : (isGlobalWorkspace ? "draft" : current.documentStatus),
        documentType: savedInvoice.issued ? (globalTaxCalculation.status === "calculated" ? "tax_invoice" : "commercial_invoice") : (isGlobalWorkspace ? "draft_invoice" : current.documentType),
      }));
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const pdf = await renderPdfDocument();
      if (!pdf) throw new Error("Invoice preview is not ready. Please try again.");
      const safeNumber = savedInvoice?.number || invoice.number || "INV-000";
      const safeFilename = `Plivex_${String(safeNumber).replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "")}.pdf`;
      const blob = pdf.output("blob");
      const file = new File([blob], safeFilename, { type: "application/pdf" });
      const clientName = invoice.client.name || "there";
      const totalAmt = money(computeTotal(invoiceForPreview), invoiceForPreview.currency);
      const due = invoice.dueDate ? dateLabel(invoice.dueDate, workspaceTaxProfile?.localeCode || "en-IN") : "—";
      const upi = invoice.shareUpiPayment === true ? (invoice.upiId || "").trim() : "";
      const bizName = invoice.business.name || "Plivex";
      const paymentLine = upi ? `💳 Payment Details / UPI: ${upi}` : "💳 Payment Details: Please contact us for payment details.";
      const message = `Hi ${clientName}! 👋\nHope you are doing well!\n\nThank you for your business. Here is your invoice #${safeNumber} for ${totalAmt}.\n📅 Due Date: ${due}\n${paymentLine}\n\n🔗 View / download your invoice securely: ${shareLink.url}\n\nIf you have any questions, feel free to reply to this message.\nBest regards,\n${bizName}`;

      const result = await sharePreparedPdf(navigator, { file, title: `Invoice ${safeNumber}`, text: message });
      if (result === "cancelled") {
        if (waWindow) waWindow.close();
        notify("Sharing cancelled. Your invoice is saved.", "info");
        return;
      }
      if (result === "shared") {
        if (waWindow) waWindow.close();
        recordActivity("Shared invoice PDF", "share");
        setWhatsappOpen(false);
        setWhatsappNumber("");
        notify("Invoice PDF shared. Confirm the recipient and tap Send in WhatsApp.");
        return;
      }

      // Fallback: download the PDF and open WhatsApp with text. Never put a data: URL
      // in the message because it is not a public download link.
      downloadPdfBlob(pdf, safeFilename);
      const fallbackMessage = `${message}\n\n📎 The invoice PDF has been downloaded. Please attach it from your Downloads before sending.`;
      const url = `https://wa.me/${digits}?text=${encodeURIComponent(fallbackMessage)}`;
      if (waWindow) waWindow.location.href = url;
      else window.location.href = url;
      recordActivity("Prepared WhatsApp invoice message", "share");
      setWhatsappOpen(false);
      setWhatsappNumber("");
      notify("PDF downloaded and WhatsApp opened. Attach the PDF before tapping Send.");
    } catch (error) {
      if (waWindow) waWindow.close();
      if (error?.name === "AbortError") notify("Sharing cancelled. The invoice is saved; you can share it again anytime.", "info");
      else {
        const message = String(error?.message || "");
        if (message.startsWith("PLAN_LIMIT_REACHED|")) openPaywall("Invoice limit reached: " + message.split("|").slice(1).join(" · "));
        else if (message.startsWith("PLAN_FEATURE_LOCKED|")) openPaywall("This feature requires an upgrade: " + message.split("|").slice(1).join(" · "));
        else notify(message || "Could not prepare the invoice for WhatsApp. Please try again.", "error");
      }
    } finally {
      setWhatsappSending(false);
    }
  };
  const copySecureLink = async () => {
    if (!requireValid({ allowGlobalDraftExport: isGlobalWorkspace })) return;
    setManualShareBusy(true);
    try {
      const saved = await recordInvoice({ issueInvoice: isGlobalWorkspace && invoice.documentStatus === "issued" });
      if (!saved?.id) throw new Error("Save the invoice before sharing it.");
      setInvoice(current => ({ ...current, id: saved.id, number: saved.number || current.number }));
      const { url } = await createInvoiceShareLink(saved.id);
      try {
        await navigator.clipboard.writeText(url);
        notify("Secure invoice link copied.");
      } catch {
        window.prompt("Copy this secure invoice link", url);
      }
    } catch (error) {
      notify(error?.message || "Could not create the secure link.", "error");
    } finally { setManualShareBusy(false); }
  };
  const handleNativeShare = async () => {
    if (!canAccess("whatsapp_share")) { openPaywall("Invoice file sharing is available on Pro."); return; }
    if (manualShareBusy || whatsappSending || pdfSharing.busyKey || pdfDownloading) return;
    if ((Number.isFinite(remaining("invoices_monthly")) && remaining("invoices_monthly") <= 0) || (Number.isFinite(remaining("invoices")) && remaining("invoices") <= 0)) { openPaywall("Invoice limit reached for your current plan."); return; }
    if (!requireValid({ allowGlobalDraftExport: isGlobalWorkspace })) return;
    notify("Saving invoice and preparing PDF…", "info", 0);
    try {
      const result = await pdfSharing.start("invoice", async () => {
        const savedInvoice = await recordInvoice({ issueInvoice: isGlobalWorkspace && invoice.documentStatus === "issued" });
        if (!savedInvoice?.id) throw new Error("Invoice could not be saved. Please try again.");
        setInvoice((current) => ({
          ...current,
          id: savedInvoice.id,
          number: savedInvoice.number || current.number,
          documentStatus: savedInvoice.issued ? "issued" : (isGlobalWorkspace ? "draft" : current.documentStatus),
          documentType: savedInvoice.issued ? (globalTaxCalculation.status === "calculated" ? "tax_invoice" : "commercial_invoice") : (isGlobalWorkspace ? "draft_invoice" : current.documentType),
        }));
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const pdf = await renderPdfDocument();
        if (!pdf) throw new Error("Invoice preview is not ready. Please try again.");
        const number = savedInvoice.number || invoice.number || "INV-000";
        const filename = `Plivex_${String(number).replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "")}.pdf`;
        const title = `Invoice ${number}`;
        const text = `${title} from ${invoice.business.name || "our business"} for ${money(computeTotal(invoiceForPreview), invoiceForPreview.currency)}.`;
        return { file: new File([pdf.output("blob")], filename, { type: "application/pdf" }), title, text };
      });
      if (result === "shared") {
        recordActivity("Shared invoice PDF", "share");
        notify("Invoice PDF handed off to your share sheet.");
      } else if (result === "cancelled") {
        notify("Sharing cancelled. Your invoice is saved.", "info");
      } else {
        setToast(null);
      }
    } catch (error) {
      const message = String(error?.message || "");
      if (message.startsWith("PLAN_LIMIT_REACHED|")) openPaywall("Invoice limit reached: " + message.split("|").slice(1).join(" · "));
      else if (message.startsWith("PLAN_FEATURE_LOCKED|")) openPaywall("This feature requires an upgrade: " + message.split("|").slice(1).join(" · "));
      else notify(message || "Could not prepare invoice sharing. Please try again.", "error");
    }
  };
  const shareViaEmailOrSms = async (channel) => {
    if (!canAccess("whatsapp_share")) { openPaywall("Gmail and SMS invoice sharing are available on Pro."); return; }
    if (manualShareBusy || whatsappSending || pdfSharing.busyKey || pdfDownloading) return;
    if ((Number.isFinite(remaining("invoices_monthly")) && remaining("invoices_monthly") <= 0) || (Number.isFinite(remaining("invoices")) && remaining("invoices") <= 0)) { openPaywall("Invoice limit reached for your current plan."); return; }
    if (!requireValid({ allowGlobalDraftExport: isGlobalWorkspace })) return;

    const email = String(invoice.client.email || "").trim();
    const phone = normalizePhone(invoice.client.phone, activeWorkspaceCountry);
    if (channel === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      notify("Add a valid customer email in the invoice details first.", "error");
      return;
    }
    if (channel === "sms" && !phone) {
      notify("Add a valid customer mobile number with country code in the invoice details first.", "error");
      return;
    }

    setManualShareBusy(true);
    notify("Saving invoice and preparing PDF…", "info", 0);
    try {
      const savedInvoice = await recordInvoice({ issueInvoice: isGlobalWorkspace && invoice.documentStatus === "issued" });
      if (!savedInvoice?.id) throw new Error("Invoice could not be saved. Please try again.");
      const shareLink = await createInvoiceShareLink(savedInvoice.id);
      if (savedInvoice?.number && savedInvoice.number !== invoice.number) {
        setInvoice((current) => ({ ...current, number: savedInvoice.number }));
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      }
      const pdf = await renderPdfDocument();
      if (!pdf) throw new Error("Invoice preview is not ready. Please try again.");
      const safeNumber = savedInvoice?.number || invoice.number || "INV-000";
      const safeFilename = `Plivex_${String(safeNumber).replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "")}.pdf`;
      downloadPdfBlob(pdf, safeFilename);

      const clientName = invoice.client.name || "there";
      const totalAmt = money(computeTotal(invoiceForPreview), invoiceForPreview.currency);
      const due = invoice.dueDate ? dateLabel(invoice.dueDate, workspaceTaxProfile?.localeCode || "en-IN") : "—";
      const upi = invoice.shareUpiPayment === true ? (invoice.upiId || "").trim() : "";
      const bizName = invoice.business.name || "Plivex";
      const paymentLine = upi ? `Payment Details / UPI: ${upi}` : "Please contact us for payment details.";
      const body = channel === "email"
        ? `Hi ${clientName},\n\nPlease find the details for invoice #${safeNumber}.\nInvoice amount: ${totalAmt}\nDue date: ${due}\n${paymentLine}\n\nView and download your invoice securely: ${shareLink.url}\n\nThe PDF is also downloaded as an attachment option.\n\nRegards,\n${bizName}`
        : `Hi ${clientName}, invoice #${safeNumber} from ${bizName}. Amount: ${totalAmt}. Due: ${due}. ${paymentLine} View/download invoice: ${shareLink.url}`;
      if (channel === "email") {
        const subject = `Invoice ${safeNumber} from ${bizName}`;
        window.location.href = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
        recordActivity("Prepared invoice email", "share");
        notify("Email app opened with the invoice details. Attach the downloaded PDF, then tap Send.");
      } else {
        window.location.href = `sms:${phone}?body=${encodeURIComponent(body)}`;
        recordActivity("Prepared invoice SMS", "share");
        notify("SMS app opened with the invoice details. Attach the downloaded PDF if supported, then tap Send.");
      }
    } catch (error) {
      const message = String(error?.message || "");
      if (message.startsWith("PLAN_LIMIT_REACHED|")) openPaywall("Invoice limit reached: " + message.split("|").slice(1).join(" · "));
      else if (message.startsWith("PLAN_FEATURE_LOCKED|")) openPaywall("This feature requires an upgrade: " + message.split("|").slice(1).join(" · "));
      else notify(message || "Could not prepare invoice sharing. Please try again.", "error");
    } finally {
      setManualShareBusy(false);
    }
  };
  const activeDesign = !invoice.design || (isPremiumDesign(invoice.design) && !canAccess("premium_designs")) ? DEFAULT_DESIGN_ID : invoice.design;
  return (
    <div className={`app-shell flex bg-background ${isDark ? "dark" : ""}`}>
      <Sidebar onNew={newInvoice} onPricing={() => openPaywall()} />
      <div className="min-w-0 flex-1">
        <Topbar isDark={isDark} isPremium={isPremium} onToggleTheme={() => setIsDark((value) => !value)} onDownload={download} onWhatsApp={handleWhatsApp} onEmail={() => shareViaEmailOrSms("email")} onSms={() => shareViaEmailOrSms("sms")} onNativeShare={handleNativeShare} onCopySecureLink={copySecureLink} onPricing={() => openPaywall()} onMenu={() => setMobileMenuOpen(true)} canDownload={canAccess("download_pdf") && (!Number.isFinite(remaining("invoices_monthly")) || remaining("invoices_monthly") > 0) && (!Number.isFinite(remaining("invoices")) || remaining("invoices") > 0)} planName={planName} whatsappSending={whatsappSending} manualShareBusy={manualShareBusy} pdfSharingBusy={Boolean(pdfSharing.busyKey)} pdfDownloading={pdfDownloading} />
        <MobileMenu open={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} onNew={newInvoice} onPricing={() => { setMobileMenuOpen(false); openPaywall(); }} />
        <main className="mx-auto w-full max-w-[1600px] min-w-0 p-3 sm:p-5 lg:p-7">
          <div className="mb-5 flex items-end justify-between gap-4 md:hidden"><div><p className="font-mono-ui text-[10px] uppercase tracking-widest text-primary">Invoice desk</p><h1 className="mt-1 text-[24px] font-bold tracking-[-0.05em]">Make it official.</h1></div><span className="rounded-full border bg-card px-2.5 py-1.5 text-[10px] text-muted-foreground"><span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-emerald-500" />Autosaved</span></div>
          <div className="mb-6 hidden items-end justify-between gap-4 md:flex fade-up"><div><p className="font-mono-ui text-[10px] uppercase tracking-[0.18em] text-primary">The fast billing desk</p><h2 className="mt-1 text-[29px] font-bold tracking-[-0.06em]">Make it official<span className="font-display ml-1 font-normal italic text-primary">.</span></h2><p className="mt-1 text-[12px] text-muted-foreground">Your next professional invoice is already taking shape.</p></div><div className="flex items-center gap-2 text-[11px] text-muted-foreground"><Zap className="h-3.5 w-3.5 text-accent-foreground" />Built for the two-minute window</div></div>
          <div className="mb-4 rounded-2xl border border-border bg-card p-3.5 shadow-[0_1px_2px_rgba(15,23,42,.025)]"><div className="flex items-center justify-between text-xs"><span className="font-semibold">Invoices this month</span><span className="font-bold">{Number(usage.invoices_monthly ?? usage.invoices ?? 0)}/{Number(limits.invoices_monthly ?? limits.invoices ?? 30)}</span></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full ${Number(usage.invoices_monthly ?? usage.invoices ?? 0) >= Number(limits.invoices_monthly ?? limits.invoices ?? 30) ? "bg-rose-500" : Number(usage.invoices_monthly ?? usage.invoices ?? 0) / Number(limits.invoices_monthly ?? limits.invoices ?? 30) >= 0.8 ? "bg-amber-500" : "bg-primary"}`} style={{ width: `${Math.min(100, Number(usage.invoices_monthly ?? usage.invoices ?? 0) / Number(limits.invoices_monthly ?? limits.invoices ?? 30) * 100)}%` }} /></div>{Number(usage.invoices_monthly ?? usage.invoices ?? 0) / Number(limits.invoices_monthly ?? limits.invoices ?? 30) >= 0.8 && <p className="mt-1.5 text-[11px] text-amber-600">{Number(usage.invoices_monthly ?? usage.invoices ?? 0) >= Number(limits.invoices_monthly ?? limits.invoices ?? 30) ? "Plan limit reached" : "Usage limit warning"}</p>}{Number(usage.invoices_monthly ?? usage.invoices ?? 0) >= Number(limits.invoices_monthly ?? limits.invoices ?? 30) && <button onClick={() => openPaywall("Invoice limit reached for your current plan.")} className="mt-2 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground">Upgrade</button>}</div><div className="mb-4 flex rounded-xl border border-border bg-card p-1 shadow-sm xl:hidden"><button data-testid="tab-edit-mobile" onClick={() => setMobileTab("edit")} className={`min-h-10 flex-1 rounded-lg py-2 text-xs font-bold transition-colors ${mobileTab === "edit" ? "bg-secondary text-primary shadow-sm" : "text-muted-foreground"}`}><FilePenLine className="mr-1.5 inline h-3.5 w-3.5" />Edit invoice</button><button data-testid="tab-preview-mobile" onClick={() => setMobileTab("preview")} className={`min-h-10 flex-1 rounded-lg py-2 text-xs font-bold transition-colors ${mobileTab === "preview" ? "bg-secondary text-primary shadow-sm" : "text-muted-foreground"}`}><FileText className="mr-1.5 inline h-3.5 w-3.5" />Preview</button></div>
          <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(340px,430px)_minmax(0,1fr)] xl:gap-7">
            <div className={`${mobileTab === "preview" ? "hidden xl:block" : "block"} min-w-0 fade-up fade-up-delay-1 ${invoice.documentStatus === "issued" ? "pointer-events-none" : ""}`}>
              {invoice.documentStatus === "issued" && <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">This invoice has been issued and is locked. Start a new invoice to make changes.</p>}
              <InvoiceEditor invoice={invoiceForPreview} setInvoice={setInvoice} user={user} workspaceTaxProfile={effectiveWorkspaceTaxProfile} globalTaxCalculation={globalTaxCalculation} onResolveTaxSummary={resolveTaxSummary} taxResolutionBusy={taxResolutionBusy} taxPreviewReady={taxPreviewReady} onConfirmTaxSummary={confirmTaxSummary} taxConfirmationBusy={taxConfirmationBusy} errors={errors} onClearError={(key) => setErrors((current) => { if (!current[key]) return current; const next = { ...current }; delete next[key]; return next; })} onToast={notify} onSignature={() => setSignatureOpen(true)} canAccess={canAccess} onLocked={() => openPaywall("This feature requires an upgrade.")} design={activeDesign} /></div>
            <div className={`${mobileTab === "edit" ? "hidden xl:block" : "block"} min-w-0 xl:sticky xl:top-[86px] fade-up fade-up-delay-2`}><div className="mb-3 flex items-center justify-between px-1"><div><p className="font-mono-ui text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Live preview</p><p className="mt-0.5 text-[12px] text-muted-foreground">A4 · print-ready · {invoice.currency}</p></div></div><div className="paper-grid min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-[#eeedf4] p-2 shadow-inner dark:border-slate-700 dark:bg-[#1e1d2a] sm:p-3 xl:max-h-[calc(100dvh-170px)] xl:overflow-y-auto">{workspaceTaxProfileLoading ? <div className="p-8 text-center text-sm text-muted-foreground">Loading verified Workspace currency…</div> : activeWorkspaceCountry && SUPPORTED_CURRENCIES.some((entry) => entry.code === effectiveWorkspaceTaxProfile?.currencyCode) ? <InvoicePreview invoice={invoiceForPreview} design={activeDesign} /> : <div role="status" className="p-8 text-center text-sm text-muted-foreground">Workspace country or base currency could not be verified. Your saved invoice data is preserved. Refresh Workspace settings before exporting.</div>}</div></div>
          </div>
        </main>
      </div>
      {signatureOpen && <SignatureModal onClose={() => setSignatureOpen(false)} onSave={(data) => { setInvoice((old) => ({ ...old, signature: data })); notify("Signature saved"); }} />}
      {whatsappOpen && <WhatsAppNumberModal value={whatsappNumber} onChange={setWhatsappNumber} onClose={() => setWhatsappOpen(false)} onSend={() => sendWhatsApp(whatsappNumber)} sending={whatsappSending} />}
      <PdfShareDialog sharing={pdfSharing} />
      <PresenceBeacon />
      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
