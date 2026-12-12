const SUPPORTED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

function matchesFileSignature(mimeType, base64) {
  try {
    // Decode only the first 32 encoded characters (24 bytes); never materialize a full
    // multi-megabyte upload just to inspect its declared media type.
    const prefix = atob(base64.slice(0, 32));
    const byte = (index) => prefix.charCodeAt(index);
    if (mimeType === "image/jpeg") return byte(0) === 0xff && byte(1) === 0xd8 && byte(2) === 0xff;
    if (mimeType === "image/png") return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((value, index) => byte(index) === value);
    if (mimeType === "image/webp") return prefix.slice(0, 4) === "RIFF" && prefix.slice(8, 12) === "WEBP";
    if (mimeType === "application/pdf") return prefix.slice(0, 5) === "%PDF-";
    return false;
  } catch {
    return false;
  }
}

export function validateAssistantAttachment(value) {
  const mimeType = String(value?.mimeType || "").trim().toLowerCase();
  const data = typeof value?.data === "string" ? value.data : "";
  if (!SUPPORTED_MIME_TYPES.has(mimeType)) {
    return { ok: false, error: "Please attach a JPG, PNG, WebP image or PDF document smaller than 4 MB." };
  }
  if (!data || !/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length > 5_600_000) {
    return { ok: false, error: "The attachment is invalid or larger than 4 MB. Please choose a smaller file." };
  }
  if (!matchesFileSignature(mimeType, data)) {
    return { ok: false, error: "The file content does not match its declared image or PDF type. Please choose a valid JPG, PNG, WebP or PDF file." };
  }
  return { ok: true, mimeType, data };
}

const SUPPORTED_AUDIO_MIME_TYPES = new Set([
  "audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav", "audio/mp4",
  "audio/m4a", "audio/ogg", "audio/webm", "audio/flac", "audio/aac",
]);

export function validateAssistantAudioAttachment(value) {
  const mimeType = String(value?.mimeType || "").trim().toLowerCase();
  const data = typeof value?.data === "string" ? value.data : "";
  if (!SUPPORTED_AUDIO_MIME_TYPES.has(mimeType)) {
    return { ok: false, error: "Please attach an MP3, WAV, M4A, OGG, WebM, FLAC or AAC audio file." };
  }
  if (!data || !/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length > 5_600_000) {
    return { ok: false, error: "The audio attachment is invalid or larger than 4 MB. Please choose a smaller file." };
  }
  return { ok: true, mimeType, data };
}
