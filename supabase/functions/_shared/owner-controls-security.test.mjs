import test from "node:test";
import assert from "node:assert/strict";
import { evaluateOwnerControlsAccess } from "./owner-controls-security.mjs";

const ownerId = "2a4c6e80-1234-4abc-9def-0123456789ab";

test("owner access requires configured immutable IDs", () => {
  assert.deepEqual(
    evaluateOwnerControlsAccess({ claims: { aal: "aal2" }, ownerId: "", userId: ownerId }),
    { allowed: false, reason: "not_configured" }
  );
});

test("owner access rejects sessions without MFA assurance", () => {
  assert.deepEqual(
    evaluateOwnerControlsAccess({ claims: { aal: "aal1" }, ownerId, userId: ownerId }),
    { allowed: false, reason: "mfa_required" }
  );
});

test("non-owner identity never receives the MFA enrollment state", () => {
  assert.deepEqual(
    evaluateOwnerControlsAccess({ claims: { aal: "aal1" }, ownerId, userId: "different-auth-user-id" }),
    { allowed: false, reason: "owner_mismatch" }
  );
});

test("owner access compares verified Auth user ID, not email", () => {
  assert.deepEqual(
    evaluateOwnerControlsAccess({ claims: { aal: "aal2", email: "pycgamingstudio@gmail.com" }, ownerId, userId: "different-auth-user-id" }),
    { allowed: false, reason: "owner_mismatch" }
  );
});

test("owner access is granted only for matching Auth user ID at AAL2", () => {
  assert.deepEqual(
    evaluateOwnerControlsAccess({ claims: { aal: "aal2" }, ownerId, userId: ownerId }),
    { allowed: true, reason: "verified" }
  );
});
