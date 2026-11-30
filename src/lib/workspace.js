// Workspace identifiers and role-prefixed invite tokens.
// Invite material is generated with a cryptographically secure random source;
// these client-side codes are routing hints, never an authorization boundary.

const HEX = "0123456789ABCDEF";
const ALNUM = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomFrom(chars, length) {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi || typeof cryptoApi.getRandomValues !== "function") {
    throw new Error("A cryptographically secure random source is required to generate workspace identifiers or invite codes.");
  }

  // Rejection sampling avoids modulo bias when mapping random bytes to an alphabet.
  const limit = Math.floor(256 / chars.length) * chars.length;
  let output = "";
  while (output.length < length) {
    const remaining = length - output.length;
    const bytes = new Uint8Array(Math.max(remaining * 2, 8));
    cryptoApi.getRandomValues(bytes);
    for (const byte of bytes) {
      if (byte < limit) output += chars[byte % chars.length];
      if (output.length === length) break;
    }
  }
  return output;
}

// Workspace ID: WS-[TIMESTAMP_HEX]-[RANDOM_4_HEX].
export const generateWorkspaceId = () =>
  `WS-${Date.now().toString(16).toUpperCase()}-${randomFrom(HEX, 4)}`;

// User reference: USR-[TIMESTAMP_HEX]-[RANDOM_6_ALPHANUMERIC].
export const generateUserRef = () =>
  `USR-${Date.now().toString(16).toUpperCase()}-${randomFrom(ALNUM, 6)}`;

// App RBAC role ↔ invite-token role prefix.
export const ROLE_TO_PREFIX = { manager: "MNG", employee: "S", storekeeper: "SHOP", accountant: "A" };
export const PREFIX_TO_APP_ROLE = { S: "employee", A: "accountant", SHOP: "storekeeper", MNG: "manager", CA: "accountant" };

export const TOKEN_ROLE_TO_APP_ROLE = {
  SALES_EXECUTIVE: "employee",
  ACCOUNTANT: "accountant",
  SHOPKEEPER: "storekeeper",
  MANAGER: "manager",
  CA_AUDITOR: "accountant",
};

// [ROLE_PREFIX]-[WORKSPACE_ID]-[SIX_CHARACTER_RANDOM_STAMP].
export const generateInviteCode = (rolePrefix, workspaceId) => {
  const prefix = String(rolePrefix || "S").toUpperCase();
  const normalizedWorkspaceId = String(workspaceId || "").trim();
  if (!Object.hasOwn(PREFIX_TO_APP_ROLE, prefix)) throw new Error("Unsupported invite role prefix");
  if (!normalizedWorkspaceId || normalizedWorkspaceId.includes("-" ) && normalizedWorkspaceId.split("-").some((part) => !part)) {
    throw new Error("A valid workspace ID is required to generate an invite code");
  }
  return `${prefix}-${normalizedWorkspaceId}-${randomFrom(ALNUM, 6)}`;
};

const ROLE_CONFIG = {
  S: { role: "SALES_EXECUTIVE", redirectRoute: "/dashboard/sales-crm" },
  A: { role: "ACCOUNTANT", redirectRoute: "/dashboard/accounting" },
  SHOP: { role: "SHOPKEEPER", redirectRoute: "/dashboard/pos-billing" },
  MNG: { role: "MANAGER", redirectRoute: "/dashboard/operations" },
  CA: { role: "CA_AUDITOR", redirectRoute: "/dashboard/compliance" },
};

export function parseAndValidateInviteCode(inviteCode) {
  if (typeof inviteCode !== "string" || !inviteCode.trim()) {
    throw new Error("Invalid invite code format");
  }

  const parts = inviteCode.trim().split("-");
  if (parts.length < 3) throw new Error("Malformed invite code sequence");

  const prefix = parts[0].toUpperCase();
  const workspaceId = parts.slice(1, -1).join("-");
  const uniqueStamp = parts.at(-1).toUpperCase();
  const matchedConfig = ROLE_CONFIG[prefix];

  if (!matchedConfig) throw new Error("Unrecognized role prefix in invite code");
  if (!workspaceId || !/^[A-HJ-NP-Z2-9]{6}$/.test(uniqueStamp)) {
    throw new Error("Invalid invite code workspace or verification stamp");
  }

  return {
    rolePrefix: prefix,
    assignedRole: matchedConfig.role,
    targetWorkspaceId: workspaceId,
    uniqueStamp,
    defaultRedirectRoute: matchedConfig.redirectRoute,
    appRole: TOKEN_ROLE_TO_APP_ROLE[matchedConfig.role],
  };
}
