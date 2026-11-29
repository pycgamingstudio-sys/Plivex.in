const circuits = new Map();
const FAILURE_THRESHOLD = 2;
const COOLDOWN_MS = 30_000;
const RATE_LIMIT_COOLDOWN_MS = 15 * 60_000;
const CONFIGURATION_COOLDOWN_MS = 5 * 60_000;
const MAX_PROVIDER_COOLDOWN_MS = 24 * 60 * 60_000;
const TRANSIENT_STATUSES = new Set([408, 409, 425, 429]);

function getCircuitKey(provider, model = null) {
  return model ? `${String(provider)}:${String(model)}` : String(provider);
}

function acquireKey(key, now) {
  const state = circuits.get(key);
  if (!state?.openUntil) return true;
  if (now < state.openUntil || state.probeInFlight) return false;
  state.probeInFlight = true;
  return true;
}

function recordFailureForKey(key, status, now, retryAfterSeconds) {
  const state = circuits.get(key) || { failures: 0, openUntil: 0, probeInFlight: false };
  const code = Number(status);
  if ([401, 402, 403].includes(code)) {
    state.failures = FAILURE_THRESHOLD;
    state.openUntil = now + CONFIGURATION_COOLDOWN_MS;
    state.probeInFlight = false;
    circuits.set(key, state);
    return;
  }
  const transient = TRANSIENT_STATUSES.has(code) || code >= 500;
  if (!transient) {
    state.probeInFlight = false;
    if (state.failures || state.openUntil) circuits.set(key, state);
    return;
  }
  state.failures += 1;
  if (state.probeInFlight || state.failures >= FAILURE_THRESHOLD) {
    const hintedCooldown = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
      ? Math.min(MAX_PROVIDER_COOLDOWN_MS, retryAfterSeconds * 1000)
      : null;
    const cooldown = hintedCooldown ?? (code === 429 ? RATE_LIMIT_COOLDOWN_MS : COOLDOWN_MS);
    state.openUntil = now + cooldown;
    state.probeInFlight = false;
  }
  circuits.set(key, state);
}

export function acquireProviderPermit(provider, modelOrNow = null, maybeNow = Date.now()) {
  const model = typeof modelOrNow === "string" ? modelOrNow : null;
  const now = typeof modelOrNow === "number" ? modelOrNow : maybeNow;
  if (!acquireKey(getCircuitKey(provider), now)) return false;
  return model ? acquireKey(getCircuitKey(provider, model), now) : true;
}

export function recordProviderFailure(provider, status, now = Date.now(), retryAfterSeconds = null, model = null) {
  const code = Number(status);
  // Quota and account-configuration errors are provider-wide; transient
  // upstream errors are isolated to the exact model so a healthy sibling model
  // can still serve requests without repeatedly probing a broken primary.
  const providerWide = [401, 402, 403, 429].includes(code);
  recordFailureForKey(getCircuitKey(provider, providerWide ? null : model), code, now, retryAfterSeconds);
}

export function recordProviderSuccess(provider, model = null) {
  if (model) circuits.delete(getCircuitKey(provider, model));
  circuits.delete(getCircuitKey(provider));
}

export function resetProviderCircuitBreakers() {
  circuits.clear();
}
