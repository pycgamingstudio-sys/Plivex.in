import { novaWhatsAppConfig } from "../_shared/nova-whatsapp-config.ts";
import { fetchWhatsAppFile } from "../_shared/nova-whatsapp-media.ts";
import { ensureVaultBucket } from "../_shared/workspace-vault-bucket.ts";

export async function saveWhatsAppFile(ctx: any, workspace: string, draft: string, consent: boolean) {
  const config = novaWhatsAppConfig();
  if (!config.enabled || !config.accessToken || !config.phoneId || consent !== true) return { ok: false, error: "CONSENT_REQUIRED" };
  const scope = { w: workspace, actor: ctx.user.id, draft };
  const { data: source, error } = await ctx.admin.rpc("main_workspace_wa_vault", scope);
  if (error || !source?.ok) return { ok: false, error: source?.error || "FILE_UNAVAILABLE" };
  if (source.document_id) return { ok: true };
  try {
    const { bytes, mime } = await fetchWhatsAppFile({ id: source.media_id, mime_type: source.mime }, config.graph, config.accessToken, config.phoneId);
    try {
      const bucket = await ensureVaultBucket(ctx.admin);
      const storage = ctx.admin.storage.from(bucket);
      const objectPath = workspace + "/nova-wa/" + crypto.randomUUID();
      const hash = await crypto.subtle.digest("SHA-256", bytes.buffer as ArrayBuffer);
      const digest = Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, "0")).join("");
      const { error: uploadError } = await storage.upload(objectPath, bytes, { contentType: mime, upsert: false, cacheControl: "0" });
      if (uploadError) return { ok: false, error: "FILE_UNAVAILABLE" };
      try {
        const { data: saved, error: writeError } = await ctx.admin.rpc("main_workspace_wa_vault", {
          ...scope, object_path: objectPath, byte_count: bytes.length, digest,
        });
        if (!writeError) {
          if (!saved?.created) await storage.remove([objectPath]);
          return saved?.ok ? { ok: true } : { ok: false, error: saved?.error || "FILE_UNAVAILABLE" };
        }
      } catch { /* Query the final state before removing an object after an uncertain database response. */ }
      const { data: record, error: lookupError } = await ctx.admin.from("workspace_documents").select("id")
        .eq("workspace_id", workspace).eq("storage_path", objectPath).maybeSingle();
      if (record?.id) return { ok: true };
      if (!lookupError) await storage.remove([objectPath]);
      return { ok: false, error: "FILE_UNAVAILABLE" };
    } finally { bytes.fill(0); }
  } catch { return { ok: false, error: "FILE_UNAVAILABLE" }; }
}
