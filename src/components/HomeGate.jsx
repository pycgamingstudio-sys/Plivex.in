import { useEffect, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { LayoutDashboard, ReceiptText, UsersRound, Package, ShieldCheck } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { APP_EDITION, isUnifiedBuild } from "@/api/backendClient";
import { useWorkspaceFeatures } from "@/lib/workspaceFeatures";
import PlivexLoadingScreen from "@/components/PlivexLoadingScreen";
import { lazy } from "react";
const Dashboard = lazy(() => import("@/pages/Dashboard"));
const GuestDashboard = lazy(() => import("@/pages/GuestDashboard"));
import TrialGate from "@/components/TrialGate";

// Public landing gate: guests land on the demo dashboard without any account;
// authenticated users land on their real workspace. Pending guest intents
// (stored before sign-in) are resumed automatically.
export default function HomeGate({ initialTab: routeInitialTab }) {
  const { isAuthenticated, isLoadingAuth, isLoadingPublicSettings, user } = useAuth();
  const location = useLocation();
  const { features: workspaceFeatures } = useWorkspaceFeatures(user?.workspace_id);
  const [pending, setPending] = useState(null);

  useEffect(() => {
    if (isAuthenticated) {
      try {
        const p = sessionStorage.getItem("plivex:pendingAction");
        if (p) { sessionStorage.removeItem("plivex:pendingAction"); setPending(p); }
      } catch { /* ignore */ }
    }
  }, [isAuthenticated]);

  if (isLoadingPublicSettings || isLoadingAuth) {
    return <PlivexLoadingScreen />;
  }

  if (!isAuthenticated) return <GuestDashboard />;

  // The former standalone Global Workspace product is retired. Only its
  // non-unified legacy edition build sees this notice; unified Main Workspace
  // country workspaces (including non-India countries) are not affected.
  const isRetiredStandaloneGlobalBuild = !isUnifiedBuild && APP_EDITION === "global";
  if (isRetiredStandaloneGlobalBuild) return <RetiredStandaloneGlobalWorkspaceNotice />;

  if (pending === "create-invoice") return <Navigate to="/invoice-builder" replace />;
  if (pending === "settings") return <Navigate to="/settings" replace />;
  // The workspace dashboard is an internal screen, so it sits behind the same
  // Apply the same plan-limit recovery banner as other internal routes; expired subscriptions fall back to Free.
  const routeState = location.state && typeof location.state === "object" ? location.state : {};
  const dashboard = pending === "add-stock" ? <Dashboard initialTab="stock" />
    : pending === "open-crm" ? <Dashboard initialTab="crm" />
      : pending === "export-gst" ? <Dashboard initialTab="sales" />
        : <Dashboard
            initialTab={routeInitialTab || (typeof routeState.initialTab === "string" ? routeState.initialTab : undefined)}
            initialSub={typeof routeState.initialSub === "string" ? routeState.initialSub : undefined}
            initialIntent={typeof routeState.initialIntent === "string" ? routeState.initialIntent : undefined}
          />;
  const mobileItems = [
    { to: "/workspace/dashboard", label: "Home", Icon: LayoutDashboard, active: ["/", "/dashboard", "/workspace/dashboard"].includes(location.pathname) },
    { to: "/workspace/sales", label: "Sales", Icon: ReceiptText, active: location.pathname === "/workspace/sales" },
    { to: "/workspace/crm", label: "CRM", Icon: UsersRound, active: location.pathname === "/workspace/crm" },
    { to: "/workspace/stock", label: "Stock", Icon: Package, active: location.pathname === "/workspace/stock" },
    { to: "/platform", label: "Business Tools", Icon: ShieldCheck, active: location.pathname.startsWith("/platform") },
  ];
  const visibleMobileItems = mobileItems.filter((item) => {
    if (item.to === "/platform") return ["admin", "manager"].includes(user?.role);
    if (item.to === "/workspace/crm") return workspaceFeatures.includes("crm") || workspaceFeatures.includes("leads");
    if (item.to === "/workspace/stock") return user?.workspace_type === "business" || workspaceFeatures.includes("stock");
    return true;
  });
  return <TrialGate><div className="plivex-route-shell">{dashboard}
    <style>{".plivex-route-shell .plivex-bottom-nav{display:none!important}"}</style>
    <nav aria-label="Main workspace navigation" className="fixed inset-x-0 bottom-0 z-[45] grid border-t border-slate-200 bg-white/95 shadow-[0_-8px_28px_rgba(24,24,40,.08)] backdrop-blur-xl md:hidden" style={{gridTemplateColumns:"repeat("+visibleMobileItems.length+", minmax(0, 1fr))",paddingBottom:"env(safe-area-inset-bottom, 0px)"}}>
      {visibleMobileItems.map(({to,label,Icon,active})=><Link key={to} to={to} aria-current={active?"page":undefined} className={"flex min-h-[62px] flex-col items-center justify-center gap-1 px-1 py-2 text-[10px] font-semibold transition-colors "+(active?"text-violet-700":"text-slate-500 hover:text-slate-900")}>
        <Icon className="h-5 w-5" strokeWidth={active?2.4:1.8}/><span className="max-w-full truncate">{label}</span>
      </Link>)}
    </nav>
  </div></TrialGate>;
}

function RetiredStandaloneGlobalWorkspaceNotice() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-5 py-12 text-slate-900">
      <section className="w-full max-w-xl rounded-3xl border border-slate-200 bg-white p-8 shadow-sm sm:p-10" aria-labelledby="retired-workspace-title">
        <div className="mb-6 inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-bold uppercase tracking-[0.14em] text-rose-700">
          Retired workspace
        </div>
        <h1 id="retired-workspace-title" className="text-2xl font-bold tracking-tight sm:text-3xl">
          This standalone Global Workspace is retired
        </h1>
        <p className="mt-4 text-sm leading-7 text-slate-600 sm:text-base">
          Plivex now operates through one unified Main Workspace for all supported countries. This legacy standalone interface is no longer available.
        </p>
        <p className="mt-3 text-sm leading-7 text-slate-600">
          Historical records and compatibility services are being preserved. This notice does not affect Global-country workspaces inside the current Main Workspace.
        </p>
      </section>
    </main>
  );
}
