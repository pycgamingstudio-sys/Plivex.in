import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const app = read("../../App.jsx");
const dashboard = read("../../pages/Dashboard.jsx");
const homeGate = read("../../components/HomeGate.jsx");
const appLayout = read("../../components/AppLayout.jsx");
const nav = read("../../lib/nav.js");
const tools = read("../../pages/WorkspacePlatformPage.jsx");

test("the workspace root redirects to dashboard and pipeline lead actions open Leads", () => {
  assert.ok(app.includes('path="/workspace" element={<Navigate to="/workspace/dashboard" replace />}'));
  const pipelines = read("../../components/workspace/WorkspacePipelines.jsx");
  assert.ok(pipelines.includes('to="/crm">Open Leads to add a lead</Link>'));
});

test("support tickets use the searchable customer combobox and preserve the selected customer", () => {
  const support = read("../../components/workspace/WorkspaceSupport.jsx");
  assert.ok(support.includes("function CustomerCombobox"));
  assert.ok(support.includes('role="listbox"'));
  assert.ok(support.includes('type="hidden" name="customer_id" value={value || ""}'));
  assert.ok(support.includes("Description / Initial message"));
  assert.ok(support.includes("main_workspace_support_command"));
  assert.ok(support.includes("retryKeys.current"));
});

test("campaign approval fails closed when provider readiness is unknown", () => {
  const campaigns = read("../../components/workspace/WorkspaceCampaigns.jsx");
  assert.ok(campaigns.includes('action:"marketing.readiness"'));
  assert.ok(campaigns.includes("readinessError || !readiness?.ready"));
  assert.ok(campaigns.includes('/settings#module-email'));
  assert.ok(campaigns.includes('/platform/integrations/whatsapp-cloud'));
  assert.ok(campaigns.includes('/platform/integrations/integration-registry'));
});

test("lead conversion reports a friendly conflict instead of creating a duplicate client link", () => {
  const crm = read("../../components/workspace/WorkspaceCRMPanel.jsx");
  const migration = read("../../../supabase/migrations/20261218124700_part2_support_and_lead_conversion.sql");
  assert.ok(crm.includes("This customer is already linked to another lead in this workspace."));
  assert.ok(migration.includes("pg_advisory_xact_lock"));
  assert.ok(migration.includes("leads_ws_client_id_uq"));
  assert.ok(migration.includes("'client_already_linked_to_another_lead'"));
  assert.ok(migration.includes("grant select on public.workspace_support_tickets to authenticated"));
});

test("primary workspace modules have stable direct URLs", () => {
  for (const route of ["dashboard", "sales", "purchase", "books", "ai", "reports", "crm", "stock", "warehouses", "reconciliation", "more"]) {
    assert.match(app, new RegExp('path="/workspace/' + route + '"'));
  }
  assert.match(dashboard, /if \(initialTab\) setTab\(initialTab\)/);
  assert.doesNotMatch(homeGate, /key=\{location\.pathname\}/);
});

test("the workspace AI shortcut links to the persistent Nova page", () => {
  assert.doesNotMatch(dashboard, /<AssistantWidget\b/);
  assert.match(app, /path="\/nova" element=\{<NovaPage/);
});

test("Apps is a primary destination with category and individual tool routes", () => {
  assert.match(nav, /to: "\/platform", label: "Apps"/);
  assert.match(app, /path="\/platform\/:group"/);
  assert.match(app, /path="\/platform\/:group\/:tool"/);
  for (const slug of ["signature-audit", "document-ocr", "whatsapp-cloud", "public-api", "gst-compliance", "bank-accounting", "analytics", "serial-traceability", "supplier-portal", "sales-documents", "recurring-invoices", "enterprise-controls"]) {
    assert.ok(tools.includes('"' + slug + '"'), "missing dedicated tool route: " + slug);
  }
});

test("workspace shell has responsive desktop sidebar and a dedicated mobile primary bar", () => {
  assert.match(dashboard, /data-testid="dashboard-sidebar"[\s\S]*relative[\s\S]*overflow-y-auto[\s\S]*md:flex/);
  assert.match(dashboard, /data-testid="dashboard-layout"[\s\S]*h-\[100dvh\][\s\S]*overflow-hidden/);
  assert.match(dashboard, /data-testid="dashboard-main"[\s\S]*overflow-y-auto/);
  assert.match(appLayout, /aria-label="Primary workspace navigation"/);
  assert.match(appLayout, /<MobileWorkspaceNav /);
  const menu = read("../../components/MobileWorkspaceNav.jsx");
  assert.match(menu, /aria-label="Main workspace navigation"/);
  assert.match(homeGate, /<MobileWorkspaceNav /);
  assert.doesNotMatch(menu, /label: "AI"/);
  for (const label of ["Home", "Sales", "Customers", "Money", "Apps"]) assert.match(menu, new RegExp('label: "' + label + '"'));
});

test("individual tool pages mount only their selected feature and load only its own data", () => {
  assert.match(tools, /toolParam === "signature-audit"/);
  assert.match(tools, /toolParam === "public-api"/);
  assert.match(tools, /toolParam === "whatsapp-cloud"/);
  assert.match(tools, /toolParam==="gst-compliance"/);
  assert.match(tools, /toolParam==="enterprise-controls"/);
  assert.doesNotMatch(tools, /toolFilterCss|data-tool=/);
});

test("Plivex Nova branding is applied without removing OCR review safeguards", () => {
  assert.match(tools, /Document OCR & AI extraction · Plivex Nova/);
  assert.match(tools, /no accounting records are posted automatically/);
});


test("legacy menus redirect to the searchable role-filtered Apps directory", () => {
  for (const route of ["/platform", "/workspace/more"]) {
    assert.ok(app.includes('path="' + route + '" element={<Navigate to="/workspace/apps" replace'))
  }
  const apps = read("../../pages/WorkspaceApps.jsx")
  assert.match(apps, /findModules\(term, items\)/)
  assert.match(apps, /useModuleDirectory/)
  assert.match(apps, /data\?\.authorized === true/)
  assert.match(apps, /item\.locked/)
  assert.match(apps, /openPaywall\(\)/)
})


test("nested workspace routes keep the correct primary destination active", () => {
  const menu = read("../../components/MobileWorkspaceNav.jsx");
  for (const [route, destination] of [
    ["/workspace/reminders", "sales"],
    ["/workspace/contracts", "sales"],
    ["/platform/operations/sales-documents", "sales"],
    ["/workspace/pipelines", "customers"],
    ["/workspace/support", "customers"],
    ["/platform/finance/bank-accounting", "money"],
    ["/workspace/reconciliation", "money"],
    ["/workspace/tasks", "apps"],
    ["/workspace/hr", "apps"],
    ["/platform/integrations/whatsapp-cloud", "apps"],
    ["/platform/security/enterprise-controls", "apps"],
  ]) {
    assert.ok(menu.includes('["' + route + '", "' + destination + '"]'), route);
  }
});


test("every registered module route maps into the five-destination shell", () => {
  const menu = read("../../components/MobileWorkspaceNav.jsx");
  const registry = read("../../lib/moduleRegistry.js");
  assert.match(menu, /modules\.map\(\(\{ route, group \}\)/);
  assert.match(menu, /group === "sell" \? "sales"/);
  assert.match(menu, /group === "customers" \? "customers"/);
  assert.match(menu, /group === "money" \|\| group === "tax" \? "money"/);
  assert.match(registry, /export const modules = \[/);
});

test("Step 6 destinations expose Banking sections, invoice tabs, reminders, WhatsApp and Admin hub", () => {
  const banking = read("../../components/workspace/WorkspaceBankAccounting.jsx");
  const invoices = read("../../components/invoice/InvoiceNavigation.jsx");
  const reminders = read("../../components/invoice/ReminderCentre.jsx");
  const history = read("../../pages/InvoiceHistory.jsx");
  const shares = read("../../pages/InvoiceShareManagement.jsx");
  const platform = read("../../pages/WorkspacePlatformPage.jsx");
  const registry = read("../../lib/moduleRegistry.js");
  for (const section of ["Import", "Match", "Reconcile", "Adjustments"]) assert.ok(banking.includes(">" + section + "</a>"), section);
  for (const id of ["bank-import", "bank-match", "bank-reconcile", "bank-adjustments"]) assert.ok(banking.includes(id), id);
  for (const tab of ["All", "Drafts", "History", "Shared links", "Templates", "Reminders"]) assert.ok(invoices.includes('"' + tab + '"'), tab);
  assert.ok(history.includes("<InvoiceNavigation />"));
  assert.match(shares, /<InvoiceNavigation \/>/);
  assert.match(reminders, /Reminder destinations/);
  assert.match(reminders, /Reminder history by invoice/);
  assert.match(reminders, /Auto-reminder settings/);
  assert.ok(registry.includes('entry("whatsapp", "connect", "WhatsApp", "/platform/integrations/whatsapp-cloud"'));
  assert.match(platform, /Admin hub destinations/);
  for (const label of ["Business profile", "Workspace settings", "Plan & billing", "Security & audit", "Enterprise controls", "Approval queue", "Help center"]) assert.ok(platform.includes(label), label);
  assert.match(platform, /\/platform\/security\/automation-approvals/);
});


test("registered Apps routes resolve through a real route or the platform route handler", () => {
  const registry = read("../../lib/moduleRegistry.js");
  const routePaths = [...registry.matchAll(/entry\("[^"]+",\s*"[^"]+",\s*"[^"]+",\s*"([^"]+)"/g)].map(match => match[1]);
  assert.ok(routePaths.length >= 60, "module route inventory is present");
  for (const route of routePaths) {
    const direct = app.includes('path="' + route + '"');
    const platform = route.startsWith("/platform/") && app.includes('path="/platform/:group/:tool"');
    assert.ok(direct || platform, "unhandled module route: " + route);
  }
});

test("legacy entry points preserve useful canonical destinations", () => {
  for (const [legacy, canonical] of [
    ["/platform", "/workspace/apps"], ["/workspace/more", "/workspace/apps"],
    ["/sales-documents", "/platform/operations/sales-documents"],
    ["/suppliers", "/platform/operations/supplier-portal"],
    ["/accounting", "/workspace/books"], ["/products", "/dashboard"],
    ["/expenses", "/dashboard"], ["/enterprise", "/dashboard"],
  ]) {
    assert.ok(app.includes('path="' + legacy + '"'), "missing legacy URL: " + legacy);
    assert.ok(app.includes('to="' + canonical + '"'), "missing canonical destination: " + canonical);
  }
});


test("Step 7 Sell and Customers Phase A pages use the shared PageShell", () => {
  const cases = [
    ["../../components/dashboard/SalesTab.jsx", 'group="sell"'],
    ["../../components/workspace/WorkspaceSalesDocuments.jsx", 'group="sell"'],
    ["../../components/workspace/WorkspaceRecurringInvoices.jsx", 'group="sell"'],
    ["../../components/invoice/ReminderCentre.jsx", 'group="sell"'],
    ["../../components/workspace/WorkspaceContracts.jsx", 'group="sell"'],
    ["../../components/workspace/WorkspaceCRMPanel.jsx", 'group="customers"'],
    ["../../components/workspace/WorkspacePipelines.jsx", 'group="customers"'],
    ["../../components/workspace/WorkspaceCampaigns.jsx", 'group="customers"'],
    ["../../components/workspace/WorkspaceSupport.jsx", 'group="customers"'],
  ];
  for (const [path, group] of cases) {
    const source = read(path);
    assert.ok(source.includes("PageShell"), path + " missing PageShell");
    assert.ok(source.includes(group), path + " missing module group");
  }
});
