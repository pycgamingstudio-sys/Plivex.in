import { novaWhatsAppConfig } from "../_shared/nova-whatsapp-config.ts";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const text = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";

export async function transactionalWhatsApp(ctx: any, body: any) {
  const config = novaWhatsAppConfig();
  if (!config.enabled) throw new Error("CHANNEL_DISABLED");
  if (!config.accessToken || !config.phoneId || !config.accountIds[0]) throw new Error("WHATSAPP_PROVIDER_NOT_CONFIGURED");
  const reference = text(body.reference, 36);
  if (!uuid.test(reference)) throw new Error("INVALID_REQUEST");
  const request = body.action === "whatsapp.request";
  let details;
  if (request) {
    details = { phone: text(body.recipientPhone, 20), name: text(body.templateName, 120),
      language: text(body.templateLanguage, 12) || "en", consent: text(body.consentStatement, 240) };
    if (body.consentConfirmed !== true || !/^\+[1-9][0-9]{7,14}$/.test(details.phone) || details.consent.length < 10) {
      throw new Error("WHATSAPP_OPT_IN_REQUIRED");
    }
  } else {
    const { data, error } = await ctx.admin.from("workspace_approval_requests").select("approval_snapshot")
      .eq("workspace_id",ctx.workspaceId).eq("id",reference).eq("action_type","whatsapp.transactional.send").eq("requested_by",ctx.user.id)
      .eq("status","approved").is("consumed_at",null).maybeSingle();
    if (error || !data) throw new Error("APPROVED_TRANSACTION_REQUIRED");
    details = data.approval_snapshot;
  }
  if (!/^(?=[a-z0-9_]*(?:reminder|receipt))[a-z0-9_]{3,120}$/.test(details.name) || !/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(details.language)) {
    throw new Error("WHATSAPP_TRANSACTIONAL_TEMPLATE_REQUIRED");
  }
  const headers = { Authorization: "Bearer " + config.accessToken, "Content-Type": "application/json" };
  const templatesUrl = new URL(config.graph + "/" + encodeURIComponent(config.accountIds[0]!) + "/message_templates");
  templatesUrl.search = new URLSearchParams({ name: details.name, fields: "name,category,status,language,components" }).toString();
  const lookup = await fetch(templatesUrl, { headers, redirect: "error", signal: AbortSignal.timeout(8000) });
  const templates = lookup.ok ? (await lookup.json()).data : [];
  if (!templates?.some((row: any) => row.name === details.name && row.category === "UTILITY" && row.status === "APPROVED"
    && row.language === details.language && !row.components?.some((component: any) => /\{\{/.test(JSON.stringify(component))))) {
    throw new Error("WHATSAPP_TRANSACTIONAL_TEMPLATE_REQUIRED");
  }
  const { data: result, error } = await ctx.admin.rpc("main_workspace_wa_transaction", {
    w: ctx.workspaceId, actor: ctx.user.id, operation: request ? "request" : "claim", reference, details,
  });
  if (error || !result?.ok) throw new Error(result?.error || result?.reason || "APPROVED_TRANSACTION_REQUIRED");
  if (request) return result;
  const provider = await fetch(config.graph + "/" + encodeURIComponent(config.phoneId) + "/messages", {
    method: "POST", headers, redirect: "error", signal: AbortSignal.timeout(10000),
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: details.phone.slice(1), type: "template",
      template: { name: details.name, language: { code: details.language } } }),
  });
  const receipt = await provider.json().catch(() => null);
  const { data: record, error: logError } = await ctx.admin.from("whatsapp_delivery_logs").insert({
    workspace_id: ctx.workspaceId, created_by: ctx.user.id, recipient_phone: details.phone,
    message_type: "template", template_name: details.name, provider_message_id: receipt?.messages?.[0]?.id || null,
    status: provider.ok && receipt?.messages?.[0]?.id ? "accepted" : "failed",
    consent_confirmed: true, consent_statement: details.consent,
    error_code: provider.ok && receipt?.messages?.[0]?.id ? null : "META_DELIVERY_FAILED",
  }).select("id,status").single();
  if (logError || record?.status !== "accepted") throw new Error("TRANSACTION_REVIEW_REQUIRED");
  return { ok: true, message: record };
}
