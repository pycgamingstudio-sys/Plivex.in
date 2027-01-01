import { Toaster } from "@/components/ui/toaster"
import { BrandedDialogProvider } from "@/components/ui/branded-dialog"
import { useToast } from "@/components/ui/use-toast"
import { lazy, Suspense, useEffect } from "react"
import LanguagePrompt from "@/components/LanguagePrompt"
import PlivexLoadingScreen, { WorkspaceEntryMark } from "@/components/PlivexLoadingScreen"
import PlivexLogoLoader from "@/components/PlivexLogoLoader"
import AppErrorBoundary from "@/components/AppErrorBoundary"
import PlanFeatureIcon from "@/components/PlanFeatureIcon"
import { startTranslator } from "@/lib/i18n"
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Route, Routes, Navigate, Link, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import { isUnifiedBuild } from '@/api/backendClient';
import { useWorkspaceFeatures } from "@/lib/workspaceFeatures";
import ScrollToTop from './components/ScrollToTop';
import ProtectedRoute from '@/components/ProtectedRoute';
import RoleGuard from '@/components/RoleGuard';
import { PaywallProvider, usePaywall } from '@/lib/paywall';
import WorkspaceSection from "@/components/workspace/WorkspaceSection";
import AppLayout from './components/AppLayout';
import NovaFloatingButton from "@/components/NovaFloatingButton";
import WorkspaceTeamProvider from '@/components/team/WorkspaceTeamProvider';
import TrialGate from './components/TrialGate';
import { getPendingInviteCode } from "@/components/auth/workspaceInvite";
// Route-level lazy loading keeps the initial mobile bundle small.
const PageNotFound = lazy(() => import("./lib/PageNotFound"));
const UserNotRegisteredError = lazy(() => import("@/components/UserNotRegisteredError"));
const UnifiedWorkspaceOnboarding = lazy(() => import("@/components/global/UnifiedWorkspaceOnboarding"));
const Login = lazy(() => import("./pages/Login"));
const Register = lazy(() => import("./pages/Register"));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const Home = lazy(() => import("./pages/Home"));
const InvoiceHistory = lazy(() => import("./pages/InvoiceHistory"));
const InvoiceShareManagement = lazy(() => import("./pages/InvoiceShareManagement"));
const BusinessProfile = lazy(() => import("./pages/BusinessProfile"));
const UsageReports = lazy(() => import("./pages/UsageReports"));
const Settings = lazy(() => import("./pages/Settings"));
const QuickTemplates = lazy(() => import("./pages/QuickTemplates"));
const PaymentLogs = lazy(() => import("./pages/PaymentLogs"));
const IndiaSandbox = lazy(() => import("./components/workspace/IndiaSandbox"));
const TaxSummary = lazy(() => import("./pages/TaxSummary"));
const HelpCenter = lazy(() => import("./pages/HelpCenter"));
const AccountActivity = lazy(() => import("./pages/AccountActivity"));
const ServiceCatalog = lazy(() => import("./pages/ServiceCatalog"));
const TeamManagement = lazy(() => import("./pages/TeamManagement"));
const WorkspaceCRMPanel = lazy(() => import("@/components/workspace/WorkspaceCRMPanel"));
const IndiaPart4Tab = lazy(() => import("@/components/dashboard/IndiaPart4Tab"));
const ContactUs = lazy(() => import("./pages/ContactUs"));
const PrivacyPolicy = lazy(() => import("./pages/PrivacyPolicy"));
const TermsOfService = lazy(() => import("./pages/TermsOfService"));
const CancellationRefund = lazy(() => import("./pages/CancellationRefund"));
const HomeGate = lazy(() => import("./components/HomeGate"));
const AboutPage = lazy(() => import("./pages/PublicInfoPages").then((module) => ({ default: module.AboutPage })));
const FeaturesPage = lazy(() => import("./pages/PublicInfoPages").then((module) => ({ default: module.FeaturesPage })));
const PricingPage = lazy(() => import("./pages/PublicInfoPages").then((module) => ({ default: module.PricingPage })));
const PaymentResult = lazy(() => import("./pages/PaymentResult"));
const PublicInvoicePage = lazy(() => import("./pages/PublicInvoicePage"));
const SupplierPortalPage = lazy(() => import("./pages/SupplierPortalPage"));
const CustomerPortalPage = lazy(() => import("./pages/CustomerPortalPage"));
const PublicContractSignature = lazy(() => import("./pages/PublicContractSignature"));
const MarketingUnsubscribe = lazy(() => import("./pages/MarketingUnsubscribe"));
const PublicLeadForm = lazy(() => import("./pages/PublicLeadForm"));
const WorkspaceFinancialIntelligence = lazy(() => import("./components/workspace/WorkspaceFinancialIntelligence"));
const WorkspaceImport = lazy(() => import("./components/workspace/imports/WorkspaceImport"));
const WorkspaceHR = lazy(() => import("./components/workspace/WorkspaceHR"));
const WorkspacePeopleWork = lazy(() => import("./pages/WorkspacePeopleWork"));
const WorkspaceApprovals = lazy(() => import("./components/workspace/WorkspaceApprovals"));
const WorkspacePayroll = lazy(() => import("./components/workspace/WorkspaceHR").then((module) => ({ default: module.WorkspacePayroll })));
const WorkspaceCampaigns = lazy(() => import("./components/workspace/WorkspaceCampaigns"));
const WorkspacePipelines = lazy(() => import("./components/workspace/WorkspacePipelines"));
const WorkspaceContracts = lazy(() => import("./components/workspace/WorkspaceContracts"));
const WorkspaceSupport = lazy(() => import("./components/workspace/WorkspaceSupport"));
const WorkspaceTasks = lazy(() => import("./components/workspace/tasks/WorkspaceTasks"));
const WorkspaceEntityConsolidation = lazy(() => import("./components/workspace/WorkspaceEntityConsolidation"));
const DeveloperDocs = lazy(() => import("./pages/DeveloperDocs"));
const ReminderCentre = lazy(() => import("./components/invoice/ReminderCentre"));
const TeamMessages = lazy(() => import("./pages/TeamMessages"));
const WorkspaceApps = lazy(() => import("./pages/WorkspaceApps"));
const WorkspacePlatformPage = lazy(() => import("./pages/WorkspacePlatformPage"));
const NovaPage = lazy(() => import("./pages/NovaPage"));
const Controls = lazy(() => import("./pages/Controls"));
const PublicSignaturePage = lazy(() => import("./pages/PublicSignaturePage"));
const PublicSupplierOnboardingPage = lazy(() => import("./pages/PublicSupplierOnboardingPage"));

const AuthenticatedApp = () => {
  const { planLoading } = usePaywall();
  const { isLoadingAuth, isLoadingPublicSettings, slowWorkspaceStart, authError, navigateToLogin, isAuthenticated, user, logout } = useAuth();

  const { pathname } = useLocation();

  // Payment callbacks must remain visible even if the customer session expires during checkout.
  // Keep hooks unconditional so navigating to/from this public callback never changes hook order.
  if (pathname.startsWith("/unsubscribe/")) return <Routes><Route path="/unsubscribe/:token" element={<MarketingUnsubscribe />} /></Routes>;
  if (pathname.startsWith("/lead-form/")) {
    return <Routes><Route path="/lead-form/:token" element={<PublicLeadForm />} /></Routes>;
  }
  if (pathname.startsWith("/sign-contract/")) {
    return <Routes><Route path="/sign-contract/:token" element={<PublicContractSignature />} /></Routes>;
  }
  if (pathname === "/supplier-portal") {
    return <Routes><Route path="/supplier-portal" element={<SupplierPortalPage />} /></Routes>;
  }

  if (pathname === "/payment-result") {
    return <Routes><Route path="/payment-result" element={<PaymentResult />} /></Routes>;
  }

  // Keep the initial brand moment brief, then show a dashboard skeleton while auth resolves.
  if (isLoadingPublicSettings || isLoadingAuth) {
    if (slowWorkspaceStart) {
      return <main className="grid min-h-screen place-items-center bg-slate-50 p-5">
        <section className="w-full max-w-sm rounded-2xl border bg-white p-6 shadow-sm">
          <h1 className="text-lg font-semibold text-slate-900">Checking your session</h1>
          <p role="status" className="mt-2 text-sm text-slate-600">This is taking longer than usual. Your page will open automatically once connected.</p>
          <button type="button" className="mt-5 min-h-11 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground" onClick={() => window.location.reload()}>Reload this page</button>
        </section>
      </main>;
    }
    return <PlivexLoadingScreen />;
  }

  // Handle authentication errors
  if (authError) {
    if (authError.type === 'user_not_registered') {
      return <UserNotRegisteredError />;
    } else if (authError.type === 'auth_required' && !['/login', '/register', '/forgot-password', '/reset-password'].includes(pathname)) {
      // Keep Plivex's authentication pages accessible when a session expires.
      navigateToLogin();
      return null;
    }
  }

  // Customer accounts use a verified customer mapping and do not need workspace membership.
  if (pathname === "/customer-portal") {
    return <Routes><Route path="/customer-portal" element={<CustomerPortalPage />} /></Routes>;
  }

  // One shared post-auth onboarding provisions either regional workspace.
  if (isUnifiedBuild && isAuthenticated && user && (!user.workspace_id || !user.country_code || !user.workspace_type || Number(user.onboarding_version || 0) < 1) && (!getPendingInviteCode() || Boolean(user.workspace_id))) {
    const canProvisionWorkspace = !user.workspace_id || !user.role || user.role === "admin" || user.role === "user";
    if (canProvisionWorkspace) return <UnifiedWorkspaceOnboarding />;
    return (
      <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center gap-4 p-6 text-center">
        <div className="rounded-2xl border bg-card p-6 shadow-sm">
          <h1 className="text-lg font-bold">Workspace setup is pending</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">Workspace setup is incomplete. Contact your workspace owner for help. Your account and existing records remain preserved.</p>
          <button type="button" onClick={() => logout()} className="mt-5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Sign out</button>
        </div>
      </main>
    );
  }

  // All supported countries use the same Main Workspace routes. Country only selects regional settings.

  // Render the shared application routes
  const workspaceEntry = pathname === "/" || pathname === "/dashboard" || pathname.startsWith("/workspace/");
  return (
    <>
      {workspaceEntry && isAuthenticated && user?.workspace_id && (
        <WorkspaceEntryMark key={JSON.stringify([user.id,user.workspace_id])} pending={planLoading} />
      )}
      <Routes>
      <Route path="/sign-in" element={<Navigate to="/login" replace />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/privacy-policy" element={<PrivacyPolicy />} />
      <Route path="/terms-of-service" element={<TermsOfService />} />
      <Route path="/terms-and-conditions" element={<TermsOfService />} />
      <Route path="/cancellation-and-refund" element={<CancellationRefund />} />
      <Route path="/refund-and-cancellation" element={<CancellationRefund />} />
      <Route path="/contact-us" element={<ContactUs />} />
      <Route path="/about" element={<AboutPage />} />
      <Route path="/features" element={<FeaturesPage />} />
      <Route path="/pricing" element={<PricingPage />} />
      <Route path="/i/:token" element={<PublicInvoicePage />} />
      <Route path="/sign/:token" element={<PublicSignaturePage />} />
      <Route path="/supplier-onboarding/:token" element={<PublicSupplierOnboardingPage />} />
      <Route path="/" element={<HomeGate />} />
      <Route path="/dashboard" element={<HomeGate />} />
      <Route path="/workspace/dashboard" element={<HomeGate initialTab="dashboard" />} />
      <Route path="/workspace/sales" element={<HomeGate initialTab="sales" />} />
      <Route path="/workspace/books" element={<HomeGate initialTab="books" />} />
      <Route path="/workspace/ai" element={<HomeGate initialTab="ai" />} />
      <Route path="/workspace/more" element={<Navigate to="/workspace/apps" replace />} />
      <Route path="/workspace/reminders" element={<HomeGate workspaceTitle="Reminders" menuSection="sales" workspacePage={<ReminderCentre />} />} />
      <Route path="/workspace/brief" element={<HomeGate workspaceTitle="Owner brief" menuSection="apps" workspacePage={<h1 className="sr-only">Owner brief</h1>} />} />
      <Route path="/workspace/signals" element={<HomeGate workspaceTitle="Business Signals" menuSection="apps" workspacePage={<h1 className="sr-only">Business Signals</h1>} />} />
      <Route path="/workspace/apps" element={<HomeGate workspaceTitle="Apps" menuSection="apps" workspacePage={<WorkspaceApps />} />} />
      <Route path="/workspace/purchase" element={<HomeGate initialTab="purchase" />} />
      <Route path="/workspace/reports" element={<HomeGate initialTab="reports" />} />
      <Route path="/workspace/crm" element={<HomeGate initialTab="crm" />} />
      <Route path="/workspace/stock" element={<HomeGate initialTab="stock" />} />
      <Route path="/workspace/warehouses" element={<HomeGate initialTab="warehouses" />} />
      <Route path="/workspace/reconciliation" element={<Navigate to="/platform/finance/bank-accounting" replace />} />
      <Route element={<ProtectedRoute unauthenticatedElement={<Navigate to="/" replace />} />}>
        <Route element={<AppLayout />}>
          <Route path="/controls" element={<Controls />} />
        </Route>
        <Route element={<TrialGate />}>
          <Route element={<RoleGuard />}>
            <Route path="/workspace/messages" element={<WorkspaceSection title="Messages"><TeamMessages /></WorkspaceSection>} />
            <Route path="/workspace/tasks" element={<HomeGate workspacePage={<WorkspaceTasks />} workspaceTitle="Projects & Tasks" menuSection="home" />} />
            <Route path="/workspace/people-work" element={<WorkspaceSection title="People & Work"><WorkspacePeopleWork /></WorkspaceSection>} />
            <Route path="/workspace/approvals" element={<WorkspaceSection title="Approvals"><WorkspaceApprovals /></WorkspaceSection>} />
            <Route path="/workspace/financial-intelligence" element={<WorkspaceSection title="Financial Intelligence"><WorkspaceFinancialIntelligence /></WorkspaceSection>} />
            <Route path="/workspace/financial-intelligence/entities" element={<WorkspaceSection title="Entity consolidation"><WorkspaceEntityConsolidation /></WorkspaceSection>} />
            <Route path="/workspace/import" element={<WorkspaceSection title="Data Import"><WorkspaceImport /></WorkspaceSection>} />
            <Route path="/workspace/hr" element={<WorkspaceSection title="Human Resources" tab="team"><WorkspaceHR /></WorkspaceSection>} />
            <Route path="/workspace/payroll" element={<WorkspaceSection title="Payroll" tab="team"><WorkspacePayroll /></WorkspaceSection>} />
            <Route path="/workspace/campaigns" element={<WorkspaceSection title="Campaigns" tab="crm"><WorkspaceCampaigns /></WorkspaceSection>} />
            <Route path="/workspace/pipelines" element={<WorkspaceSection title="Pipelines" tab="crm"><WorkspacePipelines /></WorkspaceSection>} />
            <Route path="/workspace/contracts" element={<WorkspaceSection title="Contracts" tab="sales"><WorkspaceContracts /></WorkspaceSection>} />
            <Route path="/workspace/support" element={<WorkspaceSection title="Tickets" tab="crm"><WorkspaceSupport /></WorkspaceSection>} />
            <Route path="/developers" element={<WorkspaceSection title="Developer Docs"><DeveloperDocs /></WorkspaceSection>} />
            <Route path="/settings" element={<HomeGate workspaceTitle="Settings" menuSection="more" workspacePage={<GlobalFeatureGate feature="Workspace settings"><Settings /></GlobalFeatureGate>} />} />
            <Route path="/team-management" element={<HomeGate workspaceTitle="Team" menuSection="more" workspacePage={<GlobalFeatureGate feature="Team management"><WorkspaceFeatureGate feature="team"><ProTeamRoute /></WorkspaceFeatureGate></GlobalFeatureGate>} />} />
            <Route path="/platform" element={<Navigate to="/workspace/apps" replace />} />
            <Route path="/platform/:group" element={<HomeGate workspaceTitle="Apps" menuSection="more" workspacePage={<WorkspacePlatformPage />} />} />
            <Route path="/platform/:group/:tool" element={<HomeGate workspaceTitle="Apps" menuSection="more" workspacePage={<WorkspacePlatformPage />} />} />
            <Route path="/invoice-builder" element={<Home />} />
        <Route element={<AppLayout />}>
          <Route path="/nova" element={<NovaPage />} />
          <Route path="/products" element={<Navigate to="/dashboard" replace state={{ initialTab: "stock" }} />} />
          <Route path="/expenses" element={<Navigate to="/dashboard" replace state={{ initialTab: "purchase" }} />} />
          <Route path="/accounting" element={<Navigate to="/workspace/books" replace />} />
          <Route path="/enterprise" element={<Navigate to="/dashboard" replace state={{ initialTab: "team" }} />} />
          <Route path="/invoice-history" element={<InvoiceHistory />} />
          <Route path="/quotations" element={<Navigate to="/dashboard" replace state={{ initialTab: "sales", initialSub: "quotations" }} />} />
          <Route path="/invoice-shares" element={<GlobalFeatureGate feature="Shared invoice links"><InvoiceShareManagement /></GlobalFeatureGate>} />
          <Route path="/business-profile" element={<GlobalFeatureGate feature="Business profile"><BusinessProfile /></GlobalFeatureGate>} />
          <Route path="/client-database" element={<WorkspaceFeatureGate anyOf={["crm", "leads"]}><WorkspaceCRMPanel initialTab="clients" /></WorkspaceFeatureGate>} />
          <Route path="/crm" element={<WorkspaceFeatureGate anyOf={["crm", "leads"]}><WorkspaceCRMPanel initialTab="leads" /></WorkspaceFeatureGate>} />
          <Route path="/sales-documents" element={<Navigate to="/platform/operations/sales-documents" replace />} />
          <Route path="/suppliers" element={<Navigate to="/platform/operations/supplier-portal" replace />} />
          <Route path="/inventory-procurement" element={<WorkspaceFeatureGate feature="inventoryWorkspace"><IndiaPart4Tab user={user} /></WorkspaceFeatureGate>} />
          <Route path="/usage-reports" element={<GlobalFeatureGate feature="Usage reports"><WorkspaceFeatureGate feature="reports"><UsageReports /></WorkspaceFeatureGate></GlobalFeatureGate>} />
          <Route path="/templates" element={<GlobalFeatureGate feature="Quick templates"><QuickTemplates /></GlobalFeatureGate>} />
          <Route path="/payment-logs" element={<GlobalFeatureGate feature="Payment logs"><WorkspaceFeatureGate feature="expenses"><PaymentLogs /></WorkspaceFeatureGate></GlobalFeatureGate>} />
          <Route path="/india-sandbox" element={<IndiaSandbox />} />
          <Route path="/tax-summary" element={<GlobalFeatureGate feature="Tax summary"><WorkspaceFeatureGate feature="reports"><TaxSummary /></WorkspaceFeatureGate></GlobalFeatureGate>} />
          <Route path="/help-center" element={<HelpCenter />} />
          <Route path="/account-activity" element={<GlobalFeatureGate feature="Account activity"><WorkspaceFeatureGate feature="reports"><AccountActivity /></WorkspaceFeatureGate></GlobalFeatureGate>} />
          <Route path="/service-catalog" element={<GlobalFeatureGate feature="Service catalog"><ServiceCatalog /></GlobalFeatureGate>} />
            </Route>
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<PageNotFound />} />
      </Routes>
      <NovaFloatingButton />
    </>
  );
};

// Shows a message when a change could not be saved on the server (e.g. a role without permission).

function WorkspaceFeatureGate({ children, feature, anyOf = [], businessOnly = false }) {
  const { user } = useAuth();
  const { features, ready } = useWorkspaceFeatures(user?.workspace_id);
  if (!isUnifiedBuild) return children;
  if (!ready) return <main className="mx-auto max-w-xl p-6 text-sm text-muted-foreground" role="status">Loading Workspace features…</main>;
  if (businessOnly && user?.workspace_type !== "business") return <Navigate to="/dashboard" replace />;
  if (feature && !features.includes(feature) && !(user?.workspace_type === "business" && ["stock", "team"].includes(feature))) return <Navigate to="/dashboard" replace />;
  if (anyOf.length && !anyOf.some((item) => features.includes(item))) return <Navigate to="/dashboard" replace />;
  return children;
}

function GlobalFeatureGate({ children }) {
  return children;
}
function ProTeamRoute() {
  const { canAccess, openPaywall, planLoading } = usePaywall();
  useEffect(() => { if (!planLoading && !canAccess("team_management")) openPaywall("team"); }, [canAccess, openPaywall, planLoading]);
  return canAccess("team_management") ? <TeamManagement /> : <div className="mx-auto max-w-lg p-8 text-center"><h2 className="text-xl font-bold">Team management · Plus</h2><p className="mt-2 text-sm text-slate-500">Manage team members on Plus and higher plans.</p><button onClick={() => openPaywall("team")} className="relative mt-4 rounded-xl bg-[#1749D8] py-2 ps-5 pe-12 text-sm font-bold text-white">View Plus<PlanFeatureIcon feature="team_management" /></button></div>;
}

function SyncErrorListener() {
  const { toast } = useToast();
  const { openPaywall, refreshAccessStatus } = usePaywall();
  useEffect(() => {
    const onError = (e) => {
      const detail = e?.detail;
      const rawMessage = typeof detail === "string" ? detail : (detail?.message ?? detail?.error ?? "");
      const message = typeof rawMessage === "string" ? rawMessage : String(rawMessage ?? "");
      if (message.startsWith("PLAN_LIMIT_REACHED|") || message.startsWith("PLAN_FEATURE_LOCKED|")) {
        if (typeof e?.detail?.rollback === "function") { try { e.detail.rollback(); } catch { /* best-effort optimistic rollback */ } }
        const parts = message.split("|").map((part) => part.trim());
        const resource = parts[1] || "requested resource";
        if(message.startsWith("PLAN_FEATURE_LOCKED|")) openPaywall(resource);
        else {
          void refreshAccessStatus();
          openPaywall("usage:"+resource);
          toast({title:"New additions paused",description:"Your "+resource.replaceAll("_"," ")+" allowance is used up. Existing records are available."});
        }
        return;
      }
      toast({ title: "Could not save your change", description: message || "Please try again.", variant: "destructive" });
    };
    window.addEventListener("plivex-sync-error", onError);
    return () => window.removeEventListener("plivex-sync-error", onError);
  }, [toast, openPaywall, refreshAccessStatus]);
  return null;
}

function App() {
  useEffect(() => { startTranslator(); }, []);

  // India and Global workspaces share this router, auth provider and dashboard shell.

  return (
    <AuthProvider>
      <BrandedDialogProvider>
      <Router>
        <PaywallProvider>
          <AppErrorBoundary>
            <QueryClientProvider client={queryClientInstance}>
              <WorkspaceTeamProvider>
                <ScrollToTop />
                <Suspense fallback={<PlivexLogoLoader centered />}><AuthenticatedApp /></Suspense>
              </WorkspaceTeamProvider>
              <Toaster />
              <SyncErrorListener />
              <LanguagePrompt />
            </QueryClientProvider>
          </AppErrorBoundary>
        </PaywallProvider>
      </Router>
      </BrandedDialogProvider>
    </AuthProvider>
  )
}

export default App