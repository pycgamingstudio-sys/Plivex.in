import test from "node:test";
import assert from "node:assert/strict";
import {
  generateInviteCode,
  generateUserRef,
  generateWorkspaceId,
  parseAndValidateInviteCode,
} from "./workspace.js";

test("workspace and user references use the documented identifier shapes", () => {
  assert.match(generateWorkspaceId(), /^WS-[0-9A-F]+-[0-9A-F]{4}$/);
  assert.match(generateUserRef(), /^USR-[0-9A-F]+-[A-HJ-NP-Z2-9]{6}$/);
});

test("invite codes use a valid role, preserve workspace IDs and carry six random characters", () => {
  const code = generateInviteCode("MNG", "WS-ABC-1234");
  assert.match(code, /^MNG-WS-ABC-1234-[A-HJ-NP-Z2-9]{6}$/);
  assert.deepEqual(parseAndValidateInviteCode(code), {
    rolePrefix: "MNG",
    assignedRole: "MANAGER",
    targetWorkspaceId: "WS-ABC-1234",
    uniqueStamp: code.split("-").at(-1),
    defaultRedirectRoute: "/dashboard/operations",
    appRole: "manager",
  });
});

test("invite parser rejects unknown roles, malformed stamps and empty workspace IDs", () => {
  assert.throws(() => parseAndValidateInviteCode("ROOT-WS-ABC-1234-ABC123"), /Unrecognized role/);
  assert.throws(() => parseAndValidateInviteCode("MNG-WS-ABC-1234-short"), /verification stamp/);
  assert.throws(() => parseAndValidateInviteCode("MNG--ABC123"), /workspace/);
  assert.throws(() => generateInviteCode("ROOT", "WS-ABC-1234"), /role prefix/);
  assert.throws(() => generateInviteCode("MNG", ""), /workspace ID/);
});
