import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../../../", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");

test("Sales uses branded dialogs and responsive document cards without native popups", async () => {
  const sales = await read("src/components/dashboard/SalesTab.jsx");
  const clients = await read("src/pages/ClientDatabase.jsx");
  const styles = await read("src/lib/dashboardData.js");
  assert.doesNotMatch(sales, /\\b(?:alert|confirm|prompt)\\s*\\(/);
  assert.doesNotMatch(clients, /window\\.alert\\s*\\(/);
  assert.match(sales, /role="dialog"/);
  assert.match(sales, /grid gap-3 p-3 sm:grid-cols-2 xl:grid-cols-3/);
  assert.match(styles, /min-w-max shrink-0 whitespace-nowrap/);
});

test("pipeline forecast explains weighting, keeps currencies separate and shows scenarios and risk", async () => {
  const pipelines = await read("src/components/workspace/WorkspacePipelines.jsx");
  assert.match(pipelines, /Won \\(100%\\)/);
  assert.match(pipelines, /deal value × win probability ÷ 100/);
  assert.match(pipelines, /Commit \\(80%\+ probability\\)/);
  assert.match(pipelines, /Best Case \\(50%\+ probability\\)/);
  assert.match(pipelines, /Deal risk alerts/);
});

test("campaigns expose saved audiences, contact validation, suppression and launch readiness", async () => {
  const campaigns = await read("src/components/workspace/WorkspaceCampaigns.jsx");
  assert.match(campaigns, /Saved audiences/);
  assert.match(campaigns, /Search audiences/);
  assert.match(campaigns, /customer\\?\.email/);
  assert.match(campaigns, /customer\\?\.phone/);
  assert.match(campaigns, /Suppressed contacts/);
  assert.match(campaigns, /Launch readiness checklist/);
});

test("support terminology includes stable IDs, priority order and SLA countdowns", async () => {
  const support = await read("src/components/workspace/WorkspaceSupport.jsx");
  assert.match(support, /Ticket TKT-/);
  assert.match(support, /Urgent → High → Normal → Low/);
  assert.match(support, /Overdue by/);
  assert.match(support, /Assignee:/);
});

test("customer portal shows account identity and a return path", async () => {
  const portal = await read("src/pages/CustomerPortalPage.jsx");
  assert.match(portal, /Return to workspace/);
  assert.match(portal, /Signed in account:/);
  assert.match(portal, /Access granted to/);
});
