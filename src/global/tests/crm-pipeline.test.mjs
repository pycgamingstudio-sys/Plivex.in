import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../../components/workspace/WorkspaceCRMPanel.jsx", import.meta.url), "utf8");

test("CRM exposes the full six-stage opportunity pipeline and searchable lead groups", () => {
  for (const stage of ["New Lead", "Qualified", "Proposal", "Negotiation", "Won", "Lost"]) {
    assert.ok(source.includes(stage), `missing CRM stage: ${stage}`);
  }
  assert.match(source, /grouped=useMemo/);
  assert.match(source, /filteredLeads=useMemo/);
  assert.match(source, /Lead pipeline/);
});

test("CRM lead creation persists owner, workspace, currency, score and next follow-up", () => {
  for (const field of ["workspace_id:workspaceId", "currency_code:currency", "next_follow_up_at:", "score,"]) {
    assert.ok(source.includes(field), `missing lead field: ${field}`);
  }
  assert.match(source, /const score=scoreLead\(/);
  assert.match(source, /owner_id:isWorkspaceAdmin\?/);
});

test("CRM activity timeline supports calls, email, meetings, notes and follow-up completion", () => {
  for (const type of ["note", "call", "email", "meeting", "follow_up"]) assert.ok(source.includes(type));
  assert.match(source, /main_workspace_complete_lead_activity/);
  assert.match(source, /completed_at/);
  assert.match(source, /due_at/);
});

test("CRM client and lead mutations remain scoped to the active workspace", () => {
  assert.match(source, /\.eq\("workspace_id",workspaceId\)/);
  assert.match(source, /\.eq\("id",lead\.id\)/);
  assert.match(source, /\.eq\("id",client\.id\)/);
});

const clientPanel = readFileSync(new URL("../../components/workspace/WorkspaceCRMPanel.jsx", import.meta.url), "utf8");
const dashboardCrm = readFileSync(new URL("../../components/dashboard/CrmTab.jsx", import.meta.url), "utf8");
const quotationModal = readFileSync(new URL("../../components/dashboard/sales/QuotationModal.jsx", import.meta.url), "utf8");
const storesSource = readFileSync(new URL("../../lib/stores.js", import.meta.url), "utf8");
const workspaceRecords = readFileSync(new URL("../../../supabase/functions/workspace-records/index.ts", import.meta.url), "utf8");
const workspaceRecordsValidation = readFileSync(new URL("../../../supabase/functions/workspace-records/validation.mjs", import.meta.url), "utf8");
const clientActivityMigration = readFileSync(new URL("../../../supabase/migrations/20261217120000_customer_activity_timeline.sql", import.meta.url), "utf8");

test("Clients directory provides real filters, sorting and safe export in both CRM surfaces", () => {
  for (const source of [clientPanel, dashboardCrm]) {
    assert.match(source, /filterAndSortClients/);
    assert.match(source, /toClientCsv/);
    assert.match(source, /Export CSV/);
    assert.match(source, /companies/);
    assert.match(source, /individuals/);
    assert.match(source, /name-asc/);
  }
});

test("Workspace Clients preserve tenant scoping and expose a customer 360 view", () => {
  assert.match(clientPanel, /\.eq\("workspace_id",workspaceId\)/);
  assert.match(clientPanel, /Customer 360/);
  assert.match(clientPanel, /leads\.filter\(l=>l\.client_id===c\.id\)/);
  assert.match(clientPanel, /findDuplicateClient\(clients,f,f\.id\|\|null\)/);
  assert.match(clientPanel, /mailto:/);
  assert.match(clientPanel, /tel:/);
});

test("client writes use the authenticated workspace records API with a server-side duplicate guard", () => {
  assert.match(clientPanel, /api\.functions\.invoke\("workspaceRecords"/);
  assert.match(workspaceRecords, /findClientDuplicates\(existing, values\)/);
  assert.ok(workspaceRecords.includes("findClientDuplicates(existing, { ...(current || {}), ...values }, body.id)"));
  assert.match(workspaceRecords, /\.eq\("workspace_id", profile\.workspace_id\)/);
  assert.match(workspaceRecordsValidation, /phoneDigits/);
  assert.match(workspaceRecordsValidation, /export function findClientDuplicate/);
});

test("Workspace customer 360 is connected to invoices and quotations by stable client id", () => {
  assert.match(clientPanel, /from\("invoices"\)\.select\([^\n]*client_id/);
  assert.match(clientPanel, /from\("quotations"\)\.select\([^\n]*client_id/);
  assert.match(clientPanel, /invoices\.filter\(i=>i\.client_id===c\.id\)/);
  assert.match(clientPanel, /quotations\.filter\(q=>q\.client_id===c\.id\)/);
  assert.match(clientPanel, /Create invoice/);
  assert.match(clientPanel, /navigate\("\/invoice-builder"\)/);
});

test("client write controls follow the live clients table role policy", () => {
  assert.match(clientPanel, /canManageClients=\["admin","manager"\]\.includes\(user\?\.role\)/);
  assert.match(clientPanel, /if\(!canManageClients\)\{setError/);
  assert.match(clientPanel, /canManageClients&&/);
});

test("client activity timeline migration is workspace-scoped, client-linked and RLS protected", () => {
  assert.match(clientActivityMigration, /create table if not exists public\.workspace_client_activities/);
  assert.match(clientActivityMigration, /foreign key \(workspace_id, client_id\)/);
  assert.match(clientActivityMigration, /alter table public\.workspace_client_activities enable row level security/);
  assert.match(clientActivityMigration, /has_ws_role\(workspace_id/);
  assert.match(clientActivityMigration, /created_by = auth\.uid\(\)/);
});

test("Workspace Clients can log and complete real customer activities", () => {
  assert.match(clientPanel, /from\("workspace_client_activities"\)\.select/);
  assert.match(clientPanel, /from\("workspace_client_activities"\)\.insert/);
  assert.match(clientPanel, /from\("workspace_client_activities"\)\.update/);
  assert.match(clientPanel, /Activity timeline/);
  assert.match(clientPanel, /Log activity/);
  assert.match(clientPanel, /completeClientActivity/);
  assert.match(clientPanel, /created_by:user\.id/);
});

test("customer-origin quotations persist the canonical client ID end to end", () => {
  assert.ok(quotationModal.includes("clientId: initialClient?.id || null"));
  assert.ok(quotationModal.includes("await onSave"));
  assert.ok(clientPanel.includes('table:"quotations"'));
  assert.ok(clientPanel.includes("client_id:quotation.clientId"));
  assert.ok(clientPanel.includes("Create quotation"));
  assert.ok(storesSource.includes("clientId: r.client_id || null"));
  assert.ok(storesSource.includes("client_id: i.clientId || null"));
  assert.ok(workspaceRecords.includes('"client_id"'));
  assert.ok(clientPanel.includes("quotations.filter(q=>q.client_id===c.id)"));
});

test("Dashboard Clients use the authenticated workspace records adapter instead of local-only client writes", () => {
  assert.match(dashboardCrm, /backend as api/);
  assert.match(dashboardCrm, /table: "clients", action: "list"/);
  assert.match(dashboardCrm, /table: "clients", action: clientModal\.id \? "update" : "create"/);
  assert.match(dashboardCrm, /table: "clients", action: "delete"/);
  assert.match(dashboardCrm, /canManageClients = \["admin", "manager"\]/);
  assert.match(dashboardCrm, /clientsLoading/);
  assert.match(dashboardCrm, /setClients\(\(current\) => current\.filter/);
});

test("lead management exposes explainable scoring, useful filters and required loss reasons", () => {
  const leadManagement = readFileSync(new URL("../crm/lead-management.js", import.meta.url), "utf8");
  assert.match(clientPanel, /filterWorkspaceLeads/);
  assert.match(clientPanel, /scoreLead/);
  assert.match(clientPanel, /Filter leads/);
  assert.match(clientPanel, /lost_reason:isLost\?lostReason:null/);
  assert.match(clientPanel, /A lost reason is required/);
  assert.match(clientPanel, /Reason for loss/);
  assert.match(leadManagement, /export function scoreLead/);
  assert.match(leadManagement, /export function filterWorkspaceLeads/);
});

test("lead assignment uses the authenticated admin team directory and preserves existing ownership", () => {
  assert.match(clientPanel, /getWorkspaceTeam/);
  assert.match(clientPanel, /member\.status==="active"&&member\.user_id/);
  assert.match(clientPanel, /isWorkspaceAdmin&&/);
  assert.match(clientPanel, /owner_id:isWorkspaceAdmin\?/);
  assert.match(clientPanel, /owner_id===user\.id\?"You":"Assigned"/);
});
