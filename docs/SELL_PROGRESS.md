# Sell Module — Progress & Verification Log

Repository: `pycgamingstudio-sys/Plivex.in`  
Working branch: `feat/sales-ultimate-completion`  
Draft PR: [#463](https://github.com/pycgamingstudio-sys/Plivex.in/pull/463)  
Base: `feat/clients-part2-fixes-part3-sales-clm` (stacked on existing draft Sales lifecycle work)

## Product boundary

The tab is named **Sell**. Preserve existing working capabilities and improve them in place. Target freelancers, solo operators, small businesses, shops, distributors and wholesalers. Do not change the Tax Engine, tax rules, tax calculations, tax migrations or production tax services. Sales documents may consume existing tax snapshots/APIs without changing tax behavior.

Do not merge until all 10 Parts pass the final acceptance gate. Do not claim production deployment from branch or preview checks.

## 10-part delivery plan

| Part | Scope | Implementation |
|---|---|---|
| 1 | Full Sell audit, route/module map, architecture risks and baseline navigation repair | Complete; final CI pending |
| 2 | Items & Services catalogue, stock-aware product selection and reusable services | Complete; final CI pending |
| 3 | Quotations: draft/send lifecycle, catalogue reuse, safe numbering and payment instructions | Core fixes complete; final CI pending |
| 4 | Sales Orders: quote conversion, catalogue reuse, lifecycle and partial-save recovery | Complete; final CI pending |
| 5 | Invoices: catalogue reuse, draft/issue/history/share and recurring invoice integration | Complete; CI verified |
| 6 | Delivery Challans: reservations, dispatch details and recoverable drafts | Complete; final CI pending |
| 7 | Credit/Debit Notes: source invoice, saved tax breakdown, issue/cancel and PDF | Complete; final CI pending |
| 8 | Invoice Reminders: schedule, manual confirmation, provider parity and retry behavior | Provider fix complete; final CI pending |
| 9 | Contracts & E-Sign: templates, approvals, signer flow, expiry and certificate evidence | Safeguards complete; final CI pending |
| 10 | End-to-end integration, premium responsive UI/UX, accessibility, security and regression verification | Complete; CI verified |

UI/UX is a cross-cutting requirement in every Part, not only Part 10.

## Part 1 — Sell module map

| Capability | Entry point | Verified notes |
|---|---|---|
| Sell home / invoice desk | `/workspace/sales` → `src/pages/Home.jsx` | Invoice creation, preview, draft/issue, PDF and share workflows. |
| Quotations | `/quotations` redirects to Sales → Quotations | Quotation workflow is integrated into the invoice/sales desk. |
| Invoice history | `/invoice-history` → `src/pages/InvoiceHistory.jsx` | All, drafts, final and reminder-history filters. |
| Shared invoice links | `/invoice-shares` → `src/pages/InvoiceShareManagement.jsx` | Secure link activity and revocation. |
| Invoice templates | `/templates` → `src/pages/QuickTemplates.jsx` | Now workspace-shared; legacy device templates can be imported. |
| Items & Services | `/service-catalog` → `src/pages/ServiceCatalog.jsx` | Unified product/stock and service experience. |
| Reminders | `/workspace/reminders` → `ReminderCentre` | Confirmation queue; schedule history also appears in Invoice History. |
| Sales Orders | `WorkspaceSalesDocuments` | Create, confirm/cancel, quote/invoice links and item fulfilment. |
| Delivery Challans | `WorkspaceSalesDocuments` + `WorkspaceFulfilment` | Stock reservation, dispatch and receipt transitions. |
| Credit / Debit Notes | `WorkspaceSalesDocuments` | Source invoice, saved taxable/tax breakdown, draft and issue lifecycle. |
| Recurring invoices | `WorkspaceRecurringInvoices` | Generates reviewable drafts; does not auto-issue or auto-collect. |
| Contracts / E-Sign | `/workspace/contracts` → `WorkspaceContracts` | Versioned contract drafts, approval-gated signing and certificate storage. |

CRM pipelines, marketing campaigns and support tickets remain in Customers/CRM, not Sell. This project does not silently move other tabs into Sell.

## Part 1 — audit findings and fixes

1. Fixed invoice navigation: All → `/workspace/sales`; Drafts → `/invoice-history?view=drafts`; History → `/invoice-history`; Shared links → `/invoice-shares`; Templates → `/templates`; Reminders → `/workspace/reminders`.
2. Updated `src/global/tests/workspace-navigation-experience.test.mjs` to prevent the navigation regression.
3. Sales Order creation, address save and quotation linking remain separate RPCs. The create RPC is idempotent; Part 4 adds recovery controls so an existing draft can be completed without creating a duplicate.
4. Delivery Challan creation and dispatch-detail save remain separate RPCs. Part 6 adds a draft recovery panel and blocks dispatch until a delivery address exists.
5. Corrected the `WorkspaceSalesDocuments.load` callback dependency to include role-derived `canHandleChallans`.
6. Invoice payment-provider collection is not connected in the existing invoice-desk flow. The UI must not claim payment collection is active unless an actual provider flow is verified.
7. E-sign requests are approval-gated and tied to a specific contract version/hash. Preserve the independent approval boundary.
8. Tax Engine files, tax rules, tax calculations, tax migrations and production tax services are out of scope and were not changed.

## Part 2 — Items & Services

1. Reworked `/service-catalog` into accessible Products & Stock / Services tabs.
2. Reused the existing workspace-backed `StockTab` for SKU, barcode, variants, images, units, quantities and low-stock controls; no duplicate inventory table or stock movement engine was created.
3. Services continue to use the existing workspace-backed `services` records.
4. Added search, responsive service cards, empty states and service-rate validation.
5. Added saved product/service selection to quotation lines.

## Part 3 — Quotations

1. New quotations start as Draft rather than being marked Sent before the user shares them.
2. Replaced fabricated sample bank-account numbers with optional manual payment instructions; the UI asks for verified business details only.
3. Replaced the four-digit timestamp quotation number with a date plus random UUID fragment to reduce collisions.
4. Quotation lines can select saved products and services; catalogue references remain metadata and are not added to the tax calculation payload.
5. Existing quotation tax calculation contract remains unchanged.

## Part 4 — Sales Orders

1. Sales Order lines can reuse saved services; the existing stock selector remains the canonical inventory link.
2. Selecting a service fills description and rate. Selecting a stock item fills description and price when the stock-availability source returns a price.
3. Draft Sales Orders have a recovery panel to edit billing/shipping addresses and link an eligible quotation after a partial save. It updates the existing draft.
4. Existing server-side roles, idempotency fingerprint and stock ownership validation remain authoritative.
5. Corrected the role-dependent loader callback dependency.

## Part 5 — Invoices

1. Invoice line items can select saved products and services from the Main Workspace catalogue.
2. Selection fills description and workspace-currency rate without changing invoice tax fields or calculations.
3. The current invoice stock-allocation workflow matches products by name. The picker excludes variant rows and parent products that have variants to avoid ambiguous variant selection.
4. Existing invoice save/issue APIs, official server invoice numbering, draft persistence, PDF and sharing paths remain unchanged.
5. Payment-provider collection remains accurately disclosed as not connected in the current invoice-desk flow.

## Part 6 — Delivery Challans

1. Draft challans have a recovery panel for delivery address, transporter name/ID, vehicle number and tracking/LR reference.
2. Recovery updates the existing challan through the existing workspace-scoped RPC.
3. Dispatch is disabled until a delivery address is saved.
4. Existing server-side stock reservations, idempotent creation, role checks and dispatch/received transitions remain intact.

## Part 7 — Credit & Debit Notes

1. Added PDF export using the shared Plivex invoice document design.
2. The PDF uses the persisted taxable amount, tax amount, total, note type and source invoice; it validates the stored breakdown rather than recalculating tax.
3. Added PDF download and Cancel Draft actions.
4. Existing server-side source-invoice validation, source tax-ratio checks, invoice locking, remaining credit balance and audit events remain authoritative.

## Part 8 — Invoice Reminders

1. Fixed provider mismatch: setup and automatic scheduling supported Resend and Brevo, but manual confirmation supported Resend only.
2. Manual confirmation now supports Brevo's SMTP API and sends the event-scoped Resend idempotency key.
3. Preserved workspace-scoped event/invoice lookup, role checks, atomic sending claim, due-date guard, unpaid-invoice guard and retry/failure recording.
4. Added regression coverage for provider parity and the five-stage versioned schedule.

## Part 9 — Contracts & E-Sign

1. The signing-link action appears only after the request is pending approval release; awaiting approval is shown clearly.
2. Added an audited 60-second private-vault signed URL for signed certificates. The Edge Function verifies workspace, `document.read`, contract category, legal hold and the signed-request relationship.
3. Removed internal `workspace_id` substitution from signer-facing contract templates.
4. Public signer view shows signer identity, email, expiry and legal-scope disclosure.
5. The current signing PDF supports ASCII text only. Non-ASCII documents can be reviewed but not signed until embedded-font support is available; this limitation is shown clearly.
6. The certificate PDF discloses that this is an electronic-consent/audit record, not a qualified eIDAS, Aadhaar eSign, DSC or government-certified signing service.

## Part 10 — Integration and shared templates

1. Added `workspace_invoice_templates` with workspace isolation and `invoice.read` / `invoice.write` RLS policies.
2. Added an explicit `workspace-records` table-name mapping and a server-backed `templates` store mapper.
3. Quick Templates now persist to the Main Workspace and are available across signed-in devices.
4. Existing device-local templates are preserved and can be imported. The old local copies are removed only after every imported record is confirmed persisted; failed imports keep the originals for retry.
5. Invoice History, Items & Services, Quick Templates and Shared Document Links use the Sell page-shell group consistently. Quick Templates uses the shared invoice navigation.
6. Added regression tests for template RLS, API mapping and legacy import.\n7. Added a disposable PostgreSQL CI integration script that applies the new template migration and verifies creator stamping, workspace isolation, immutable workspace/creator identity and validation constraints.\n8. Invoice History now keeps All/Drafts/Final/Reminder History filters visible even when the workspace has no invoices, so the user can still navigate to empty history views.\n9. Invoice stock selection hides same-name/different-SKU products because the existing server allocation matches invoice lines by product name; this avoids silently deducting from the wrong SKU.

## Verification ledger

| Check | Result |
|---|---|
| Dedicated branch | PASS — `feat/sales-ultimate-completion` |
| Sell route/module source audit | PASS — route map above |
| Invoice navigation regression | PASS — global and browser regression checks |
| Sell catalogue, quotation, order, invoice, challan, note, reminder, contract and template tests | PASS — `npm run test:global` in run `50052615016` |
| Global test suite | PASS — run `50052615016` |
| Lint | PASS — run `50052615016` |\n| Typecheck | PASS — run `50052615016` |\n| Standard build | PASS — run `50052615016` |\n| Unified single-app build | PASS — run `50052615016` |\n| Browser workflow verification | PASS — run `50052615016` |\n| PostgreSQL invoice-template migration/RLS integration | PASS — run `50052615016` |\n| Current full CI | PASS — run `50052615016` |
| Migration replay / production parity | PENDING — no production migration or deployment is claimed |
| Tax Engine untouched | PASS — no Tax Engine source, rule, migration or production service changed |

## Change history

- Invoice navigation repair and regression assertion.
- Unified Items & Services screen and catalogue selection in quotations, orders and invoices.
- Quotation draft status, collision-resistant numbering and verified payment instructions.
- Recoverable draft Sales Orders and Delivery Challans.
- Credit/Debit Note PDF export and draft cancellation.
- Resend/Brevo manual reminder parity.
- Approval-gated E-Sign UX, audited certificate retrieval and signer disclosures.
- Workspace-shared invoice templates with legacy local import.

## Merge gate

Parts 1–10 implementation and the final CI/browser acceptance gate are complete on `feat/sales-ultimate-completion`. Run `50052615016` passed global tests, lint, typecheck, standard build, unified build, browser workflows and the disposable PostgreSQL migration/RLS integration. The new template migration is not yet applied to production and no production deployment is claimed.
