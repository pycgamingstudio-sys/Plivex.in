const circuits = new Map();
const FAILURE_THRESHOLD = 2;
const COOLDOWN_MS = 30_000;
const TRANSIENT_STATUSES = new Set([408, 409, 425, 429]);

export function acquireProviderPermit(provider, now = Date.now()) {
  const state = circuits.get(String(provider));
  if (!state?.openUntil) return true;
  if (now < state.openUntil || state.probeInFlight) return false;
  state.probeInFlight = true;
  return true;
}

export function recordProviderFailure(provider, status, now = Date.now()) {
  const key = String(provider);
  const state = circuits.get(key) || { failures: 0, openUntil: 0, probeInFlight: false };
  const transient = TRANSIENT_STATUSES.has(Number(status)) || Number(status) >= 500;
  if (!transient) {
    state.probeInFlight = false;
    if (state.failures || state.openUntil) circuits.set(key, state);
    return;
  }
  state.failures += 1;
  if (state.probeInFlight || state.failures >= FAILURE_THRESHOLD) {
    state.openUntil = now + COOLDOWN_MS;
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
