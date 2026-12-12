import { BUSINESS_MODULE_CATALOG, ASSISTANT_WRITE_TOOLS, WHATSAPP_DRAFT_TOOLS } from "../_shared/assistant-tool-registry.mjs";
import { channelDigest, parseWhatsAppBusinessDraft, readWhatsAppTextEnvelope } from "../_shared/nova-whatsapp.mjs";
import { novaWhatsAppConfig } from "../_shared/nova-whatsapp-config.ts";
import { readWhatsAppMedia } from "../_shared/nova-whatsapp-media.ts";

const invalidLink = 'Link adhura ya invalid lag raha hai. Plivex app mein wapas jaakar “Nova on WhatsApp” dobara tap karein, phir message bina edit kiye send karein.';
const openApp = "Please open Plivex to review or approve this request.";
const unknown = 'Nova se baat karne ke liye Plivex app mein “Nova on WhatsApp” tap karein.';
const maxMessageAge = 60 * 60;

export async function handleNovaMessage(admin: any, entryId: string, value: any, message: any) {
  const { enabled, accessToken, phoneId, accountIds, secret, graph } = novaWhatsAppConfig();
  if (!enabled || !accessToken || !phoneId || !secret || !accountIds.includes(entryId) || value?.metadata?.phone_number_id !== phoneId) return;
  if (!/^[1-9][0-9]{7,14}$/.test(message?.from || "") || !/^[A-Za-z0-9_.=:+/-]{6,220}$/.test(message?.id || "") || message.group_id || message.chat_type === "group") return;
  const sentAt = Number(message.timestamp);
  if (!Number.isSafeInteger(sentAt) || Math.abs(Date.now() / 1000 - sentAt) > maxMessageAge) return;
  const sender = await channelDigest(secret, "sender", message.from);
  const eventKey = await channelDigest(secret, "event", message.id);
  const { text, code, linkAttempt, untrusted } = readWhatsAppTextEnvelope(message);
  const media = ["image", "document"].includes(message.type);
  const { data, error } = await admin.rpc("main_workspace_wa_receive", {
    sender, event_key: eventKey, operation: linkAttempt ? "link" : "message", is_media: media,
    digest: code ? await channelDigest(secret, "code", code) : null,
    mask: "+••••" + message.from.slice(-4),
  });
  if (error) throw new Error("CHANNEL_RECEIVE_FAILED");
  if (!data) return;

  const tool = async (command: string, payload: object = {}) => {
    const result = await admin.rpc("main_workspace_wa_tool", { link_key: data.link, event_key: data.event, command, payload });
    if (result.error) throw new Error("CHANNEL_TOOL_FAILED");
    return result.data;
  };
  const business = async (operation: string, payload: object) => {
    const result = await admin.rpc("main_workspace_wa_business", {
      w: null, actor: null, link_key: data.link, event_key: data.event, operation, payload,
    });
    if (result.error) throw new Error("CHANNEL_TOOL_FAILED");
    return result.data;
  };
  const send = async (body: string, buttons?: { id: string; title: string }[]) => {
    const content = buttons ? { type: "interactive", interactive: { type: "button", body: { text: body },
      action: { buttons: buttons.map(button => ({ type: "reply", reply: button })) } } } : { type: "text", text: { body } };
    try {
      const response = await fetch(graph + "/" + encodeURIComponent(phoneId) + "/messages", {
        method: "POST", headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(8000), body: JSON.stringify({ messaging_product: "whatsapp", to: message.from, ...content }),
      });
      if (!response.ok) console.warn("Nova WhatsApp reply could not be delivered");
    } catch { console.warn("Nova WhatsApp reply delivery could not be confirmed"); }
  };
  if (data.kind === "invalid_link") return await send(invalidLink);
  if (data.kind === "unknown") return await send(unknown);
  if (data.kind === "confirm_in_app") return await send("Message mil gaya. Plivex app mein masked number verify karke Confirm tap karein.");
  const hinglish = /\b(mere|mera|karo|karna|chahiye|banao|haan|badlo|bhejo|dikhao|ji)\b/i.test(text);
  const review = hinglish ? "Isko review ya approve karne ke liye Plivex app kholein." : openApp;
  if (untrusted) return await send(review);
  if (media) {
    try {
      if (!(await tool("reserve_media"))?.ok) return await send("Media limit reached. Please open Plivex.");
      const { fields, digest } = await readWhatsAppMedia(message[message.type], graph, accessToken, phoneId);
      if (fields.kind === "unknown" || fields.confidence === "low") return await send(
        hinglish ? "Confidence kam hai. Details Plivex app mein manually check karein." : "Low confidence. Please open Plivex and check the details yourself.");
      const similar = fields.amount && fields.date && fields.party ? JSON.stringify([fields.kind, fields.amount, fields.currency, fields.date, fields.party.toLowerCase()]) : null;
      const draft = await business("document", {
        ...fields,
        media_source_id: message[message.type].id,
        media_mime: message[message.type].mime_type,
        fingerprint: fields.reference ? await channelDigest(secret, "media-reference", fields.reference) : null,
        secondary_fingerprint: similar ? await channelDigest(secret, "media-similarity", similar) : null,
        file_fingerprint: await channelDigest(secret, "media-file", digest),
      });
      if (draft?.error === "POSSIBLE_DUPLICATE") return await send("This looks like a duplicate. Please check the draft in Plivex.");
      if (!draft?.ok) return await send(review);
      return await send([
        fields.suggested_category || "Document",
        (hinglish ? "Bharosa: " : "Confidence: ") + fields.confidence,
        review,
      ].filter(Boolean).join(" · "));
    } catch { return await send("Could not read this file. Use a JPEG, PNG or PDF up to 4 MB, or open Plivex."); }
  }
  const button = message.type === "interactive" && message.interactive?.type === "button_reply" ? message.interactive.button_reply?.id : "";
  const selection = /^(save|save-business|edit|cancel):([0-9a-f-]{36})$/.exec(button || "");
  if (selection) {
    if (selection[1] === "edit") {
      const result = await tool("draft_cancel", { id: selection[2] });
      return await send(result?.ok ? "Badli hui details bhejein. Example: Lead: Sharma Trading | | 50 pcs." : review);
    }
    if (selection[1] === "save-business") {
      const result = await business("confirm", { id: selection[2] });
      const copy = result?.error === "DRAFT_CHANGED" ? "Draft change ho gaya. Updated details Plivex app mein confirm karein."
        : result?.error === "APPROVAL_REQUIRED" ? "Expense ke liye Plivex app mein approval chahiye."
        : review;
      return await send(result?.ok ? "Save ho gaya. Record Plivex mein mil jayega." : copy);
    }
    const result = await tool(selection[1] === "save" ? "task_confirm" : "draft_cancel", { id: selection[2] });
    return await send(result?.ok ? (selection[1] === "save" ? "Task save ho gaya." : "Draft cancel ho gaya.") : review);
  }
  if (/^(nova )?(my tasks|mere tasks)[.!]?$/i.test(text) && BUSINESS_MODULE_CATALOG.tasks.readTools.includes("list_my_tasks")) {
    const result = await tool("list_my_tasks");
    return await send(result?.ok ? (hinglish ? `Aapke ${result.count} open personal tasks hain.` : `You have ${result.count} open personal tasks.`) : review);
  }
  if (/\b(salary|payroll|aadhaar|aadhar|pan number|bank account|password|secret|delete|permission|role|send invoice|tax filing|make a payment)\b/i.test(text)) {
    await tool("business_preview", { category: "In-app review", note: "A WhatsApp request requires in-app review. No action was executed." });
    return await send(review);
  }
  const task = /^(?:nova\s+)?(?:create task|task banao|task)\s*[:–-]\s*(.{2,120})$/i.exec(text);
  if (task && ASSISTANT_WRITE_TOOLS.create_task.approval === "user_confirmation") {
    const draft = await tool("task_preview", { title: task[1] });
    if (!draft?.ok) return await send(review);
    return await send(hinglish ? "Ek personal task ka draft. Title check karne ke liye Plivex kholein." : "One personal task draft. Open Plivex to review its title.", [
      { id: "save:" + draft.id, title: "Haan" }, { id: "edit:" + draft.id, title: "Badlo" }, { id: "cancel:" + draft.id, title: "Cancel" },
    ]);
  }
  const structured = parseWhatsAppBusinessDraft(text);
  if (structured && WHATSAPP_DRAFT_TOOLS[structured.action as keyof typeof WHATSAPP_DRAFT_TOOLS]?.approval === "user_confirmation") {
    const draft = await business("preview", structured);
    if (draft?.error === "LEAD_NOT_UNIQUE") return await send(hinglish ? "Us naam ka ek hi lead hona chahiye. Plivex mein lead select karein." : "Select the exact lead in Plivex before adding a note.");
    if (!draft?.ok) return await send(review);
    const preview = structured.action === "create_global_expense" ? draft.currency + " " + structured.details.amount + " expense"
      : structured.action === "add_lead_note" ? "CRM note" : "New CRM lead";
    return await send(preview + (hinglish ? " ka draft. Poori details Plivex mein dekhein. Save karein?" : " draft. Review the full details in Plivex. Save this draft?"), [
      { id: "save-business:" + draft.id, title: "Haan" }, { id: "edit:" + draft.id, title: "Badlo" }, { id: "cancel:" + draft.id, title: "Cancel" },
    ]);
  }
  if (/\b(invoice|quotation|expense|lead|receipt|note|crm)\b|\b[0-9]{2,6}\s*(?:pcs|pieces)\b/i.test(text)) {
    await tool("business_preview", { category: /lead|crm|pcs|pieces/i.test(text) ? "Lead" : "Business request", note: "Review this WhatsApp request in the app. No action was executed." });
    return await send(review);
  }
  return await send(hinglish ? "Main Plivex mein business kaam mein madad karta hoon. ‘Nova mere tasks’ try karein." :
    "Nova on WhatsApp is for Plivex business tasks. Try ‘Nova my tasks’.");
}
