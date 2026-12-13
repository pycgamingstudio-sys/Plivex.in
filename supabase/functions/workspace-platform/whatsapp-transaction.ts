import { novaWhatsAppConfig } from "../_shared/nova-whatsapp-config.ts";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const text = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";

type TemplateComponent = { type?: string; text?: string };

function approvedTemplateBody(components: TemplateComponent[], values: string[]) {
  if (!Array.isArray(components) || components.some(component => component.type !== "BODY" && /\{\{/.test(JSON.stringify(component)))) return null;
  const body = components.find(component => component.type === "BODY");
  const keys = [...new Set([...String(body?.text || "").matchAll(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi)].map(match => match[1]))];
  if (keys.length !== values.length || /\{\{/.test(String(body?.text || "").replace(/\{\{\s*[a-z0-9_]+\s*\}\}/gi, ""))) return null;
  if (!keys.length) return [];
  if (keys.every(key => /^\d+$/.test(key))) {
    keys.sort((a, b) => Number(a) - Number(b));
    if (keys.some((key, index) => key !== String(index + 1))) return null;
    return [{ type: "body", parameters: values.map(value => ({ type: "text", text: value })) }];
  }
  if (keys.some(key => !/^[a-z_][a-z0-9_]*$/.test(key))) return null;
  return [{ type: "body", parameters: keys.map((key, index) => ({ type: "text", parameter_name: key, text: values[index] })) }];
}

function validTemplateValues(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 10 && value.every(entry => typeof entry === "string" &&
    entry.trim().length > 0 && entry.length <= 150 && !/[\r\n<>]/.test(entry) &&
    !/\b[A-Z]{5}\d{4}[A-Z]\b|(?:\d[ -]?){12,19}|https?:|password|secret|aadhaar/i.test(entry));
}

export async function transactionalWhatsApp(ctx: any, body: any) {
  const config = novaWhatsAppConfig();
  if (!config.accessToken || !config.phoneId || !config.accountIds[0]) throw new Error("WHATSAPP_PROVIDER_NOT_CONFIGURED");
  const reference = text(body.reference, 36);
  if (!uuid.test(reference)) throw new Error("INVALID_REQUEST");
  const request = body.action === "whatsapp.request";
  let details;
  if (request) {
    if (body.templateBodyValues !== undefined && !validTemplateValues(body.templateBodyValues)) throw new Error("WHATSAPP_TEMPLATE_VALUES_INVALID");
    details = { ...(body.templateBodyValues?.length ? { values: body.templateBodyValues.map((value: string) => value.trim()) } : {}), phone: text(body.recipientPhone, 20), name: text(body.templateName, 120),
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
  const approved = templates?.find((row: any) => row.name === details.name && row.category === "UTILITY" && row.status === "APPROVED"
    && row.language === details.language);
  const values = details.values ?? [];
  const components = approved && validTemplateValues(values) ? approvedTemplateBody(approved.components ?? [], values) : null;
  if (!components) throw new Error("WHATSAPP_TRANSACTIONAL_TEMPLATE_REQUIRED");
  const { data: result, error } = await ctx.admin.rpc("main_workspace_wa_transaction", {
    w: ctx.workspaceId, actor: ctx.user.id, operation: request ? "request" : "claim", reference, details,
  });
  if (error || !result?.ok) throw new Error(result?.error || result?.reason || "APPROVED_TRANSACTION_REQUIRED");
  if (request) return result;
  const provider = await fetch(config.graph + "/" + encodeURIComponent(config.phoneId) + "/messages", {
    method: "POST", headers, redirect: "error", signal: AbortSignal.timeout(10000),
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: details.phone.slice(1), type: "template",
      template: { name: details.name, language: { code: details.language }, ...(components.length ? { components } : {}) } }),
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
