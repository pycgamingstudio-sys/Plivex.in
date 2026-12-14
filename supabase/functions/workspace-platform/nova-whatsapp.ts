import { saveWhatsAppFile } from "./nova-whatsapp-vault.ts";
import { channelDigest, makeLinkCode } from "../_shared/nova-whatsapp.mjs";
import { novaWhatsAppConfig } from "../_shared/nova-whatsapp-config.ts";

export async function handleNovaWhatsAppApp(ctx: any, body: any) {
  const config = novaWhatsAppConfig();
  const operation = typeof body.action === "string" ? body.action.slice("nova.whatsapp.".length) : "";
  if (!["status", "start", "confirm", "unlink", "edit_draft", "cancel_draft", "save_file", "confirm_draft", "request_review"].includes(operation)) return { ok: false, error: "INVALID_REQUEST" };
  if (!config.enabled && ["start", "confirm", "confirm_draft"].includes(operation)) return { ok: false, error: "CHANNEL_DISABLED" };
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
  if (["confirm", "edit_draft", "cancel_draft", "save_file", "confirm_draft", "request_review"].includes(operation) && (typeof body.linkId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.linkId))) {
    return { ok: false, error: "LINK_EXPIRED" };
  }
  const workspace = typeof body.workspaceId === "string" && body.workspaceId.length <= 120 ? body.workspaceId : ctx.workspaceId;
  if (operation === "save_file") return await saveWhatsAppFile(ctx, workspace, body.linkId, body.consent);
  if (operation === "request_review") {
    const { data, error } = await ctx.admin.rpc("main_workspace_wa_request_review", {
      w: workspace, actor: ctx.user.id, draft_key: body.linkId,
    });
    return error || !data ? { ok: false, error: "CHANNEL_UNAVAILABLE" } : data;
  }
  if (operation === "confirm_draft") {
    const { data, error } = await ctx.admin.rpc("main_workspace_wa_business", {
      w: workspace, actor: ctx.user.id, link_key: null, event_key: null, operation: "confirm", payload: { id: body.linkId },
    });
    return error || !data ? { ok: false, error: "CHANNEL_UNAVAILABLE" } : data;
  }
  const { data, error } = await ctx.admin.rpc("main_workspace_wa_app", {
    w: workspace, actor: ctx.user.id, operation,
    digest: code ? await channelDigest(config.secret!, "code", code) : null,
    link: ["confirm", "edit_draft", "cancel_draft", "save_file", "confirm_draft", "request_review"].includes(operation) ? body.linkId : null,
    changes: operation === "edit_draft" ? body.changes : null,
  });
  if (error || !data) return { ok: false, error: "CHANNEL_UNAVAILABLE" };
  if (data.ok && code && displayNumber) {
    return { ...data, url: "https://wa.me/" + displayNumber + "?text=" + encodeURIComponent("Hello LINK " + code) };
  }
  if (operation === "status" && data.ok && data.drafts?.length) {
    const { data: actions, error: actionsError } = await ctx.admin.from("nova_wa_drafts")
      .select("id,action_type").eq("workspace_id", workspace).eq("created_by", ctx.user.id)
      .in("id", data.drafts.map((draft: { id: string }) => draft.id));
    if (actionsError) return { ok: false, error: "CHANNEL_UNAVAILABLE" };
    const actionByDraft = new Map((actions || []).map((draft: { id: string; action_type: string | null }) => [draft.id, draft.action_type]));
    for (const draft of data.drafts) {
      draft.action = actionByDraft.get(draft.id) || null;
      delete draft.details.lead_id;
    }
  }
  const configurationIssues = [];
  if (!config.enabled) configurationIssues.push("NOVA_WHATSAPP_ENABLED");
  if (!config.accessToken) configurationIssues.push("WHATSAPP_ACCESS_TOKEN");
  if (!config.phoneId) configurationIssues.push("WHATSAPP_PHONE_NUMBER_ID");
  if (!config.secret) configurationIssues.push("WHATSAPP_APP_SECRET");
  if (!config.accountIds.length) configurationIssues.push("WHATSAPP_BUSINESS_ACCOUNT_ID or WHATSAPP_MESSAGING_ACCOUNT_ID");
  return { ...data, enabled: config.enabled, configurationIssues };
}
