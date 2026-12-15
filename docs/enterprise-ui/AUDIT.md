# Plivex navigation audit · 15 December 2026

Baseline [30b6e7a](https://github.com/pycgamingstudio-sys/Plivex.in/tree/30b6e7a) after [release #411](https://github.com/pycgamingstudio-sys/Plivex.in/pull/411). Main Workspace, unified edition. Read-only source review and public UI observation. No customer account, live database or Meta access.

## What is visible

- On [the deployed dashboard URL](https://www.plivex.in/workspace/dashboard) the guest sees a marketing page with Features, About, Pricing and Contact. Get started computed to rgb(23, 73, 216), **#1749D8**, no gradient. The live brand variable agrees. The separate primary variable reads 223 81% 47%. Signed-in colours and bottom bar remain **UNVERIFIED**.
- In source, src/components/HomeGate.jsx hides Dashboard's .plivex-bottom-nav. MobileWorkspaceNav.jsx owns **Home / Sales / Books / More** below md. Employees and storekeepers lose Books. AppLayout also mounts the shared bar for non-global views. The five-item fallback in src/pages/Dashboard.jsx is misleading when reading source. More starts Dashboard with its drawer open.
- Static issues to regression-test before migration. Sales appears for storekeepers despite tab filtering. Reconciliation exists but no role has that tab in TAB_PERMISSIONS, so the visibility effect falls back to Dashboard. The AI tab offers /nova more widely than RoleGuard permits. Old redirect paths can be stricter than their destinations. Preserve authorization and surface these separately.
- Phone baseline check on an existing session. Record role, bottom labels and active tab on Dashboard and Sales. Open More, check the drawer, close it, and check whether the five cards show errors or empty states. Do not send customer details.

## Why Basic sees failures

**Confirmed UI defect** — DashboardTab.jsx mounts these cards outside its role-filtered quick actions. The cards display generic failures when reads return errors. None of those error branches tests Basic. Missing workspace context can also leave a loading state. An empty successful list is a different branch. No production error code was available, so a missing deployment, denied permission or failing query cannot be distinguished conclusively.

|Card and source in src/components/workspace|Read and migration under supabase/migrations|What can fail|
|---|---|---|
|Marketing campaigns · WorkspaceCampaigns.jsx|workspace_marketing_campaigns, awaiting_approval, ordered by schedule_at · 20261211075349|marketing.manage and workspace scope filter reads. Check table, grants and column availability.|
|Sales forecast · WorkspacePipelines.jsx|main_workspace_pipeline_report with null pipeline · 20261206113004|crm.pipeline.read and scope required. Explicit 42501 pipeline_access_denied is possible.|
|Contract renewals · WorkspaceContracts.jsx|workspace_contracts and workspace_contract_signature_requests, next 30 days · 20261206111919|document.read plus scope. Either read failing hides both. Signature table uses column grants.|
|Owner brief · OwnerBrief.jsx|main_workspace_owner_brief · 20261212050822|UI admits admin and manager. RPC requires workspace.configure and scope, otherwise 42501 brief_access_denied. Also depends on underlying reports.|
|Payroll · WorkspaceHR.jsx|workspace_hr_payroll_runs excluding finalized · 20261211080215|hr.manage and scope filter reads even though HR page accepts all roles.|

These migrations exist in Git. Deployment is **UNVERIFIED**. A row policy may yield zero rows without an error. On disposable fixtures compare the same authorized role on Basic and Pro, then vary only permission. Check sanitized status/code per read, including both contracts calls. Check missing relation/function or schema cache separately from 42501 and network failures. Do not change plans, grants or policies to silence cards. Keep module Retry separate from Home.

## Route inventory

All 74 explicit path patterns in src/App.jsx including aliases and fallback. A admin, M manager, E employee/sales, S storekeeper, C accountant. All means AMESC. Guest visits to /, /dashboard and the initial workspace tabs through reconciliation render GuestDashboard. The role column there describes authenticated tab availability. Protected routes use ProtectedRoute, TrialGate and RoleGuard except /controls, which relies on authentication and owner verification. See src/lib/roles.js, src/components/TrialGate.jsx and src/pages/Dashboard.jsx.

A dash means no explicit plan lock at route entry. Feature names are workspace switches, not paid tier guarantees. TrialGate handles loading and over-limit messaging. GlobalFeatureGate passes through. Action limits, server permissions, regional controls and per-record access remain separate and unverified. Public entry describes router placement only. Token and portal workflows still validate their own access. The tax menu check is distinct from direct route access.

|Path|Page / destination|Entry roles|Plan or feature check|
|---|---|---|---|
| `/unsubscribe/:token` | MarketingUnsubscribe | Public · token | — |
| `/lead-form/:token` | PublicLeadForm | Public · token | — |
| `/sign-contract/:token` | PublicContractSignature | Public · token | — |
| `/supplier-portal` | SupplierPortalPage | Public entry | — |
| `/payment-result` | PaymentResult | Public entry | — |
| `/customer-portal` | CustomerPortalPage | Customer mapping | — |
| `/login` | Login | Public entry | — |
| `/register` | Register | Public entry | — |
| `/forgot-password` | ForgotPassword | Public entry | — |
| `/reset-password` | ResetPassword | Public entry | — |
| `/privacy-policy` | PrivacyPolicy | Public entry | — |
| `/terms-of-service` | TermsOfService | Public entry | — |
| `/terms-and-conditions` | TermsOfService | Public entry | — |
| `/cancellation-and-refund` | CancellationRefund | Public entry | — |
| `/refund-and-cancellation` | CancellationRefund | Public entry | — |
| `/contact-us` | ContactUs | Public entry | — |
| `/about` | AboutPage | Public entry | — |
| `/features` | FeaturesPage | Public entry | — |
| `/pricing` | PricingPage | Public entry | — |
| `/i/:token` | PublicInvoicePage | Public · token | — |
| `/sign/:token` | PublicSignaturePage | Public · token | — |
| `/supplier-onboarding/:token` | PublicSupplierOnboardingPage | Public · token | — |
| `/` | dashboard | All | — |
| `/dashboard` | dashboard | All | — |
| `/workspace/dashboard` | dashboard | All | — |
| `/workspace/sales` | sales | AMEC | — |
| `/workspace/books` | books | AMC | — |
| `/workspace/ai` | ai | All | — |
| `/workspace/more` | more | All (drawer) | — |
| `/workspace/purchase` | purchase | AMC | expenses |
| `/workspace/reports` | reports | AC | reports |
| `/workspace/crm` | crm | AME | crm or leads |
| `/workspace/stock` | stock | AMS | business or stock |
| `/workspace/warehouses` | warehouses | AMS | inventoryWorkspace |
| `/workspace/reconciliation` | reconciliation | None after filter | expenses |
| `/controls` | Controls | Auth + owner service | — |
| `/workspace/tasks` | Projects & Tasks | AMESC | — |
| `/workspace/financial-intelligence` | Financial Intelligence | AMC | — |
| `/workspace/financial-intelligence/entities` | Entity consolidation | AMC | — |
| `/workspace/import` | Data Import | A | — |
| `/workspace/hr` | HR & Payroll | AMESC | — |
| `/workspace/campaigns` | Campaigns | AM | — |
| `/workspace/pipelines` | Pipelines | AME | — |
| `/workspace/contracts` | Contracts | AMC | — |
| `/workspace/support` | Support | AME | — |
| `/developers` | Developer Docs | AM | — |
| `/settings` | Settings | A | — |
| `/team-management` | Team | A | business or team + team_management entitlement (Pro) |
| `/platform` | Business tools | AM | — |
| `/platform/:group` | Business tools | AM | — |
| `/platform/:group/:tool` | Business tools | AM | — |
| `/invoice-builder` | Invoice builder | AME | — |
| `/nova` | NovaPage | A | — |
| `/products` | → /dashboard stock | A | — |
| `/expenses` | → /dashboard purchase | A | — |
| `/accounting` | → /workspace/books  | A | — |
| `/enterprise` | → /dashboard team | A | — |
| `/invoice-history` | InvoiceHistory | AMEC | — |
| `/quotations` | → /dashboard sales quotations | A | — |
| `/invoice-shares` | InvoiceShareManagement | A | — |
| `/business-profile` | BusinessProfile | A | — |
| `/client-database` | WorkspaceCRMPanel | AME | crm or leads |
| `/crm` | WorkspaceCRMPanel | A | crm or leads |
| `/sales-documents` | → /dashboard sales | A | — |
| `/suppliers` | → /platform  | A | — |
| `/inventory-procurement` | IndiaPart4Tab | A | inventoryWorkspace |
| `/usage-reports` | usage reports | AC | reports |
| `/templates` | QuickTemplates | AME | — |
| `/payment-logs` | payment logs | AC | expenses |
| `/tax-summary` | tax summary | AC | reports · Basic/Pro menu check |
| `/help-center` | HelpCenter | AMESC | — |
| `/account-activity` | account activity | AC | reports |
| `/service-catalog` | ServiceCatalog | AM | — |
| `*` | PageNotFound | Public entry | — |

### Platform directory

src/pages/WorkspacePlatformPage.jsx defines five categories under /platform — integrations, finance, inventory, operations and security. Each category requires AM with no additional route plan check. Direct links retain destination checks.

|Actual destination|Tool|Roles · plan|
|---|---|---|
| `/platform/integrations/provider-setup` | Provider setup | AM · — |
| `/developers` | Developer Docs | See destination above |
| `/platform/integrations/signature-audit` | Electronic signatures | AM · — |
| `/platform/integrations/document-ocr` | Document OCR & AI | AM · — |
| `/platform/integrations/whatsapp-cloud` | WhatsApp Cloud | AM · — |
| `/platform/integrations/public-api` | Public API & MCP | AM · — |
| `/platform/integrations/integration-registry` | Integration registry | AM · — |
| `/platform/integrations/automation-rules` | Business automations | AM · — |
| `/platform/integrations/document-vault` | Private document vault | AM · — |
| `/workspace/financial-intelligence` | Financial Intelligence | See destination above |
| `/platform/finance/gst-compliance` | GST compliance | AM · — |
| `/platform/finance/bank-accounting` | Bank & accounting | AM · — |
| `/platform/finance/analytics` | Business analytics | AM · — |
| `/platform/inventory/serial-traceability` | Serial traceability | AM · — |
| `/platform/operations/supplier-portal` | Supplier portal | AM · — |
| `/platform/operations/sales-documents` | Sales documents | AM · — |
| `/platform/operations/recurring-invoices` | Recurring invoices | AM · — |
| `/platform/security/account-security` | Account security & audit | AM · — |
| `/platform/security/enterprise-controls` | Team & approvals | AM · — |
| `/platform/security/automation-approvals` | Automation approvals | AM · — |
| `/team-management` | Team management | See destination above |

## Competitor comparison · assumptions only

Public documentation describes navigation. Ease of use below is a design hypothesis. No timed competitor test or superiority claim.

|Product and public guide|Observed pattern|Assumption to test for Plivex|
|---|---|---|
|[Salesforce](https://trailhead.salesforce.com/content/learn/modules/lex_implementation_basics/lex_implementation_basics_setup)|App Launcher and navigation bar|Stable daily destinations could reduce switching between tools.|
|[Zoho Books](https://www.zoho.com/in/books/welcome-guide.html)|Left module list and global Quick Create|A persistent create action may shorten repeat billing.|
|[QuickBooks Online Accountant](https://quickbooks.intuit.com/learn-support/en-us/help-article/intuit-subscriptions/new-quickbooks-online/L0cDviRVW_US_en_US)|Create, bookmarks and pinned apps|Six personal pins may help users skip a large directory.|
|[Vyapar](https://vyaparapp.in/blog/general-store-inventory-management/)|Sale menu leads to adding a sale invoice|Plain Sales labeling may help first-time users find billing.|
|[Refrens](https://help.refrens.com/en/article/how-to-create-documents-on-refrens-quotations-invoices-proforma-invoices-etc-nnma19/)|Sidebar Sales then Invoices and Create|Direct invoice creation could save hunting for the list first.|

## Measurement baseline

All targets **UNVERIFIED**. On disposable fixtures enumerate authorized destinations and count taps from Apps, time a new user's first saved invoice, check scrollWidth against clientWidth at 360px, exercise loading/empty/error/Retry, keyboard focus and accessible names. Compare route outcomes and identical seeded business totals before and after. CI alone cannot establish these outcomes.
