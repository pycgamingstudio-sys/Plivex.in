import BusinessAudience from "@/components/landing/BusinessAudience";
import { Catalogue, DiscoveryMenu, Journey } from "@/components/landing/Explore";
import { regions } from "@/components/landing/catalog.mjs";
import { countries } from "@/components/landing/guides.mjs";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { getLang } from "@/lib/i18n";
import { useState } from "react";
import { Link } from "react-router-dom";
import { FileText, Package, Users, FileCheck2, Settings, Sparkles, LogIn } from "lucide-react";
import AuthModal from "@/components/AuthModal";
import Logo from "@/components/Logo";
import AboutSection from "@/components/landing/AboutSection";
import PricingSection from "@/components/landing/PricingSection";

const questions = [
  ["Payments", "Who needs a follow-up today?", "₹24,000 overdue", "Aster Studio paid ₹12,000 of ₹36,000. Check the latest receipt before reminding them about the balance.", "Invoice 1042", "6 days overdue"],
  ["Stock", "Can we fulfil the next order?", "4 units short", "The order needs 20 oak chairs. You have 16 available. Confirm the supplier’s delivery date before promising dispatch.", "Oak chairs", "16 of 20 available"],
  ["Sales", "How did sales change this week?", "Up 12%", "Sales rose from ₹50,000 to ₹56,000. Review collections separately to see how much cash came in.", "Weekly sales", "+₹6,000"]
];

function NovaPreview() {
  const [selected, select] = useState(0);
  const [, question, result, answer, record, status] = questions[selected];
  return (
    <div className="w-full min-w-0 rounded-3xl bg-gradient-to-br from-blue-100 via-sky-50 to-blue-200 p-2 sm:p-4">
      <div className="rounded-2xl bg-white p-5 shadow-xl shadow-blue-900/10 sm:p-6">
        <div className="flex items-center justify-between">
          <strong className="flex items-center gap-2 text-[#1749D8]"><Sparkles size={20}/> Nova AI</strong>
          <span className="text-xs text-slate-500">DEMO · Sample data</span>
        </div>
        <div className="my-5 flex flex-wrap gap-1" role="group" aria-label="Choose a Nova example">
          {questions.map(([name], index) => <button key={name} type="button" aria-pressed={selected === index} onClick={() => select(index)}
            className="rounded-full px-3 py-2.5 text-xs font-bold text-slate-600 hover:bg-blue-50 aria-pressed:bg-[#1749D8] aria-pressed:text-white">{name}</button>)}
        </div>
        <div aria-live="polite" aria-atomic="true">
          <p className="ml-auto w-fit rounded-2xl rounded-br-sm bg-blue-50 px-4 py-3 text-sm font-medium">{question}</p>
          <p className="mt-5 text-2xl font-bold tracking-tight">{result}</p>
          <p className="mt-2 min-h-20 text-sm leading-6 text-slate-600">{answer}</p>
          <p className="mt-4 flex flex-wrap justify-between gap-2 border-t pt-4 text-xs font-semibold"><span>{record}</span><span className="text-blue-700">{status}</span></p>
        </div>
      </div>
    </div>
  );
}

const ACTIONS = [
  { id: "create-invoice", label: "Create Invoice", desc: "Prepare an invoice and preview the PDF.", icon: FileText, gradient: "bg-gradient-to-br from-[#DBEAFE] to-[#93C5FD]" },
  { id: "add-stock", label: "Add Stock", desc: "Add items and check stock levels.", icon: Package, gradient: "bg-gradient-to-br from-[#E4F8FA] to-[#C8F0F7]" },
  { id: "open-crm", label: "Open CRM", desc: "Client directory and lead pipeline in one place.", icon: Users, gradient: "bg-gradient-to-br from-[#EAF6FF] to-[#D4EBFF]" },
  { id: "export-gst", label: "Tax reports", desc: "Country-specific tax and business reports.", icon: FileCheck2, gradient: "bg-gradient-to-br from-[#DBEAFE] to-[#BFDBFE]" },
  { id: "settings", label: "Open Settings", desc: "Workspace defaults, team roles and branding.", icon: Settings, gradient: "bg-gradient-to-br from-[#FEF3C7] to-[#FDE68A]" },
];

export default function GuestDashboard() {
  const hindi = getLang() === "hi";
  const [authAction, setAuthAction] = useState(null);

  const requireAuth = (action) => {
    try { sessionStorage.setItem("plivex:pendingAction", action.id); } catch { /* ignore */ }
    setAuthAction(action.label);
  };

  return (
    <div className="min-h-screen bg-[linear-gradient(180deg,#f8fbff_0%,#f2f7ff_42%,#f8fafc_100%)] text-slate-900">
      <header className="sticky top-0 z-30 border-b border-[#E5E7EB] bg-white/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-1 px-2 sm:gap-3 sm:px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Logo className="h-9 w-9" rounded="rounded-xl" />
            <div className="min-w-0"><p className="hidden min-[360px]:block text-[15px] font-bold tracking-[-0.03em]">Plivex</p><p className="hidden text-[10px] text-slate-400 sm:block">Smart Invoicing &amp; Business OS</p></div>
          </div>
          <DiscoveryMenu />
          <div className="flex items-center gap-2">
            <LanguageSwitcher className="hidden sm:inline-flex" showHindi />
            <button onClick={() => setAuthAction("")} className="rounded-xl border border-[#E5E7EB] px-3 py-2 text-[12px] font-bold text-slate-700 hover:bg-slate-50">Sign in</button>
            <Link to="/register" className="rounded-xl bg-[#1749D8] px-3 py-2 text-[12px] font-bold text-white hover:bg-[#123BB0]">Get started</Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-7 px-3 pb-16 pt-5 sm:space-y-8 sm:px-4 sm:pt-8">
        <section id="nova" className="scroll-mt-24 fade-up overflow-hidden rounded-3xl border border-[#E8E7EF] bg-white text-slate-900 shadow-[0_16px_48px_rgba(23,73,216,.07)]">
          <div className="grid items-center gap-7 p-5 sm:p-9 lg:grid-cols-[1.08fr_.92fr] lg:gap-9 lg:p-12">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-blue-100 bg-blue-50 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-blue-700"><Sparkles className="h-3.5 w-3.5" />Nova AI for business owners</p>
              <h1 className="mt-4 max-w-[15ch] text-balance text-[clamp(2rem,5vw,3.55rem)] font-extrabold leading-[1.08] tracking-[-0.045em] text-slate-900">{hindi ? <span lang="hi" className="leading-snug tracking-normal">आपका कारोबार।<br/>AI का साथ।<br/><span className="text-[#1749D8]">फैसला आपका।</span></span> : <>Your business.<br/>Powered by AI.<br/><span className="text-[#1749D8]">Led by you.</span></>}</h1>
              <p className="mt-4 max-w-xl text-[13px] leading-6 text-slate-600 sm:text-[15px]">{hindi ? "बिक्री, ग्राहक, स्टॉक, पैसे और टीम एक ही जगह संभालें। Nova से पूछें कि आज किस काम पर ध्यान देना है। रिकॉर्ड देखें और अगला कदम खुद चुनें।" : "Manage sales, customers, inventory, money and people in one workspace. Ask Nova AI what needs attention, check the records and choose your next move."}</p>
              <div className="mt-5 flex flex-wrap gap-3">
                <Link to="/register" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#1749D8] px-5 py-3 text-sm font-bold text-white shadow-[0_6px_16px_rgba(23,73,216,.18)] transition-all hover:-translate-y-0.5 hover:bg-[#123BB0]">{hindi ? "मुफ़्त खाता बनाएँ" : "Create your free account"} <span aria-hidden="true">→</span></Link>
                <a href="#tour" className="inline-flex items-center rounded-xl border border-blue-200 px-5 py-3 text-sm font-bold text-blue-700 hover:bg-blue-50">{hindi ? "डेमो देखें" : "Take the tour"}</a>
              </div>
              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs font-medium text-slate-500"><span>✓ Free plan available</span><span>✓ No card required</span><span>✓ Hindi &amp; English</span></div>
            </div>
            <NovaPreview />
          </div>
        </section>
        <Journey hindi={hindi} />
        <BusinessAudience />
        <Catalogue />
        <section className="rounded-3xl border border-blue-100 bg-white p-5 sm:p-9">
          <h3 className="text-lg font-bold">Invoicing in seven countries</h3>
          <p className="mt-1 text-sm text-slate-600">Your workspace uses the country and regional settings you select when you create your account. Tax, payroll and automation tools vary by country and plan.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {countries.map(([name, code], i) => <a key={code} href={`/${regions[i]}/`} className="rounded-xl bg-slate-50 px-3 py-3 text-sm font-semibold hover:bg-blue-50">{name} <span className="text-xs text-blue-700">{code}</span></a>)}
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Learn and explore">
          {[
            ["/solutions/","Find your industry","Explore 26 business scenarios by industry, team size or responsibility."],
            ["/academy/","Plivex Academy","Read 15 practical guides with Hindi summaries and try 10 exercises."],
            ["/tools/","Free business tools","Use 20 calculators and download blank CSV templates."],
            ["/blog/","Business guides","Learn how to handle partial deliveries, reconcile receipts and more."],
            ["/trust/","Trust centre","Review permissions, privacy and responsible use of Nova."],
            ["/explore/","All products","Browse the complete directory by area of work."]
          ].map(([url,title,desc]) => <a key={url} href={url} className="rounded-2xl bg-white p-6 ring-1 ring-blue-100 hover:ring-blue-400">
            <h3 className="font-bold text-blue-700">{title} ↗</h3><p className="mt-2 text-sm leading-6 text-slate-600">{desc}</p>
          </a>)}
        </section>

        <div id="features" className="scroll-mt-24 fade-up fade-up-delay-3">
          <div className="mb-4">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#1749D8]">What you can do</p>
            <h2 className="mt-1 text-2xl font-bold text-slate-900">Your everyday business tools, in one place</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Explore the key workflows below. Sample figures on this page are demo data, not customer results.</p>
          </div>
          <h3 className="text-[15px] font-bold text-slate-900">Try a module</h3>
          <p className="mt-1 text-[12px] text-slate-500">Tap any module to sign in and land exactly where you wanted to go.</p>
          <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {ACTIONS.map((a) => (
              <button key={a.id} onClick={() => requireAuth(a)} className="flex flex-col overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white text-left shadow-sm transition-transform hover:-translate-y-0.5">
                <div className={`relative flex h-24 items-center justify-center ${a.gradient}`}><a.icon className="h-9 w-9 text-[#1749D8]/70" /></div>
                <div className="flex flex-1 flex-col p-4">
                  <div className="flex items-center gap-2"><span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#1749D8]/10 text-[#1749D8]"><a.icon className="h-4 w-4" /></span><h3 className="text-[14px] font-bold text-slate-900">{a.label}</h3></div>
                  <p className="mt-2 flex-1 text-[12px] leading-relaxed text-slate-500">{a.desc}</p>
                  <span className="mt-3 inline-flex items-center gap-1.5 self-start rounded-xl bg-[#1749D8] px-3.5 py-2 text-[12px] font-bold text-white"><LogIn className="h-3.5 w-3.5" />Sign in to try</span>
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="scroll-mt-24" id="pricing"><PricingSection /></div>
        <div className="scroll-mt-24" id="about"><AboutSection showFounderPhotos={false} /></div>

        <footer id="contact" className="scroll-mt-24 rounded-3xl border border-[#E5E7EB] bg-white p-6 sm:p-8">
          <div className="grid gap-6 sm:grid-cols-2">
            <div>
              <div className="flex items-center gap-3"><Logo className="h-10 w-10" rounded="rounded-xl" /><div><p className="text-lg font-bold text-slate-900">Plivex</p><p className="text-sm text-slate-600">Smart Invoicing &amp; Business OS</p></div></div>
              <p className="mt-3 max-w-sm text-sm leading-6 text-slate-600">An all-in-one business workspace for invoicing, customers, stock, expenses and reports. India GST workflows are available; Global capabilities are rolling out in stages.</p>
              <p className="mt-3 text-sm font-semibold text-slate-800">Support: <a className="text-[#1749D8] underline underline-offset-4" href="mailto:support@plivex.in">support@plivex.in</a></p>
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Helpful links &amp; policies</h2>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Link to="/about" className="rounded-lg bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-blue-50 hover:text-[#1749D8]">About Plivex</Link>
                <Link to="/pricing" className="rounded-lg bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-blue-50 hover:text-[#1749D8]">Plans &amp; Pricing</Link>
                <Link to="/contact-us" className="rounded-lg bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-blue-50 hover:text-[#1749D8]">Contact &amp; Support</Link>
                <Link to="/privacy-policy" className="rounded-lg bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-blue-50 hover:text-[#1749D8]">Privacy Policy</Link>
                <Link to="/terms-and-conditions" className="rounded-lg bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-blue-50 hover:text-[#1749D8]">Terms &amp; Conditions</Link>
                <Link to="/refund-and-cancellation" className="rounded-lg bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-blue-50 hover:text-[#1749D8]">Refund &amp; Cancellation</Link>
              </div>
            </div>
          </div>
          <div className="mt-6 border-t border-slate-200 pt-4 text-sm text-slate-500">© {new Date().getFullYear()} Plivex. All rights reserved.</div>
        </footer>
      </main>

      {authAction !== null && <AuthModal open actionLabel={authAction} onClose={() => setAuthAction(null)} />}
    </div>
  );
}
