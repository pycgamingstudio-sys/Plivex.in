import ModuleSummaries from "@/components/dashboard/ModuleSummaries";
import { useModuleDirectory } from "@/lib/useModuleDirectory";
import { byModule } from "@/lib/moduleRegistry";
import WorkspaceHeader, { GroupLinks } from "@/components/workspace/WorkspaceHeader";
import MobileWorkspaceNav from "@/components/MobileWorkspaceNav";
import "@/components/dashboard/dashboard-review.css";
import PlanFeatureIcon from "@/components/PlanFeatureIcon";
import { lazy, useState, useEffect, useRef } from "react";
import { useLocation, useNavigate, NavLink } from "react-router-dom";
import { LayoutDashboard, Receipt, ShoppingCart, BarChart3, Users, UsersRound, Package, Boxes, Sparkles, Zap, RefreshCw, FileText, ScrollText, Lock, BookOpen } from "lucide-react";
import DashboardTab from "@/components/dashboard/DashboardTab";
import Logo from "@/components/Logo";
import SalesTab from "@/components/dashboard/SalesTab";
import PurchaseTab from "@/components/dashboard/PurchaseTab";
import ReportsTab from "@/components/dashboard/ReportsTab";
import BooksTab from "@/components/dashboard/BooksTab";
import CrmTab from "@/components/dashboard/CrmTab";
import StockTab from "@/components/dashboard/StockTab";
import IndiaPart4Tab from "@/components/dashboard/IndiaPart4Tab";
import ChatWidget from "@/components/dashboard/ChatWidget";
import ReconciliationTab from "@/components/dashboard/ReconciliationTab";
import WelcomePopup from "@/components/WelcomePopup";
import { seedDashboard } from "@/lib/dashboardData";
import { navItems, MORE_NAV_ITEMS, HIDDEN_FROM_SIDEBAR } from "@/lib/nav";
import { usePaywall } from "@/lib/paywall";
import { useAuth } from "@/lib/AuthContext";
import { useRole, canAccessTab } from "@/lib/roles";
import AccountProfileModal from "@/components/AccountProfileModal";
import PresenceBeacon from "@/components/PresenceBeacon";
import { processDueReminders } from "@/lib/reminders";
import { useWorkspaceFeatures } from "@/lib/workspaceFeatures";

const TeamManagement = lazy(() => import("./TeamManagement"));

const TABS = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "sales", label: "Sales", icon: Receipt },
  { id: "purchase", label: "Purchase", icon: ShoppingCart },
  { id: "books", label: "Books", icon: BookOpen },
  { id: "ai", label: "AI", icon: Sparkles },
  { id: "reports", label: "Reports", icon: BarChart3 },
  { id: "crm", label: "Client CRM", icon: Users },
  { id: "stock", label: "Stock", icon: Package },
  { id: "team", label: "Team", icon: UsersRound, planFeature: "team_management" },
  { id: "warehouses", label: "Warehouse", icon: Boxes },
  { id: "reconciliation", label: "Reconcile", icon: RefreshCw },
];

export default function Dashboard({ initialTab, initialSub, initialIntent, workspacePage, workspaceTitle }) {
  const { key: routeKey, state: routeState, pathname } = useLocation();
  const moduleId = routeState?.moduleId;
  const selectedModule = byModule[moduleId];
  useEffect(() => {
    if (!["orders","challans","notes","tds","einvoice","eway","claims","policies","payroll","email"].includes(moduleId)) return;
    const focus = () => {
      const node = document.getElementById("module-" + moduleId);
      if (!node) return false;
      node.focus({ preventScroll: true });
      node.scrollIntoView({ block: "start" });
      return true;
    };
    if (focus()) return;
    const observer = new MutationObserver(() => { if (focus()) observer.disconnect(); });
    observer.observe(document.body, { childList: true, subtree: true });
    const timer = window.setTimeout(() => observer.disconnect(), 3500);
    return () => { observer.disconnect(); window.clearTimeout(timer); };
  }, [moduleId, routeKey]);
  const [tab, setTab] = useState(initialTab || "dashboard");
  const currentLabel = selectedModule?.route === pathname && (workspacePage || initialTab === tab)
    ? selectedModule.label : null;
  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab, routeKey]);
  const [isDark, setIsDark] = useState(() => { try { return localStorage.getItem("plivex-main-workspace-theme") === "dark"; } catch { return false; } });
  const [intent, setIntent] = useState(initialIntent || null);
  useEffect(() => { setIntent(initialIntent || null); }, [initialIntent, routeKey]);
  const [accountOpen, setAccountOpen] = useState(false);
  const dashboardMainRef = useRef(null);
  useEffect(() => {
    try { localStorage.setItem("plivex-main-workspace-theme", isDark ? "dark" : "light"); } catch { /* preference storage is optional */ }
    document.documentElement.dataset.plivexTheme = isDark ? "dark" : "light";
  }, [isDark]);
  const navigate = useNavigate();
  const { isPremium, openPaywall, planName, plan, planLoading, canAccess } = usePaywall();
  const { user } = useAuth();
  const { features: workspaceFeatures, ready: workspaceFeaturesReady } = useWorkspaceFeatures(user?.workspace_id);
  const directory = useModuleDirectory(workspaceFeaturesReady ? workspaceFeatures : null);
  const { role, isAccountant, canAccessRoute } = useRole();
  useEffect(() => {
    seedDashboard();
    // Best-effort daily reminder sweep — true server-side cron requires scheduled workflows on a paid plan.
    processDueReminders();
    const sweep = setInterval(processDueReminders, 30 * 60 * 1000);
    return () => clearInterval(sweep);
  }, []);
  const go = (t, i = null) => {
    if (workspacePage) {
      navigate("/dashboard", { state: { initialTab: t, initialIntent: i } });
      return;
    }
    setTab(t); setIntent(i); dashboardMainRef.current?.scrollTo({ top: 0, behavior: "auto" });
  };
  const createInvoice = () => navigate("/invoice-builder", { state: { newInvoice: true } });
  const consume = () => setIntent(null);
  const visibleTabs = TABS.filter((t) => {
    if (t.id === "team" && user?.workspace_id && !canAccessRoute("/team-management")) return true;
    if (!canAccessTab(role, t.id)) return false;
    if (t.id === "stock") return user?.workspace_type === "business" || workspaceFeatures.includes("stock");
    if (t.id === "team") return user?.workspace_type === "business" || workspaceFeatures.includes("team");
    if (t.id === "warehouses") return workspaceFeatures.includes("inventoryWorkspace");
    if (t.id === "purchase" || t.id === "reconciliation") return workspaceFeatures.includes("expenses");
    if (t.id === "reports") return workspaceFeatures.includes("reports");
    if (t.id === "crm") return workspaceFeatures.includes("crm") || workspaceFeatures.includes("leads");
    return true;
  });
  const active = visibleTabs.find((t) => t.id === tab) || visibleTabs[0] || TABS[0];
  const preferredMobileTabIds = ["dashboard", "sales", "books", "ai", "reports"];
  const mobilePrimaryTabs = [
    ...visibleTabs.filter((item) => preferredMobileTabIds.includes(item.id)).sort((a, b) => preferredMobileTabIds.indexOf(a.id) - preferredMobileTabIds.indexOf(b.id)),
    ...visibleTabs.filter((item) => !preferredMobileTabIds.includes(item.id)),
  ].slice(0, 5);
  useEffect(() => {
    if (!workspaceFeaturesReady) return;
    if (!visibleTabs.some((item) => item.id === tab)) setTab("dashboard");
  }, [visibleTabs, tab, workspaceFeaturesReady]);
  const featureRouteEnabled = (path) => {
    if (path === "/crm" || path === "/client-database") return workspaceFeatures.includes("crm") || workspaceFeatures.includes("leads");
    if (path === "/inventory-procurement") return workspaceFeatures.includes("inventoryWorkspace");
    if (["/usage-reports", "/tax-summary", "/account-activity"].includes(path)) return workspaceFeatures.includes("reports");
    if (path === "/payment-logs") return workspaceFeatures.includes("expenses");
    if (path === "/team-management") return user?.workspace_type === "business" || workspaceFeatures.includes("team");
    if (path === "/templates" || path === "/service-catalog") return workspaceFeatures.includes("quotations");
    return true;
  };
  // Keep secondary destinations exclusively in More. Tax summary remains a Workspace destination.
  const pages = navItems.filter((i) =>
    i.to !== "/" &&
    !["/crm", "/inventory-procurement"].includes(i.to) &&
    featureRouteEnabled(i.to) &&
    (!HIDDEN_FROM_SIDEBAR.includes(i.to) || i.to === "/tax-summary") &&
    (!i.roles || i.roles.includes(role))
  );
  const morePages = MORE_NAV_ITEMS.filter((i) =>
    featureRouteEnabled(i.to) && (!i.roles || i.roles.includes(role))
  );
  const teamUnlocked = canAccess("team_management");
  
  // Keep desktop navigation and dashboard content in independent, observable scroll containers.
  // A regression emits a structured browser event and a console error with actionable measurements.
  useEffect(() => {
    const inspectLayout = () => {
      if (window.innerWidth < 768) return;
      const root = document.querySelector('[data-testid="dashboard-layout"]');
      const sidebar = document.querySelector('[data-testid="dashboard-sidebar"]');
      const main = document.querySelector('[data-testid="dashboard-main"]');
      if (!root || !sidebar || !main) return;
      const sidebarStyle = window.getComputedStyle(sidebar);
      const mainStyle = window.getComputedStyle(main);
      const issues = [];
      if (sidebarStyle.position === "fixed") issues.push("sidebar-position-fixed");
      if (!["auto", "scroll"].includes(sidebarStyle.overflowY)) issues.push("sidebar-overflow-disabled");
      if (!["auto", "scroll"].includes(mainStyle.overflowY)) issues.push("dashboard-overflow-disabled");
      if (document.scrollingElement?.scrollTop > 1) issues.push("document-is-scrolling");
      if (root.clientHeight + 1 < window.innerHeight) issues.push("dashboard-shell-shorter-than-viewport");
      if (issues.length) {
        const detail = {
          issues,
          documentScrollTop: document.scrollingElement?.scrollTop || 0,
          sidebarPosition: sidebarStyle.position,
          sidebarOverflowY: sidebarStyle.overflowY,
          dashboardOverflowY: mainStyle.overflowY,
          shellHeight: root.clientHeight,
          viewportHeight: window.innerHeight,
        };
        console.error("[Plivex][Dashboard sidebar layout] Layout contract failed.", detail);
        window.dispatchEvent(new CustomEvent("plivex:dashboard-layout-warning", { detail }));
      }
    };
    inspectLayout();
    window.addEventListener("resize", inspectLayout);
    window.addEventListener("scroll", inspectLayout, true);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(inspectLayout);
    ["[data-testid=dashboard-layout]", "[data-testid=dashboard-sidebar]", "[data-testid=dashboard-main]"]
      .map((selector) => document.querySelector(selector))
      .filter(Boolean)
      .forEach((element) => observer?.observe(element));
    return () => {
      window.removeEventListener("resize", inspectLayout);
      window.removeEventListener("scroll", inspectLayout, true);
      observer?.disconnect();
    };
  }, []);



  return (
    <div data-testid="dashboard-layout" className={`plivex-dashboard flex h-[100dvh] min-h-0 w-full flex-col overflow-hidden bg-slate-50 text-slate-900 md:flex-row ${isDark ? "dark" : ""}`} data-theme={isDark ? "dark" : "light"}>
      <aside data-testid="dashboard-sidebar" aria-label="Workspace sidebar" className="plivex-review-sidebar relative z-30 hidden h-full min-h-0 w-64 shrink-0 flex-col overflow-y-auto overscroll-y-contain border-r border-[#E5E7EB] bg-white md:flex">
        <div className="flex items-center gap-2.5 px-5 py-6">
          <Logo className="h-9 w-9" />
          <div><p className="text-[16px] font-bold tracking-[-0.03em]">Plivex</p><p className="text-[10px] text-slate-400">Enterprise billing</p></div>
        </div>
        <div className="px-3">
          <MobileWorkspaceNav desktop role={role} />
          <GroupLinks features={workspaceFeaturesReady ? workspaceFeatures : null} />
        </div>
        <details className="mt-3 px-3">
          <summary className="cursor-pointer py-2 text-sm font-semibold">Workspace shortcuts</summary>
        <nav className="mt-2 space-y-1">
          {visibleTabs.map((t) => (
            <button key={t.id} onClick={() => go(t.id)} className={`relative flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-[13px] font-semibold transition-colors ${tab === t.id ? "bg-[#123BB0] text-white" : "text-slate-600 hover:bg-slate-100"}`}><t.icon className="h-4 w-4" />{t.label}{t.planFeature && <PlanFeatureIcon feature={t.planFeature} />}</button>
          ))}
        </nav>
        </details>
        <div className="mt-4 px-3">
          <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Workspace</p>
          <div className="mt-2 space-y-0.5 pr-1">
            {pages.map((p) => {
              const locked = p.pro && !teamUnlocked;
              if (locked) {
                return (
                  <button key={p.to} onClick={openPaywall} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-[12px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"><p.icon className="h-3.5 w-3.5" />{p.label}<span className="ml-auto rounded-full bg-amber-400 px-1.5 py-0.5 text-[9px] font-bold text-amber-900">PRO</span></button>
                );
              }
              return (
                <NavLink key={p.to} to={p.to} className="flex items-center gap-3 rounded-lg px-3 py-2 text-[12px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"><p.icon className="h-3.5 w-3.5" />{p.label}</NavLink>
              );
            })}
          </div>
          <div className="mt-4 border-t border-[#E5E7EB] pt-3">
            <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Shortcuts</p>
            <div className="mt-2 space-y-0.5">
              {morePages.map((p) => (
                <NavLink key={p.to} to={p.to} className="flex items-center gap-3 rounded-lg px-3 py-2 text-[12px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900">
                  <p.icon className="h-3.5 w-3.5" />{p.label}
                </NavLink>
              ))}
            </div>
          </div>
          <div className="mt-3 border-t border-[#E5E7EB] pt-2">
            <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Legal</p>
            <div className="mt-1.5 space-y-0.5">
              <NavLink to="/privacy-policy" className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-[12px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"><FileText className="h-3.5 w-3.5" />Privacy Policy</NavLink>
              <NavLink to="/terms-of-service" className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-[12px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"><ScrollText className="h-3.5 w-3.5" />Terms &amp; Conditions</NavLink>
              <NavLink to="/cancellation-and-refund" className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-[12px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"><Receipt className="h-3.5 w-3.5" />Refund Policy</NavLink>
            </div>
          </div>
        </div>
        <div className="mt-auto border-t border-[#E5E7EB] p-3">
          <button onClick={() => setAccountOpen(true)} className="mb-3 flex w-full items-center gap-2.5 rounded-xl border border-[#E5E7EB] px-2.5 py-2 text-left hover:bg-slate-50">
            {user?.profilePicture ? <img src={user.profilePicture} alt="avatar" className="h-8 w-8 rounded-full object-cover" /> : <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#123BB0] text-[12px] font-bold text-white">{(user?.full_name || user?.email || "U").charAt(0).toUpperCase()}</div>}
            <div className="min-w-0 flex-1"><p className="truncate text-[12px] font-bold text-slate-900">{user?.full_name || "Account"}</p><p className="truncate text-[10px] text-slate-400">{user?.email || "View profile"}</p></div>
          </button>
          {isPremium ? (
            <div className="mb-3 flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2.5 text-[12px] font-bold text-emerald-700"><Sparkles className="h-4 w-4" />{planName} plan active</div>
          ) : (
            <button onClick={openPaywall} className="mb-3 flex w-full items-center justify-between rounded-xl bg-primary px-3 py-2.5 text-[12px] font-bold text-white transition-opacity hover:opacity-95">
              <span className="flex items-center gap-2"><Zap className="h-4 w-4" />Get Premium</span>
            </button>
          )}
          {!isAccountant && <button onClick={createInvoice} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#123BB0] py-2.5 text-[12px] font-bold text-white hover:bg-[#0D2D8B]">+ New Invoice</button>}
          <div className="mt-4 border-t border-[#E5E7EB] pt-3">
            <a href="mailto:support@plivex.in" className="block truncate text-[10px] font-semibold text-slate-500 hover:text-[#123BB0]">support@plivex.in</a>
          </div>
        </div>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col md:h-full">
        <div className="shrink-0"><WorkspaceHeader asHeading={!workspacePage} title={currentLabel || workspaceTitle || (tab === "dashboard" ? "Home" : active.label)}
          features={workspaceFeaturesReady ? workspaceFeatures : null} isDark={isDark} setIsDark={setIsDark} onCreate={go} /></div>
        <main ref={dashboardMainRef} data-testid="dashboard-main" className="plivex-dashboard-main min-h-0 flex-1 overflow-y-auto overscroll-y-contain p-4 sm:p-6 !pb-[calc(9rem+env(safe-area-inset-bottom))] md:!pb-24">
          {workspacePage ? <><ModuleSummaries key={user?.workspace_id} items={directory.items} ready={directory.ready} />{pathname === "/workspace/reminders" && <nav aria-label="Reminder destinations" className="my-4 flex flex-wrap gap-4 text-sm font-semibold text-primary"><NavLink to="/invoice-history?view=reminders">Reminder history by invoice</NavLink><NavLink to="/settings" state={{ moduleId: "email" }}>Auto-reminder settings</NavLink></nav>}{workspacePage}</> : <>
          {tab === "dashboard" && <DashboardTab onNavigate={go} onCreateInvoice={createInvoice} role={role} teamUnlocked={teamUnlocked} />}
          {tab === "sales" && <SalesTab intent={intent} initialSub={initialSub} onConsumeIntent={consume} />}
          {tab === "purchase" && <PurchaseTab intent={intent} onConsumeIntent={consume} />}
          {tab === "books" && <BooksTab />}
          {tab === "ai" && <section className="mx-auto max-w-3xl rounded-2xl border border-violet-100 bg-white p-6 shadow-sm"><div className="flex items-center gap-2 text-lg font-bold text-slate-900"><Sparkles className="h-5 w-5 text-violet-700" />Plivex AI assistant</div><p className="mt-2 text-sm leading-6 text-slate-600">Ask business questions in Hindi or English, or use the assistant to review documents and workspace information.</p><NavLink to="/nova" className="mt-4 inline-flex rounded-xl bg-violet-700 px-4 py-2 text-sm font-semibold text-white">Open Plivex Nova</NavLink></section>}
          {tab === "reports" && <ReportsTab />}
          {tab === "crm" && <CrmTab initialSub={initialSub} intent={intent} onConsumeIntent={consume} />}
          {tab === "stock" && <StockTab />}
          {tab === "warehouses" && <IndiaPart4Tab user={user} initialSub={initialSub} />}
          {tab === "team" && !canAccessRoute("/team-management") && <section className="rounded-2xl border border-blue-100 bg-blue-50 p-4">
            <h2 className="font-semibold">Team</h2>
            <NavLink to="/workspace/hr" className="mt-2 inline-flex min-h-11 items-center rounded-xl bg-[#123BB0] px-3 text-sm font-semibold text-white">HR &amp; Payroll</NavLink>
          </section>}
          {tab === "team" && canAccessRoute("/team-management") && (teamUnlocked ? <TeamManagement /> : <div className="mx-auto max-w-lg rounded-2xl border border-[#E5E7EB] bg-white p-8 text-center shadow-sm"><Lock className="mx-auto h-8 w-8 text-[#6D28D9]" /><h2 className="mt-3 text-lg font-bold">Team management is a Pro feature</h2><p className="mt-2 text-sm text-slate-500">Upgrade to Pro to add and manage workspace members.</p><NavLink to="/workspace/hr" className="mt-3 block text-sm font-semibold text-[#123BB0] underline">HR &amp; Payroll</NavLink><button onClick={openPaywall} className="mt-5 rounded-xl bg-[#6D28D9] px-5 py-2.5 text-sm font-bold text-white">Upgrade to Pro</button></div>)}
          {tab === "reconciliation" && <ReconciliationTab />}
          </>}
        </main>
      </div>

      <nav aria-label="Primary workspace navigation" className="plivex-bottom-nav plivex-review-mobile-menu fixed inset-x-0 bottom-0 z-30 flex justify-around border-t border-[#E5E7EB] bg-white md:hidden">
        {mobilePrimaryTabs.map((t) => (
          <button key={t.id} onClick={() => go(t.id)} aria-current={tab === t.id ? "page" : undefined} className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 py-2.5 text-[10px] font-semibold transition-colors ${tab === t.id ? "text-[#123BB0]" : "text-slate-400"}`}><t.icon className="h-5 w-5" /><span className="max-w-full truncate">{t.label}</span></button>
        ))}
      </nav>

      {accountOpen && <AccountProfileModal onClose={() => setAccountOpen(false)} />}
      <PresenceBeacon />
      <WelcomePopup userId={user?.id} planName={planName} plan={plan} planLoading={planLoading} />
      <ChatWidget />

    </div>
  );
}