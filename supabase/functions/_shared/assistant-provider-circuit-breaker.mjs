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

function canAcquireKey(key, now) {
  const state = circuits.get(key);
  return !state?.openUntil || (now >= state.openUntil && !state.probeInFlight);
}

function acquireKey(key, now) {
  const state = circuits.get(key);
  if (state?.openUntil && now >= state.openUntil) state.probeInFlight = true;
}

function recordFailureForKey(key, status, now, retryAfterSeconds, quotaCooldownMs) {
  const state = circuits.get(key) || { failures: 0, openUntil: 0, probeInFlight: false };
  const code = Number(status);
  if ([401, 402, 403].includes(code)) {
    state.status = code;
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
  if (code === 429 || retryAfterSeconds > 0 || state.probeInFlight || state.failures >= FAILURE_THRESHOLD) {
    state.status = code;
    const hintedCooldown = Number.isFinite(retryAfterSeconds) && retryAfterSeconds >= 0
      ? Math.min(MAX_PROVIDER_COOLDOWN_MS, Math.max(250, retryAfterSeconds * 1000))
      : null;
    const cooldown = hintedCooldown ?? (code === 429 ? quotaCooldownMs : COOLDOWN_MS);
    state.openUntil = Math.max(state.openUntil, now + cooldown);
    state.probeInFlight = false;
  }
  circuits.set(key, state);
}

export function acquireProviderPermit(provider, modelOrNow = null, maybeNow = Date.now()) {
  const model = typeof modelOrNow === "string" ? modelOrNow : null;
  const now = typeof modelOrNow === "number" ? modelOrNow : maybeNow;
  const keys = [getCircuitKey(provider), ...(model ? [getCircuitKey(provider, model)] : [])];
  // Check every scope before reserving any half-open probe. A model-level
  // cooldown must not strand the provider-wide probe reservation.
  if (keys.some((key) => !canAcquireKey(key, now))) return false;
  for (const key of keys) acquireKey(key, now);
  return true;
}

export function getProviderCooldown(provider, model, now = Date.now()) {
  const scoped = circuits.get(getCircuitKey(provider, model));
  const shared = circuits.get(getCircuitKey(provider));
  const state = (scoped?.openUntil || 0) > (shared?.openUntil || 0) ? scoped : shared;
  return state?.openUntil > now ? { status: state.status, until: state.openUntil } : null;
}

export function recordProviderFailure(provider, status, now = Date.now(), retryAfterSeconds = null, model = null) {
  const code = Number(status);
  // Gemini quotas are per model. OpenRouter's free cap is shared across its routes.
  const providerWide = [401, 402, 403].includes(code) || (code === 429 && provider !== "gemini");
  const providerKey = getCircuitKey(provider);
  const modelKey = getCircuitKey(provider, model);
  if (providerWide && model) circuits.delete(modelKey);
  if (!providerWide && model) {
    const shared = circuits.get(providerKey);
    if (shared?.probeInFlight) shared.probeInFlight = false;
  }
  recordFailureForKey(providerWide ? providerKey : modelKey, code, now, retryAfterSeconds, provider === "gemini" ? 60_000 : RATE_LIMIT_COOLDOWN_MS);
}

export function recordProviderSuccess(provider, model = null, now = Date.now()) {
  // An in-flight success must not clear a cooldown opened by another request.
  for (const key of [getCircuitKey(provider), ...(model ? [getCircuitKey(provider, model)] : [])]) {
    if ((circuits.get(key)?.openUntil || 0) <= now) circuits.delete(key);
  }
}

export function resetProviderCircuitBreakers() {
  circuits.clear();
}
