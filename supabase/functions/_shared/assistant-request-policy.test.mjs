import test from "node:test";
import assert from "node:assert/strict";
import { getAssistantRequestPolicy } from "./assistant-request-policy.mjs";

test("general chat in a Global workspace skips all business-record lookups", () => {
  const policy = getAssistantRequestPolicy({ isGlobalWorkspace: true });
  assert.equal(policy.loadGlobalContext, false);
  assert.equal(policy.simpleConversationalTurn, true);
  assert.equal(policy.thinkingLevel, "low");
  assert.equal(policy.maxOutputTokens, 1200);
});

test("greetings and general questions use the fast response profile", () => {
  const policy = getAssistantRequestPolicy({});
  assert.equal(policy.simpleConversationalTurn, true);
  assert.equal(policy.thinkingLevel, "low");
});

test("business data questions load context and retain medium reasoning", () => {
  const policy = getAssistantRequestPolicy({
    isGlobalWorkspace: true,
    needsGlobalFinanceContext: true,
    needsWorkspaceContext: true,
  });
  assert.equal(policy.loadGlobalContext, true);
  assert.equal(policy.simpleConversationalTurn, false);
  assert.equal(policy.thinkingLevel, "medium");
  assert.equal(policy.maxOutputTokens, 1800);
});

test("image requests do not use the lightweight plain-chat profile", () => {
  const policy = getAssistantRequestPolicy({ hasImage: true });
  assert.equal(policy.simpleConversationalTurn, false);
  assert.equal(policy.thinkingLevel, "medium");
});

test("purchasing context is retained for inventory workflows", () => {
  const policy = getAssistantRequestPolicy({ needsPurchasingContext: true });
  assert.equal(policy.simpleConversationalTurn, false);
  assert.equal(policy.maxOutputTokens, 1800);
});

test("supplier-only Global queries load the authenticated supplier context", () => {
  const result = getAssistantRequestPolicy({ isGlobalWorkspace: true, needsGlobalSupplierContext: true });
  assert.equal(result.needsGlobalContext, true);
  assert.equal(result.loadGlobalContext, true);
  assert.equal(result.simpleConversationalTurn, false);
});

test("stock transfer requests load authenticated warehouse and inventory context", () => {
  const result = getAssistantRequestPolicy({ isGlobalWorkspace: true, needsGlobalTransferContext: true });
  assert.equal(result.loadGlobalContext, true);
  assert.equal(result.simpleConversationalTurn, false);
});

test("branch requests load authenticated Main Workspace branch context", () => {
  const result = getAssistantRequestPolicy({ isGlobalWorkspace: true, needsGlobalBranchContext: true });
  assert.equal(result.loadGlobalContext, true);
  assert.equal(result.simpleConversationalTurn, false);
});

test("member permission requests load the protected Main Workspace member context", () => {
  const result = getAssistantRequestPolicy({ isGlobalWorkspace: true, needsGlobalMemberContext: true });
  assert.equal(result.loadGlobalContext, true);
  assert.equal(result.simpleConversationalTurn, false);
});

test("approval requests load the Main Workspace approval and source-record context", () => {
  const result = getAssistantRequestPolicy({ isGlobalWorkspace: true, needsGlobalApprovalContext: true });
  assert.equal(result.loadGlobalContext, true);
  assert.equal(result.simpleConversationalTurn, false);
});

test("approval request preparation loads the source invoice and expense context", () => {
  const result = getAssistantRequestPolicy({ isGlobalWorkspace: true, needsGlobalApprovalSourceContext: true });
  assert.equal(result.loadGlobalContext, true);
  assert.equal(result.simpleConversationalTurn, false);
});


test("single business writes use the business profile, not lightweight chat", () => {
  const policy = getAssistantRequestPolicy({ intentCount: 1, hasWriteIntent: true });
  assert.equal(policy.requestClass, "business");
  assert.equal(policy.thinkingLevel, "medium");
  assert.equal(policy.maxOutputTokens, 1800);
});

test("compound intents are routed to the multi-step reasoning profile", () => {
  const policy = getAssistantRequestPolicy({ intentCount: 2, hasWriteIntent: true });
  assert.equal(policy.requestClass, "multi_step");
  assert.equal(policy.multiStepTurn, true);
  assert.equal(policy.thinkingLevel, "high");
  assert.equal(policy.maxOutputTokens, 4096);
});

test("analytics requests receive the expanded multi-step reasoning profile without write intents", () => {
  const policy = getAssistantRequestPolicy({ needsAnalytics: true });
  assert.equal(policy.requestClass, "multi_step");
  assert.equal(policy.multiStepTurn, true);
  assert.equal(policy.simpleConversationalTurn, false);
  assert.equal(policy.thinkingLevel, "high");
  assert.equal(policy.maxOutputTokens, 4096);
});

test("multi-step purchasing workflows receive the expanded reasoning profile", () => {
  const policy = getAssistantRequestPolicy({ needsPurchasingContext: true, hasWriteIntent: true, intentCount: 1 });
  assert.equal(policy.requestClass, "multi_step");
  assert.equal(policy.maxOutputTokens, 4096);
});

test("loads Global context for procurement-only analytics requests", () => {
  const policy = getAssistantRequestPolicy({ isGlobalWorkspace: true, needsGlobalProcurementContext: true });
  assert.equal(policy.needsGlobalContext, true);
  assert.equal(policy.loadGlobalContext, true);
  assert.equal(policy.requestClass, "business");
});

test("an operations review loads Main Workspace analytics without requiring an accounting keyword", () => {
  const current = getAssistantRequestPolicy({ isGlobalWorkspace: true, needsAnalytics: true });
  assert.equal(current.loadGlobalContext, true);
  assert.equal(current.requestClass, "multi_step");
  assert.equal(current.thinkingLevel, "high");
  assert.equal(current.maxOutputTokens, 2600);
  assert.equal(getAssistantRequestPolicy({ needsAnalytics: true }).loadGlobalContext, false);
});

test("complex analytics and compound turns have enough bounded output budget for structured results", () => {
  const policy = getAssistantRequestPolicy({ needsAnalytics: true, intentCount: 3, hasWriteIntent: true });
  assert.equal(policy.requestClass, "multi_step");
  assert.equal(policy.thinkingLevel, "high");
  assert.equal(policy.maxOutputTokens, 4096);
});
