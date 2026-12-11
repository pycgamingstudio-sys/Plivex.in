import test from "node:test";
import assert from "node:assert/strict";
import { assertNovaLearningOwner } from "./assistant-learning-owner.mjs";

test("allows only the configured owner with active admin role", () => {
  assert.doesNotThrow(() => assertNovaLearningOwner({ user: { id: "owner-1" }, role: "admin" }, "owner-1"));
});

test("fails closed when owner configuration is missing", () => {
  assert.throws(() => assertNovaLearningOwner({ user: { id: "owner-1" }, role: "admin" }, ""), { message: "ACCESS_DENIED" });
});

test("rejects other users and non-admin workspace roles", () => {
  assert.throws(() => assertNovaLearningOwner({ user: { id: "member-1" }, role: "admin" }, "owner-1"), { message: "ACCESS_DENIED" });
  assert.throws(() => assertNovaLearningOwner({ user: { id: "owner-1" }, role: "manager" }, "owner-1"), { message: "ACCESS_DENIED" });
});
