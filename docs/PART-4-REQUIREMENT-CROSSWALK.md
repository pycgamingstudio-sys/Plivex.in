# Part 4 requirement crosswalk

The row numbers match the [52-workstream delivery tracker](PART-4-MASTER-DELIVERY-TRACKER.md), which carries the current status and outstanding acceptance for each requirement. The ownership column identifies the repository entry point or operator runbook. The database column cites a representative migration when the workflow has a database boundary. The verification column identifies a relevant automated test or workflow. Use the delivery tracker to see which acceptance scenarios are still open.

| # | Requirement | Owning implementation or runbook | Database boundary | Automated verification |
|---:|---|---|---|---|
| 1 | Inventory and baseline | `scripts/report-blueprint-baseline.mjs` | `supabase/recovered_remote_migrations/manifest.json` | `scripts/report-blueprint-baseline.test.mjs` |
| 2 | Competitive workflow gaps | `docs/PLIVEX-BLUEPRINT-GAP-CLOSURE.md` | — | `scripts/verify-delivery-tracker.test.mjs` |
| 3 | Main Workspace | `src/App.jsx` | `supabase/migrations/20261118121500_plivex_one_workspace_settings.sql` | `tests/e2e/workspace-onboarding.spec.mjs` |
| 4 | Desktop and mobile navigation | `src/pages/Dashboard.jsx` | — | `src/global/tests/workspace-navigation-experience.test.mjs` |
| 5 | Industry workflows | `src/lib/workspace-industry-templates.js` | — | `tests/e2e/workspace-onboarding.spec.mjs` |
| 6 | Private documents and retention | `src/components/workspace/WorkspaceStage3Center.jsx` | `supabase/migrations/20261129100002_stage3_document_retention_archive.sql` | `supabase/tests/stage3-retention-archive.integration.sql` |
| 7 | Sales documents | `src/components/workspace/WorkspaceSalesDocuments.jsx` | `supabase/migrations/20261123032023_main_workspace_sales_documents_management.sql` | `supabase/tests/global-quotations.integration.sql` |
| 8 | CRM and leads | `src/components/workspace/WorkspaceCRMPanel.jsx` | `supabase/migrations/20261204150000_main_workspace_crm_contact_match.sql` | `supabase/tests/main-workspace-crm-conversion.integration.sql` |
| 9 | Customer and supplier records | `src/components/workspace/WorkspaceCRMPanel.jsx` | `supabase/migrations/20261130120000_part1_verified_customer_portal.sql` | `supabase/tests/main-workspace-party-portals.integration.sql` |
| 10 | Onboarding and discovery | `src/components/global/UnifiedWorkspaceOnboarding.jsx` | `supabase/migrations/20261118160000_plivex_one_mandatory_legacy_onboarding.sql` | `tests/e2e/workspace-onboarding.spec.mjs` |
| 11 | Tax rule publication | `src/components/global/PlatformTaxPublisherCard.jsx` | `supabase/migrations/20261130110000_global_tax_fractional_basis_point_publication.sql` | `supabase/functions/_shared/tax/supabase-tax-rule-resolver_test.ts` |
| 12 | Seven-country localization | `src/components/global/WorkspaceCountrySettings.jsx` | `supabase/migrations/20261118121500_plivex_one_workspace_settings.sql` | `src/global/tests/seven-country-tax-currency-matrix.test.mjs` |
| 13 | GST and TDS | `src/components/workspace/WorkspaceIndiaComplianceRecords.jsx` | `supabase/migrations/20261128130000_main_workspace_india_compliance_records.sql` | `supabase/tests/india-compliance-records.integration.sql` |
| 14 | GSTR-1 | `src/components/workspace/WorkspaceGSTCompliance.jsx` | — | `src/global/tests/gstr1-draft.test.mjs` |
| 15 | GSTR-2B and ITC | `src/components/workspace/WorkspaceGSTCompliance.jsx` | `supabase/migrations/20261129100000_main_workspace_gstr2b_validation_and_itc_review.sql` | `supabase/tests/main-workspace-gstr2b.integration.sql` |
| 16 | GSTR-3B and calendar | `src/components/workspace/WorkspaceGSTCompliance.jsx` | — | `src/global/tests/gst-qrmp-calendar.test.mjs` |
| 17 | E-invoice and e-way bill | `docs/india-compliance-provider-setup.md` | `supabase/migrations/20261128130000_main_workspace_india_compliance_records.sql` | `supabase/tests/india-compliance-records.integration.sql` |
| 18 | Double-entry posting | `src/components/workspace/WorkspaceAccountingReports.jsx` | `supabase/migrations/20261130244000_part2_accounting_reversals_and_reports.sql` | `supabase/tests/global-accounting.integration.sql` |
| 19 | Chart of accounts and ledger | `src/components/workspace/WorkspaceAccountingReports.jsx` | `supabase/migrations/20261128150000_main_workspace_accounting_reports.sql` | `supabase/tests/main-workspace-accounting-reports.integration.sql` |
| 20 | Bank reconciliation | `src/components/workspace/WorkspaceBankAccounting.jsx` | `supabase/migrations/20261123033332_main_workspace_bank_fx_matching_hardening.sql` | `supabase/tests/main-workspace-bank-pdf.integration.sql` |
| 21 | Financial statements | `src/components/workspace/WorkspaceAccountingReports.jsx` | `supabase/migrations/20261128150000_main_workspace_accounting_reports.sql` | `supabase/tests/main-workspace-accounting-reports.integration.sql` |
| 22 | Cash flow and ageing | `src/components/workspace/WorkspaceAccountingReports.jsx` | `supabase/migrations/20261204145108_main_workspace_ageing_unapplied_credits.sql` | `supabase/tests/main-workspace-cashflow-forecast.integration.sql` |
| 23 | Payments and allocations | `src/components/workspace/WorkspaceBankAccounting.jsx` | `supabase/migrations/20261130244000_part2_accounting_reversals_and_reports.sql` | `supabase/tests/global-invoice-ledger.integration.sql` |
| 24 | Invoice and quotation taxes | `src/components/dashboard/sales/QuotationModal.jsx` and `src/components/invoice/GlobalTaxEditor.jsx` | `supabase/migrations/20261206051000_main_workspace_quotation_tax_estimate.sql` | `supabase/functions/workspace-quotation-tax/index_test.ts` and `supabase/tests/global-invoice-tax.integration.sql` |
| 25 | Warehouses | `src/components/dashboard/IndiaPart4Tab.jsx` | — | `src/global/tests/premium-warehouse-workspace.test.mjs` |
| 26 | Batch and serial tracking | `src/components/workspace/WorkspaceSerialTraceability.jsx` | `supabase/migrations/20261204154005_main_workspace_serial_registration_atomicity.sql` | `supabase/tests/main-workspace-sales-documents.integration.sql` |
| 27 | Stock transfers | `src/components/dashboard/IndiaPart4Tab.jsx` | — | `src/global/tests/part2-transfer-status-and-batch-dates.test.mjs` |
| 28 | Purchase orders and receipts | `src/components/dashboard/IndiaPart4Tab.jsx` | `supabase/migrations/20261130100000_part1_procurement_three_way_match.sql` | `src/global/tests/purchase-order-idempotency.test.mjs` |
| 29 | Supplier portal | `supabase/functions/workspace-supplier-portal/index.ts` | `supabase/migrations/20261123032231_main_workspace_supplier_onboarding_portal.sql` | `supabase/tests/main-workspace-party-portals.integration.sql` |
| 30 | Fulfilment | `src/components/workspace/WorkspaceFulfilment.jsx` | `supabase/migrations/20261206052000_main_workspace_fulfilment_returns.sql` | `supabase/tests/main-workspace-sales-documents.integration.sql` |
| 31 | Roles and permissions | `src/pages/TeamManagement.jsx` | `supabase/migrations/20261130101110_enterprise_workspace_team_rbac.sql` | `supabase/tests/team-rbac.sql` |
| 32 | Branches and entities | `src/components/workspace/WorkspaceEntityReports.jsx` | `supabase/migrations/20261206053000_main_workspace_entity_reporting.sql` | `supabase/tests/main-workspace-entity-and-automation.integration.sql` |
| 33 | Approval workflows | `supabase/functions/workspace-approvals/index.ts` | `supabase/migrations/20261130270000_part3_approval_entitlement_document_versioning.sql` | `supabase/tests/part3-approval-entitlement-document-versioning.integration.sql` |
| 34 | Delegation | `supabase/functions/workspace-approvals/index.ts` | `supabase/migrations/20261130270000_part3_approval_entitlement_document_versioning.sql` | `src/global/tests/permission-delegation.test.mjs` |
| 35 | Audit and export | `supabase/functions/global-export/index.ts` | `supabase/migrations/20261116120000_global_enterprise_controls.sql` | `supabase/tests/global-enterprise-controls.integration.sql` |
| 36 | Automation engine | `supabase/functions/workspace-stage3/index.ts` | `supabase/migrations/20261206054000_main_workspace_automation_lead_approval.sql` | `supabase/tests/main-workspace-entity-and-automation.integration.sql` |
| 37 | API and webhooks | `docs/public-api-v1.md` | `supabase/migrations/20261128150002_stage3_public_api_lead_write_scope.sql` | `supabase/functions/_shared/public-api-contract_test.ts` |
| 38 | MCP access boundary | `supabase/functions/workspace-platform/index.ts` | `supabase/migrations/20261128130002_stage3_integration_automation_vault_foundation.sql` | `supabase/functions/_shared/public-api-contract_test.ts` |
| 39 | Entitlement registry | `src/lib/plans.js` | `supabase/migrations/20261130270000_part3_approval_entitlement_document_versioning.sql` | `supabase/tests/part3-approval-entitlement-document-versioning.integration.sql` |
| 40 | Free plan | `src/lib/plans.js` | `supabase/migrations/20261130270000_part3_approval_entitlement_document_versioning.sql` | `supabase/tests/part3-approval-entitlement-document-versioning.integration.sql` |
| 41 | Basic plan | `src/lib/plans.js` | `supabase/migrations/20261130270000_part3_approval_entitlement_document_versioning.sql` | `supabase/tests/part3-approval-entitlement-document-versioning.integration.sql` |
| 42 | Pro plan | `src/lib/plans.js` | `supabase/migrations/20261130270000_part3_approval_entitlement_document_versioning.sql` | `supabase/tests/part3-approval-entitlement-document-versioning.integration.sql` |
| 43 | Enterprise contract model | `supabase/migrations/20261130270000_part3_approval_entitlement_document_versioning.sql` | `supabase/migrations/20261130270000_part3_approval_entitlement_document_versioning.sql` | `supabase/tests/part3-approval-entitlement-document-versioning.integration.sql` |
| 44 | Grandfathering | `docs/PART-4-IMPLEMENTATION-GOVERNANCE.md` | `supabase/migrations/20261205010956_main_workspace_grandfathered_contract_review.sql` | `supabase/tests/part3-approval-entitlement-document-versioning.integration.sql` |
| 45 | Commercial engine | `src/lib/paywall.jsx` | `supabase/migrations/20261130270000_part3_approval_entitlement_document_versioning.sql` | `src/global/tests/commercial-pricing.test.mjs` |
| 46 | FX and multi-currency | `src/components/workspace/WorkspaceEntityReports.jsx` | `supabase/migrations/20261206055000_main_workspace_fx_close_reconciliation.sql` | `supabase/tests/main-workspace-entity-and-automation.integration.sql` |
| 47 | Consolidated reporting | `src/components/workspace/WorkspaceEntityReports.jsx` | `supabase/migrations/20261206053000_main_workspace_entity_reporting.sql` | `supabase/tests/main-workspace-entity-and-automation.integration.sql` |
| 48 | Security remediation | `docs/architecture/audits/2026-11-30-live-supabase-security-and-migration-baseline.md` | `supabase/migrations/20261130280000_part4_service_only_rls_deny_policies.sql` | `supabase/tests/part4-security-boundaries.integration.sql` |
| 49 | Reliability and monitoring | `docs/stage3-integrations.md` | `supabase/migrations/20261128130002_stage3_integration_automation_vault_foundation.sql` | `supabase/tests/stage3-foundation.integration.sql` |
| 50 | Backup and restore | `.github/workflows/verify-production-backup-restore.yml` | — | `scripts/verify-migration-replay.mjs` |
| 51 | Release and rollback | `docs/PART-4-IMPLEMENTATION-GOVERNANCE.md` | — | `scripts/verify-migration-replay.mjs` |
| 52 | Production acceptance | `docs/PART-4-IMPLEMENTATION-GOVERNANCE.md` | — | — |
