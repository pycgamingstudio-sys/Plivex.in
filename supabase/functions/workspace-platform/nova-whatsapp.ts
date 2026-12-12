import { saveWhatsAppFile } from "./nova-whatsapp-vault.ts";
import { channelDigest, makeLinkCode } from "../_shared/nova-whatsapp.mjs";
import { novaWhatsAppConfig } from "../_shared/nova-whatsapp-config.ts";

export async function handleNovaWhatsAppApp(ctx: any, body: any) {
  const config = novaWhatsAppConfig();
  const operation = typeof body.action === "string" ? body.action.slice("nova.whatsapp.".length) : "";
  if (!["status", "start", "confirm", "unlink", "edit_draft", "cancel_draft", "save_file"].includes(operation)) return { ok: false, error: "INVALID_REQUEST" };
  if (!config.enabled && ["start", "confirm"].includes(operation)) return { ok: false, error: "CHANNEL_DISABLED" };
  const code = operation === "start" ? makeLinkCode() : null;
  let displayNumber: string | null = null;
  if (code) {
    if (body.consent !== true) return { ok: false, error: "CONSENT_REQUIRED" };
    if (!config.accessToken || !config.phoneId || !config.secret || !config.accountIds.length) return { ok: false, error: "CHANNEL_NOT_CONFIGURED" };
    const response = await fetch(config.graph + "/" + encodeURIComponent(config.phoneId) + "?fields=display_phone_number", {
      headers: { Authorization: "Bearer " + config.accessToken }, signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return { ok: false, error: "CHANNEL_NOT_CONFIGURED" };
    const phone = await response.json();
    displayNumber = String(phone.display_phone_number || "").replace(/[^0-9]/g, "");
    if (!/^[1-9][0-9]{7,14}$/.test(displayNumber)) return { ok: false, error: "CHANNEL_NOT_CONFIGURED" };
  }
  if (["confirm", "edit_draft", "cancel_draft", "save_file"].includes(operation) && (typeof body.linkId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.linkId))) {
    return { ok: false, error: "LINK_EXPIRED" };
  }
  const workspace = typeof body.workspaceId === "string" && body.workspaceId.length <= 120 ? body.workspaceId : ctx.workspaceId;
  if (operation === "save_file") return await saveWhatsAppFile(ctx, workspace, body.linkId, body.consent);
  const { data, error } = await ctx.admin.rpc("main_workspace_wa_app", {
    w: workspace, actor: ctx.user.id, operation,
    digest: code ? await channelDigest(config.secret!, "code", code) : null,
    link: ["confirm", "edit_draft", "cancel_draft", "save_file"].includes(operation) ? body.linkId : null,
    changes: operation === "edit_draft" ? body.changes : null,
  });
  if (error || !data) return { ok: false, error: "CHANNEL_UNAVAILABLE" };
  if (data.ok && code && displayNumber) {
    return { ...data, url: "https://wa.me/" + displayNumber + "?text=" + encodeURIComponent("Hello LINK " + code) };
  }
  return { ...data, enabled: config.enabled };
}
