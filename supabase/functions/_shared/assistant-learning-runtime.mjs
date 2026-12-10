export const NOVA_RETRIEVAL_DEFAULTS = Object.freeze({ chunkSize: 900, overlap: 180, topK: 5, threshold: 0.35 });

export function normalizeNovaRetrievalRuntimeConfig(value = {}) {
  const config = {
    chunkSize: Number(value.chunkSize),
    overlap: Number(value.overlap),
    topK: Number(value.topK),
    threshold: Number(value.threshold),
  };
  if (!Number.isInteger(config.chunkSize) || config.chunkSize < 400 || config.chunkSize > 1200
    || !Number.isInteger(config.overlap) || config.overlap < 0 || config.overlap >= config.chunkSize
    || !Number.isInteger(config.topK) || config.topK < 1 || config.topK > 10
    || !Number.isFinite(config.threshold) || config.threshold < 0.2 || config.threshold > 0.8) return null;
  return config;
}

export function selectNovaRetrievalRuntimeConfig(rows, workspaceBucket, defaults = NOVA_RETRIEVAL_DEFAULTS) {
  const safeDefaults = normalizeNovaRetrievalRuntimeConfig(defaults) || NOVA_RETRIEVAL_DEFAULTS;
  const bucket = Number.isInteger(workspaceBucket) ? Math.max(0, Math.min(99, workspaceBucket)) : 99;
  const configs = Array.isArray(rows) ? rows : [];
  const staged = configs.find((row) => row?.status === "staged" && Number(row.rollout_percent) > bucket);
  if (staged) return normalizeNovaRetrievalRuntimeConfig(staged.config) || safeDefaults;
  const active = configs.find((row) => row?.status === "active");
  return active ? normalizeNovaRetrievalRuntimeConfig(active.config) || safeDefaults : safeDefaults;
}
