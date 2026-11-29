const circuits = new Map();
const FAILURE_THRESHOLD = 2;
const COOLDOWN_MS = 30_000;
const RATE_LIMIT_COOLDOWN_MS = 15 * 60_000;
const CONFIGURATION_COOLDOWN_MS = 5 * 60_000;
const MAX_PROVIDER_COOLDOWN_MS = 24 * 60 * 60_000;
const TRANSIENT_STATUSES = new Set([408, 409, 425, 429]);

export function acquireProviderPermit(provider, now = Date.now()) {
  const state = circuits.get(String(provider));
  if (!state?.openUntil) return true;
  if (now < state.openUntil || state.probeInFlight) return false;
  state.probeInFlight = true;
  return true;
}

export function recordProviderFailure(provider, status, now = Date.now(), retryAfterSeconds = null) {
  const key = String(provider);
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
    const cooldown = hintedCooldown ?? (Number(status) === 429 ? RATE_LIMIT_COOLDOWN_MS : COOLDOWN_MS);
    state.openUntil = now + cooldown;
    state.probeInFlight = false;
  }
  circuits.set(key, state);
}

export function recordProviderSuccess(provider) {
  circuits.delete(String(provider));
}

export function resetProviderCircuitBreakers() {
  circuits.clear();
}
