# Sell Module — Progress & Verification Log

Repository: `pycgamingstudio-sys/Plivex.in`  
Working branch: `feat/sales-ultimate-completion`  
Scope: Plivex **Sell** tab and the sales-document workflows explicitly listed below.  
Merge policy: keep all work on this branch; do not merge before Part 10 is complete and the full verification gate passes.

## Product boundary

Sell is the real tab name. Preserve existing working capabilities; improve them in place. Build for freelancers, solo operators, small businesses, shops, distributors and wholesalers. Do not change the Tax Engine, tax rules, tax calculation behavior, tax migrations or tax production services. Sales documents may continue to consume existing tax snapshots/APIs without changing their tax logic.

## 10-part delivery plan

| Part | Scope | Status |
|---|---|---|
| 1 | Full Sell audit, route/module map, architecture risks, baseline navigation repair and verification plan | **Implementation complete; final CI verification pending** |
| 2 | Items & Services catalogue, variants/units, pricing, customer-specific rates and stock-aware selection | **Implementation complete; final CI verification pending** |
| 3 | Quotations: create, revise, approve, share, expiry, convert and follow-up lifecycle | **Core improvements implemented; lifecycle verification pending** |
| 4 | Sales Orders: quote conversion, order lifecycle, fulfilment links, customer communication and safe transactional writes | **Implementation complete; verification pending** |
| 5 | Invoices: complete invoice-desk lifecycle, drafts/issue/history, payment status and sharing; preserve Tax Engine | **Catalogue integration implemented; invoice lifecycle verification in progress** |
| 6 | Delivery Challans and fulfilment: reservations, partial dispatch, receipt, tracking and stock reconciliation | **Draft recovery implemented; verification pending** |
| 7 | Credit Notes and Debit Notes: source-invoice linkage, balance controls, issue/reversal and audit trail | **PDF export and draft cancellation implemented; verification pending** |
| 8 | Invoice Reminders: schedules, manual confirmation, delivery outcomes, retries and customer follow-up | Not started |
| 9 | Contracts and E-Sign: templates, versions, approvals, signer flow, expiry and evidence | Not started |
| 10 | End-to-end Sell integration, premium responsive UI/UX, accessibility, security, performance and complete regression verification | Not started |

UI/UX quality is a cross-cutting requirement in every Part, not deferred until Part 10. Part 10 performs the final system-wide polish and acceptance run.

## Part 1 — confirmed module and route map

| Capability | Current implementation entry point | Audit notes |
|---|---|---|
| Sell home / invoice desk | `/workspace/sales` → `HomeGate(initialTab="sales")` → `src/pages/Home.jsx` | Invoice creation, preview, draft/issue, PDF and share flows live here. |
| Quotations | `/quotations` redirects to dashboard Sales → Quotations | Quotation management is inside the invoice/sales desk, not a standalone route. Sales Orders currently read eligible quotations and link a source quotation. |
| Invoice history | `/invoice-history` → `src/pages/InvoiceHistory.jsx` | All, drafts, final and reminder-history filters; invoice preview/download/share and reminder controls. |
| Shared invoice links | `/invoice-shares` → `src/pages/InvoiceShareManagement.jsx` | Feature-gated route; shared-link navigation is part of invoice navigation. |
| Invoice templates | `/templates` → `src/pages/QuickTemplates.jsx` | Currently browser-local persistence; not workspace/server-backed. |
| Items & services | `/service-catalog` → `src/pages/ServiceCatalog.jsx` | Currently service-only and browser-local persistence; no server-backed shared item/service master was found in this entry point. |
| Reminders | `/workspace/reminders` → `ReminderCentre` | Confirmation-first sending for due reminder events; history is also shown in Invoice History. |
| Sales Orders | `WorkspaceSalesDocuments` | Create, confirm/cancel, quote link, invoice link and item-level fulfilment visibility. |
| Delivery Challans | `WorkspaceSalesDocuments` + `WorkspaceFulfilment` | Dispatch metadata, stock reservation/availability, dispatch and received transitions. |
| Credit / Debit Notes | `WorkspaceSalesDocuments` | Source invoice, taxable/tax breakdown, draft-to-issued transition. Existing tax engine is out of scope. |
| Recurring invoices | `WorkspaceRecurringInvoices` | Uses an issued source invoice; schedule generates reviewable drafts and does not auto-issue or auto-send. |
| Contracts / E-Sign | `/workspace/contracts` → `WorkspaceContracts` | Templates, contract versions, approval request and signing-link retrieval after approval. UI explicitly warns that legal requirements vary by country/document type. |

CRM pipelines, marketing campaigns and support tickets currently route under the Customers/CRM area, not the Sell tab. They are not silently being reclassified as Sell modules; this project keeps the scope on the Sell tab and the sales-document flows above.

## Part 1 — confirmed findings and work recorded

1. **Invoice navigation regression fixed on this branch.** The prior navigation incorrectly routed “All” to `/workspace/reminders`, routed “History” to reminder history, and omitted the dedicated “Reminders” tab. Restored the intended destinations:
   - All → `/workspace/sales`
   - Drafts → `/invoice-history?view=drafts`
   - History → `/invoice-history`
   - Shared links → `/invoice-shares`
   - Templates → `/templates`
   - Reminders → `/workspace/reminders`
2. Updated `src/global/tests/workspace-navigation-experience.test.mjs` to assert the correct destinations and prevent the same regression.
3. **Sales Order partial-save recovery:** order creation, address save and quotation linking are separate RPC calls, but the creation RPC is idempotent and the draft remains recoverable. Part 4 adds a draft-detail recovery panel to update addresses and attach an eligible quotation without creating a duplicate. This is a recoverable workflow, not a single database transaction.
4. **Delivery Challan partial-save recovery:** challan creation and dispatch metadata are separate RPC calls. Part 6 adds a draft-challan recovery panel that can safely save the missing dispatch details after a partial failure; dispatch remains disabled until a delivery address is present.
5. **Resolved in Part 4:** `WorkspaceSalesDocuments.load` now includes `canHandleChallans` in its callback dependencies so role changes re-evaluate the stock-availability read. Currency is used by the render/form layer and is not a dependency of that loader.
6. **Invoice payment collection gap:** the invoice desk currently reports that payment-provider collection is not connected in its issue/export feedback. Part 5 must assess existing provider integrations and accurately expose payment status/collection capability; do not claim collection is enabled unless verified.
7. **E-sign boundary:** signature request creation is approval-gated; the signing link is only retrieved after a separate approver action. Preserve that approval boundary and validate expiry, signer identity and evidence.
8. **Tax boundary:** invoice code imports existing global tax integration. No tax implementation, calculation or migration is to be modified by this Sell project.
9. **Workspace isolation:** inspected Sell reads are generally scoped by `workspace_id`; each mutation/RPC still needs server-side role, workspace ownership and audit verification in the relevant Part. Frontend role hiding alone is not a security boundary.
10. **Catalogue composition gap:** `ServiceCatalog` uses the workspace-backed `services` mapper in `src/lib/stores.js`; stock uses the separate workspace-backed `stock` mapper with SKU, barcode, variant, image, quantity, unit, price and low-stock fields. The Sell screen currently exposes services only, while the existing inventory record is separate. Part 2 must unify discovery/selection without creating a duplicate product or stock source.\n11. **Template persistence gap:** `QuickTemplates` likewise reads/writes `KEYS.templates` in browser storage. Verify and move to workspace-scoped server persistence while preserving users’ existing local templates through a safe migration/import path.\n12. **E-sign duplication:** `WorkspaceContracts` has an approval-gated contract signature workflow, while the Operations/Integrations area separately exposes invoice signing links with its own one-time-link and audit claims. Part 9 must map both paths, remove duplication only after compatibility review, and clearly distinguish a basic electronic signature from jurisdiction-specific qualified signatures.\n13. **Existing PR #462 is draft.** Its description says migration replay is required before readiness and that its migrations have not been applied to production. This Sell branch must not treat a preview deployment as proof of production migration/deployment.

## Part 2 — implementation recorded\n\n1. Reworked `/service-catalog` into a unified Sell Items & Services screen with accessible Products & Stock / Services tabs, responsive service cards, service search, validation and clear empty states.\n2. Reused the existing `StockTab` for product CRUD, SKU/barcode, variants, images, units, quantity and low-stock controls. No second product table, inventory RPC or stock movement implementation was introduced.\n3. Confirmed both `stock` and `services` are existing workspace-backed records in `src/lib/stores.js` and the authenticated `workspace-records` Edge Function. Service data is not browser-only.\n4. Added saved product/service selection to quotation lines. Selecting a catalogue record fills the description and workspace-currency rate; manual edits detach the saved catalogue reference. The quotation tax calculation request shape and tax engine were not changed.\n5. Added `src/global/tests/sell-catalog.test.mjs` to cover shared catalogue composition, workspace-backed records, product capability reuse, rate validation and quotation selection.\n\n## Additional audit findings\n\n- **Resolved in Part 3:** removed hard-coded example bank account numbers and replaced them with optional manual payment instructions; the UI explicitly asks users to enter only verified business details.\n- `WorkspaceSalesDocuments.load` still has a dependency list that omits role-derived `canHandleChallans` and currency. This is recorded for the Sales Orders / Delivery Challan parts; it has not been changed in Part 2.\n\n## Part 3 — quotation workflow improvements recorded\n\n1. New quotations now start as **Draft**, rather than being marked Sent before the user has shared them. The existing explicit status control remains available for the user to mark a quotation as sent after sharing.\n2. Replaced four fabricated bank-account examples with an optional payment-instructions field. No unverified bank details are presented as real business data.\n3. Replaced the four-digit timestamp quotation number with a date plus random UUID fragment to reduce collisions between quotations created close together.\n4. Retained the Part 2 product/service catalogue selector in quotation lines; saved catalogue references remain metadata on the quotation line and are not passed into the existing tax calculation payload.\n5. No Tax Engine files, tax calculation code, tax migrations or tax production services were changed.\n\n## Part 4 — Sales Order workflow improvements recorded\n\n1. Sales Order line items can now reuse saved services from the workspace catalogue; the existing stock selector remains the canonical inventory link. Selecting a service fills its description and rate; selecting a stock item fills its available description and, when returned by the stock-availability source, its price.\n2. Draft Sales Orders now expose a recovery panel to edit billing/shipping addresses and link an eligible quotation after a partial multi-step save. These actions update the existing draft and do not create a second order.\n3. Corrected the `WorkspaceSalesDocuments.load` callback dependency to include the role-derived challan permission.\n4. Existing server-side role checks, idempotency fingerprint and stock ownership validation remain the write boundary. No new inventory model or tax calculation was introduced.\n5. Added regression assertions for catalogue reuse, role-dependent loading and interrupted draft recovery.\n\n## Part 5 — invoice catalogue integration recorded\n\n1. Invoice line items now offer saved product and service selection from the existing Main Workspace catalogue. Selecting a record fills the description and workspace-currency rate while preserving the invoice's existing tax fields and calculations.\n2. Invoice stock allocation currently matches products by name in the canonical server workflow. To avoid silently selecting a variant family that cannot be distinguished by that workflow, the invoice picker excludes variant rows and parent products that have variants. The inventory manager remains the source of truth for all variants.\n3. Added regression coverage for product/service selection and variant-safe filtering.\n4. Existing invoice save/issue APIs, official server invoice numbering, draft persistence, PDF and sharing paths remain unchanged. Payment-provider collection is still accurately disclosed as not connected in the current invoice-desk flow; no provider integration is claimed.\n5. No Tax Engine code, tax snapshots, tax rules, tax migrations or tax services were changed.\n\n## Part 6 — Delivery Challan recovery improvements recorded\n\n1. Draft challans now expose a recovery panel to edit delivery address, transporter name/ID, vehicle number and tracking/LR reference. It calls the existing workspace-scoped dispatch-details RPC for the existing challan, so a retry does not create another challan.\n2. The Dispatch action is disabled until a delivery address has been saved, matching the server-side requirement and preventing avoidable failed transitions.\n3. Existing stock reservations, idempotent challan creation, dispatch/received status transitions and role checks remain on the server. No inventory movement or tax logic was replaced.\n4. Added regression coverage for interrupted challan-detail recovery and the delivery-address dispatch guard.\n\n## Part 7 — Credit & Debit Note lifecycle improvements recorded\n\n1. Added a dedicated PDF export helper using the shared Plivex invoice document design. The PDF identifies the correct Credit Note / Debit Note, source invoice, saved taxable amount, saved tax amount, total and current lifecycle status. It validates the persisted breakdown rather than recalculating tax.\n2. Added a PDF action for each note and a Cancel Draft action for draft notes. Existing server-side issue/cancel transitions and audit events remain authoritative.\n3. Existing `main_workspace_create_credit_debit_note_v2` still validates the source invoice, checks the source tax ratio, locks the invoice and enforces remaining credit balance. No tax function or tax calculation was changed.\n4. Added regression coverage for note PDF content, saved breakdown use and draft cancellation.\n\n## Verification ledger

| Check | Result |
|---|---|
| Branch exists | PASS — `feat/sales-ultimate-completion` |
| Sell route/module source inspection | PASS — route map above |
| Invoice navigation correction | PASS — committed on this branch |
| Navigation regression assertions updated | PASS — committed on this branch |
| Local test execution | PENDING — CI ran repository test suites; targeted Sell tests still need direct confirmation |
| Branch CI / browser tests | PENDING — run 50046131137 executed `test:global` successfully on earlier code; latest Parts 3–7 commits need a fresh full run |
| Migration replay / production parity | PENDING — no production migration applied or claimed |
| Tax Engine untouched by Part 1 | PASS — no tax source, tax migration or tax service changed |

## Change history

- `8ff2ba6` — restore intended invoice navigation destinations.
- `71c7351` — update navigation regression assertions.

## Part 1 acceptance

The Sell surface and its current modules/routes have been mapped, cross-cutting risks recorded, and the known invoice-navigation regression repaired with a regression assertion. Part 1 implementation is complete; its final CI/browser acceptance remains pending. Part 2 implementation is recorded above; `test:global` passed on its code commit, with full latest-branch checks pending. Parts 3 and 4 implementation is recorded above; Part 5 invoice catalogue integration, Part 6 challan recovery and Part 7 Credit/Debit Note PDF/cancellation are recorded above. Latest Parts 3–7 changes require a fresh full verification run. Continue to Part 8 on this branch without merging.
