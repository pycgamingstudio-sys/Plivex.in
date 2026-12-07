export const OWNER_CONTROLS_OIDC_AUDIENCE = "https://plivex.in/owner-controls-ingest";
export const OWNER_CONTROLS_OIDC_REPOSITORY = "pycgamingstudio-sys/Plivex.in";
export const OWNER_CONTROLS_OIDC_REF = "refs/heads/main";
export const OWNER_CONTROLS_OIDC_WORKFLOW = "pycgamingstudio-sys/Plivex.in/.github/workflows/owner-health-scan.yml@refs/heads/main";
export const OWNER_CONTROLS_OIDC_WORKFLOWS = Object.freeze([
  OWNER_CONTROLS_OIDC_WORKFLOW,
  "pycgamingstudio-sys/Plivex.in/.github/workflows/owner-browser-scan.yml@refs/heads/main",
  "pycgamingstudio-sys/Plivex.in/.github/workflows/owner-country-operations.yml@refs/heads/main",
  "pycgamingstudio-sys/Plivex.in/.github/workflows/owner-deployment-center.yml@refs/heads/main"
]);

export function isTrustedOwnerControlsWorkflowClaims(claims) {
  if (!claims || typeof claims !== "object" || Array.isArray(claims)) return false;
  return claims.repository === OWNER_CONTROLS_OIDC_REPOSITORY
    && claims.ref === OWNER_CONTROLS_OIDC_REF
    && OWNER_CONTROLS_OIDC_WORKFLOWS.includes(claims.workflow_ref)
    && ["schedule", "workflow_dispatch", "push"].includes(String(claims.event_name));
}
