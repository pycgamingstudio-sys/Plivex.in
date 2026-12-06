export const AGTI_SOURCE_WATCH_OIDC_AUDIENCE = "https://plivex.in/agti-source-watch";
export const AGTI_SOURCE_WATCH_OIDC_REPOSITORY = "pycgamingstudio-sys/Plivex.in";
export const AGTI_SOURCE_WATCH_OIDC_REF = "refs/heads/main";
export const AGTI_SOURCE_WATCH_OIDC_WORKFLOW = "pycgamingstudio-sys/Plivex.in/.github/workflows/agti-official-source-watch.yml@refs/heads/main";

export function isTrustedAgtiSourceWatchClaims(claims) {
  if (!claims || typeof claims !== "object" || Array.isArray(claims)) return false;
  return claims.repository === AGTI_SOURCE_WATCH_OIDC_REPOSITORY
    && claims.ref === AGTI_SOURCE_WATCH_OIDC_REF
    && claims.workflow_ref === AGTI_SOURCE_WATCH_OIDC_WORKFLOW
    && ["schedule", "workflow_dispatch", "push"].includes(String(claims.event_name));
}
