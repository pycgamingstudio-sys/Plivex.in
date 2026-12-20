import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { planArtwork, getFeatureBranding, isWorkspaceBrandingPath, resolveBrandingPlan } from "../../lib/planBranding.js";
import { accessForScope, brandingAccessForScope, createAccessRequestSlot, getWorkspaceAccessScope, normalizeAccessStatus } from "../../lib/verifiedAccess.js";

const now = Date.parse("2026-12-05T00:00:00Z");
const expiresAt = "2026-12-06T00:00:00Z";
const workspace = getWorkspaceAccessScope("account", "workspace");
const anotherWorkspace = getWorkspaceAccessScope("account", "another-workspace");

test("only verified unexpired paid entitlements get branding", () => {
  for (const plan of ["basic", "plus", "pro", "business", "enterprise"]) {
    const input = { plan, expiresAt, verified: true, now };
    assert.equal(resolveBrandingPlan(input), plan);
    assert.equal(resolveBrandingPlan({ ...input, verified: false }), "free");
    assert.equal(resolveBrandingPlan({ ...input, now: Date.parse(expiresAt) }), "free");
    assert.equal(resolveBrandingPlan({ ...input, expiresAt: null }), "free");
    assert.equal(resolveBrandingPlan({ ...input, expiresAt: "unknown" }), "free");
  }
  assert.equal(resolveBrandingPlan({ plan: "free", expiresAt, verified: true, now }), "free");
});

test("verified plan status follows server replacements for upgrades, downgrades, renewals and expiry", () => {
  const statuses = [
    { plan: "free", pendingPayment: true },
    { plan: "basic", expiresAt },
    { plan: "basic", expiresAt, failedPendingUpgrade: true },
    { plan: "pro", planId: "enterprise_yearly", expiresAt, cancelAtPeriodEnd: true },
    { plan: "pro", expiresAt: "2027-12-06T00:00:00Z" },
    { plan: "basic", expiresAt, startedAt: "2026-12-05T00:00:00Z" },
    { plan: "free" },
  ];
  assert.deepEqual(statuses.map((status) => {
    const active = accessForScope({ scope: workspace, status: normalizeAccessStatus(status) }, workspace, now);
    return resolveBrandingPlan({ ...active, verified: true, now });
  }), ["free", "basic", "basic", "pro", "pro", "basic", "free"]);
  assert.equal(normalizeAccessStatus({ isPremium: true, expiresAt }).plan, "free");
});

test("logout, account and workspace switches and expired responses cannot reuse access", () => {
  const status = normalizeAccessStatus({ tier: "pro", expires_at: expiresAt, features: { team: true } });
  const snapshot = { scope: workspace, status };
  assert.equal(accessForScope(snapshot, workspace, now).plan, "pro");
  assert.equal(accessForScope(snapshot, anotherWorkspace, now).plan, "free");
  assert.equal(accessForScope(snapshot, getWorkspaceAccessScope("different-account", "workspace"), now).plan, "free");
  assert.equal(accessForScope(snapshot, "", now).plan, "free");
  assert.deepEqual(accessForScope(snapshot, workspace, Date.parse(expiresAt)).features, {});
  assert.equal(accessForScope({ scope: workspace, status: null }, workspace, now).plan, "free");
});

test("a late poll cannot overwrite a newer checkout refresh or cross a workspace remount", () => {
  const previousWorkspace = createAccessRequestSlot();
  const poll = previousWorkspace.begin();
  const paymentRefresh = previousWorkspace.begin();
  assert.equal(poll.controller.signal.aborted, true);
  assert.equal(previousWorkspace.isCurrent(poll), false);
  previousWorkspace.finish(poll);
  assert.equal(previousWorkspace.isCurrent(paymentRefresh), true);
  previousWorkspace.close();
  const newWorkspace = createAccessRequestSlot();
  const initialRefresh = newWorkspace.begin();
  assert.equal(paymentRefresh.controller.signal.aborted, true);
  assert.equal(previousWorkspace.isCurrent(paymentRefresh), false);
  assert.equal(previousWorkspace.begin(), null);
  assert.equal(newWorkspace.isCurrent(initialRefresh), true);
});

test("feature badges use the minimum allowed plan in the authenticated entitlement catalogue", () => {
  const row = (plan, feature, allowed = true) => ({ plan, feature, allowed });
  const catalog = [
    row("free", "save"), row("basic", "save"), row("pro", "save"),
    row("free", "lead_pipeline", false), row("basic", "lead_pipeline"), row("pro", "lead_pipeline"),
    row("basic", "team", false), row("pro", "team"), row("pro", "gstr1_export"),
  ];
  assert.equal(getFeatureBranding(catalog, "lead_pipeline"), "basic");
  assert.equal(getFeatureBranding(catalog, "team_management"), "pro");
  assert.equal(getFeatureBranding(catalog, "gstr1"), "pro");
  assert.equal(getFeatureBranding(catalog, "save"), null);
  assert.equal(getFeatureBranding(catalog, "enterprise-controls"), null);
  assert.equal(getFeatureBranding([], "team"), null);
});

test("the same route branding boundary covers all Main Workspace countries and keeps public pages neutral", () => {
  for (const path of ["/", "/workspace/dashboard", "/platform/security", "/invoice-builder", "/nova"]) {
    assert.equal(isWorkspaceBrandingPath(path), true, path);
  }
  for (const path of ["/register", "/PRICING/", "/privacy-policy", "/payment-result", "/i/invoice", "/sign/doc", "/supplier-onboarding/link"]) {
    assert.equal(isWorkspaceBrandingPath(path), false, path);
  }
});

test("the paywall compatibility API ignores client plan data and uses the verified access refresh", () => {
  const source = readFileSync(new URL("../../lib/paywall.jsx", import.meta.url), "utf8");
  assert.match(source, /const applySubscription = refreshAccessStatus;/);
  assert.match(source, /upgrade: applySubscription/);
});

test("transient failure retains only bounded same-workspace branding, never entitlements", () => {
  const snapshot = { scope: workspace, status: null, brandingStatus: { plan: "pro", expiresAt }, brandingUntil: now + 120000 };
  assert.equal(accessForScope(snapshot, workspace, now).plan, "free");
  assert.equal(brandingAccessForScope(snapshot, workspace, now).plan, "pro");
  assert.equal(brandingAccessForScope(snapshot, anotherWorkspace, now).plan, "free");
  assert.equal(brandingAccessForScope(snapshot, workspace, now + 120000).plan, "free");
  assert.equal(brandingAccessForScope({...snapshot, brandingUntil: Date.parse(expiresAt)+1}, workspace, Date.parse(expiresAt)).plan, "free");
});

test("paid artwork resolves to the approved files in every context", () => {
  for (const [tier, asset] of Object.entries({plus:"basic-transparent-192.webp",pro:"pro-transparent-192.webp",business:"business-transparent-192.webp",enterprise:"enterprise-transparent-192.webp"})) {
    assert.equal(planArtwork(tier,"transparent",192),"/plan-branding/"+asset);
    assert.ok(readFileSync(new URL("../../../public/plan-branding/"+asset,import.meta.url)).length);
  }
});

test("all four paid loaders follow the verified workspace and clear on expiry", () => {
  for (const plan of ["plus","pro","business","enterprise"]) {
    const status = normalizeAccessStatus({plan,planVersion:2,expiresAt});
    const snapshot = {scope:workspace,brandingStatus:status,brandingUntil:Date.parse(expiresAt)};
    const visible = (scope, time) => resolveBrandingPlan({...brandingAccessForScope(snapshot,scope,time),verified:true,now:time});
    assert.equal(visible(workspace,now),plan);
    assert.equal(visible(anotherWorkspace,now),"free");
    assert.equal(visible(workspace,Date.parse(expiresAt)),"free");
  }
  for (const path of ["/sign-in","/customer-portal","/lead-form/x","/sign-contract/x","/unsubscribe/x"]) {
    assert.equal(isWorkspaceBrandingPath(path),false);
  }
});
