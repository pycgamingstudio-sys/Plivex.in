import { countries, topics } from "@/components/landing/guides.mjs";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { useState } from "react";
import { Link } from "react-router-dom";
import { FileText, Package, Users, FileCheck2, Settings, TrendingUp, CheckCircle2, Clock, Sparkles, LogIn, Boxes } from "lucide-react";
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

const DEMO_INVOICES = [
  { id: 1, number: "INV-2026-0141", client: "Sample customer 01", amount: "48,700.00", status: "Paid" },
  { id: 2, number: "INV-2026-0142", client: "Sample customer 02", amount: "23,940.00", status: "Pending" },
  { id: 3, number: "INV-2026-0143", client: "Sample customer 03", amount: "112,250.00", status: "Paid" },
  { id: 4, number: "INV-2026-0144", client: "Sample customer 04", amount: "9,440.00", status: "Pending" },
];

const TREND = [
  { day: "Mon", sales: 12400 },
  { day: "Tue", sales: 18900 },
  { day: "Wed", sales: 9200 },
  { day: "Thu", sales: 22600 },
  { day: "Fri", sales: 17450 },
  { day: "Sat", sales: 28100 },
  { day: "Sun", sales: 15800 },
];

const ACTIONS = [
  { id: "create-invoice", label: "Create Invoice", desc: "Country-aware, print-perfect invoices in under a minute.", icon: FileText, gradient: "bg-gradient-to-br from-[#DBEAFE] to-[#93C5FD]" },
  { id: "add-stock", label: "Add Stock", desc: "Inventory auto-deducts on every bill you raise.", icon: Package, gradient: "bg-gradient-to-br from-[#FEE2E2] to-[#FECACA]" },
  { id: "open-crm", label: "Open CRM", desc: "Client directory and lead pipeline in one place.", icon: Users, gradient: "bg-gradient-to-br from-[#FAE8FF] to-[#F5D0FE]" },
  { id: "export-gst", label: "Tax reports", desc: "Country-specific tax and business reports.", icon: FileCheck2, gradient: "bg-gradient-to-br from-[#DBEAFE] to-[#BFDBFE]" },
  { id: "settings", label: "Open Settings", desc: "Workspace defaults, team roles and branding.", icon: Settings, gradient: "bg-gradient-to-br from-[#FEF3C7] to-[#FDE68A]" },
];

function DemoCard({ icon: Icon, label, value, sub, gradient }) {
  return (
    <div className={`plivex-hover-lift min-w-0 rounded-2xl bg-gradient-to-br ${gradient} p-4 text-white shadow-sm ring-1 ring-black/[.035]`}>
      <div className="flex items-center justify-between gap-2"><span className="text-[10px] font-bold uppercase tracking-[0.12em] text-white/85">{label}</span><Icon className="h-4 w-4 text-white/85" /></div>
      <p className="mt-2 break-words text-[clamp(1.1rem,2vw,1.4rem)] font-bold leading-tight tracking-[-0.035em]">{value}</p>
      <p className="mt-1.5 break-words text-[10px] leading-relaxed text-white/85 sm:text-[11px]">{sub}</p>
    </div>
  );
}

export default function GuestDashboard() {
  const [authAction, setAuthAction] = useState(null);

  const requireAuth = (action) => {
    try { sessionStorage.setItem("plivex:pendingAction", action.id); } catch { /* ignore */ }
    setAuthAction(action.label);
  };

  return (
    <div className="min-h-screen bg-[linear-gradient(180deg,#f8fbff_0%,#f2f7ff_42%,#f8fafc_100%)] text-slate-900">
      <header className="sticky top-0 z-30 border-b border-[#E5E7EB] bg-white/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Logo className="h-9 w-9" rounded="rounded-xl" />
            <div className="min-w-0"><p className="text-[15px] font-bold tracking-[-0.03em]">Plivex</p><p className="hidden text-[10px] text-slate-400 sm:block">Smart Invoicing &amp; Business OS</p></div>
          </div>
          <nav aria-label="Main navigation" className="hidden items-center gap-4 lg:flex">
            <Link to="/features" className="text-sm font-semibold text-slate-600 hover:text-[#1749D8]">Features</Link>
            <a href="/blog/" className="text-sm font-semibold text-slate-600 hover:text-blue-700">Guides</a>
            <Link to="/about" className="text-sm font-semibold text-slate-600 hover:text-[#1749D8]">About</Link>
            <Link to="/pricing" className="text-sm font-semibold text-slate-600 hover:text-[#1749D8]">Pricing</Link>
            <Link to="/contact-us" className="text-sm font-semibold text-slate-600 hover:text-[#1749D8]">Contact</Link>
          </nav>
          <div className="flex items-center gap-2">
            <LanguageSwitcher className="hidden sm:inline-flex" showHindi />
            <button onClick={() => setAuthAction("")} className="rounded-xl border border-[#E5E7EB] px-3 py-2 text-[12px] font-bold text-slate-700 hover:bg-slate-50">Sign in</button>
            <Link to="/register" className="rounded-xl bg-[#1749D8] px-3 py-2 text-[12px] font-bold text-white hover:bg-[#123BB0]">Get started</Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-7 px-3 pb-16 pt-5 sm:space-y-8 sm:px-4 sm:pt-8">
        <section className="fade-up overflow-hidden rounded-3xl border border-[#E8E7EF] bg-white text-slate-900 shadow-[0_16px_48px_rgba(23,73,216,.07)]">
          <div className="grid items-center gap-7 p-5 sm:p-9 lg:grid-cols-[1.08fr_.92fr] lg:gap-9 lg:p-12">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-blue-100 bg-blue-50 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-blue-700"><Sparkles className="h-3.5 w-3.5" />Nova AI for business owners</p>
              <h1 className="mt-4 max-w-[15ch] text-balance text-[clamp(2rem,5vw,3.35rem)] font-extrabold leading-[1.08] tracking-[-0.045em] text-slate-900">Ask Nova.<br/><span className="text-[#1749D8]">You decide.</span></h1>
              <p className="mt-4 max-w-xl text-[13px] leading-6 text-slate-600 sm:text-[15px]">Which customer still owes you money? Is there enough stock for the next order? Ask Nova AI about your Plivex records, check the details and decide what to do next.</p>
              <div className="mt-5 flex flex-wrap gap-3">
                <Link to="/register" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#1749D8] px-5 py-3 text-sm font-bold text-white shadow-[0_6px_16px_rgba(23,73,216,.18)] transition-all hover:-translate-y-0.5 hover:bg-[#123BB0]">Create your free account <span aria-hidden="true">→</span></Link>
                <a href="#features" className="inline-flex items-center rounded-xl border border-blue-200 px-5 py-3 text-sm font-bold text-blue-700 hover:bg-blue-50">Explore features</a>
              </div>
              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs font-medium text-slate-500"><span>✓ Free plan available</span><span>✓ No card required</span><span>✓ Hindi &amp; English</span></div>
            </div>
            <NovaPreview />
          </div>
        </section>
        <section className="rounded-3xl border border-blue-100 bg-white p-5 sm:p-9">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-2xl font-bold tracking-tight">How to run your day with Plivex</h2>
            <a className="text-sm font-bold text-blue-700" href="/blog/">All guides →</a>
          </div>
          <div className="my-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {topics.map(([id, label, heading]) => (
              <a key={id} href={`/blog/${id}/`} className="rounded-2xl border border-slate-200 p-4 transition hover:border-blue-400 hover:bg-blue-50 first:bg-blue-50">
                <span className="text-xs font-bold text-blue-700">{label} ↗</span>
                <span className="mt-2 block text-sm font-semibold">{heading}</span>
              </a>
            ))}
          </div>
          <h3 className="text-lg font-bold">Invoicing in seven countries</h3>
          <p className="mt-1 text-sm text-slate-600">Your workspace uses the country and regional settings you select when you create your account. Tax, payroll and automation tools vary by country and plan.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {countries.map(([name, code]) => <a key={code} href={`/blog/${code.toLowerCase()}/`} className="rounded-xl bg-slate-50 px-3 py-3 text-sm font-semibold hover:bg-blue-50">{name} <span className="text-xs text-blue-700">{code}</span></a>)}
          </div>
        </section>

        <div className="flex flex-wrap gap-2 lg:hidden" aria-label="Quick navigation">
          <a href="#features" className="rounded-full border border-[#E5E7EB] bg-white px-4 py-2 text-sm font-semibold text-slate-700">Features ↓</a>
          <a href="#about" className="rounded-full border border-[#E5E7EB] bg-white px-4 py-2 text-sm font-semibold text-slate-700">About Plivex ↓</a>
          <a href="#pricing" className="rounded-full border border-[#E5E7EB] bg-white px-4 py-2 text-sm font-semibold text-slate-700">Pricing ↓</a>
          <a href="#contact" className="rounded-full border border-[#E5E7EB] bg-white px-4 py-2 text-sm font-semibold text-slate-700">Contact ↓</a>
        </div>

        <div className="fade-up fade-up-delay-1 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <DemoCard icon={TrendingUp} label="Total Invoiced" value="194.3k" sub="42 invoices" gradient="from-[#1749D8] to-[#123BB0]" />
          <DemoCard icon={CheckCircle2} label="Paid" value="121.9k" sub="28 invoices" gradient="from-[#059669] to-[#10B981]" />
          <DemoCard icon={Clock} label="Pending" value="72.43k" sub="14 invoices" gradient="from-[#D97706] to-[#F59E0B]" />
          <DemoCard icon={Boxes} label="Stock Items" value="128" sub="6 low-stock alerts" gradient="from-[#2563EB] to-[#3B82F6]" />
        </div>

        <div className="fade-up fade-up-delay-2 grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between"><h3 className="text-[13px] font-bold text-slate-900">Sales this week (demo)</h3><span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">+18% ↑</span></div>
            <div className="mt-3 h-[180px]">
              <svg viewBox="0 0 600 180" className="h-full w-full" role="img" aria-label="Demo weekly sales trend, Monday through Sunday">
                <defs><linearGradient id="demoSales" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#1749D8" stopOpacity="0.28" /><stop offset="100%" stopColor="#1749D8" stopOpacity="0.02" /></linearGradient></defs>
                <g stroke="#E5E7EB" strokeDasharray="4 5"><path d="M48 24H584" /><path d="M48 60H584" /><path d="M48 96H584" /><path d="M48 132H584" /></g>
                <path d="M48 110 L137 78 L226 125 L315 58 L404 84 L493 28 L584 91 L584 145 L48 145 Z" fill="url(#demoSales)" />
                <path d="M48 110 L137 78 L226 125 L315 58 L404 84 L493 28 L584 91" fill="none" stroke="#1749D8" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                <g fill="#1749D8" stroke="#FFFFFF" strokeWidth="2"><circle cx="48" cy="110" r="4" /><circle cx="137" cy="78" r="4" /><circle cx="226" cy="125" r="4" /><circle cx="315" cy="58" r="4" /><circle cx="404" cy="84" r="4" /><circle cx="493" cy="28" r="4" /><circle cx="584" cy="91" r="4" /></g>
                <g fill="#94A3B8" fontSize="11" textAnchor="middle"><text x="48" y="168">Mon</text><text x="137" y="168">Tue</text><text x="226" y="168">Wed</text><text x="315" y="168">Thu</text><text x="404" y="168">Fri</text><text x="493" y="168">Sat</text><text x="584" y="168">Sun</text></g>
              </svg>
            </div>
          </div>
          <div className="overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] px-4 py-3"><h3 className="text-[13px] font-bold text-slate-900">Recent invoices (demo)</h3><span className="text-[10px] font-semibold text-slate-400">Sample data</span></div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-left text-[12px]">
                <thead><tr className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-400"><th className="px-4 py-2.5">Client</th><th className="px-4 py-2.5">Number</th><th className="px-4 py-2.5 text-right">Amount</th><th className="px-4 py-2.5">Status</th></tr></thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {DEMO_INVOICES.map((it) => (
                    <tr key={it.id}>
                      <td className="px-4 py-3 font-bold text-slate-900">{it.client}</td>
                      <td className="px-4 py-3 font-mono-ui text-slate-500">{it.number}</td>
                      <td className="px-4 py-3 text-right font-bold text-slate-900">{it.amount}</td>
                      <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${it.status === "Paid" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>{it.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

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