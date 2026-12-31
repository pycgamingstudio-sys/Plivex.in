import {documentWarning} from "../_shared/nova-document-check.mjs";
import {reportSession} from "../_shared/nova-report-session.mjs";
import { scenarioReply } from "../_shared/nova-scenarios.mjs";
import { pauseReply, isQuestion } from "../_shared/nova-understanding.mjs";
import { resolveRead, followupLanguage, growthNext, briefNext } from "../_shared/nova-followup.mjs";
import { growthReview } from "../_shared/nova-owner-review.mjs";
import { renderBrief } from "../_shared/nova-brief.mjs";
import { BUSINESS_MODULE_CATALOG, ASSISTANT_WRITE_TOOLS, WHATSAPP_DRAFT_TOOLS } from "../_shared/assistant-tool-registry.mjs";
import { whatsappQuickHelp, applyWhatsAppDraftEdit, channelDigest, parseWhatsAppApprovalDraft, parseWhatsAppBusinessDraft, readWhatsAppTextEnvelope, whatsappDraftPreview, whatsappEditPrompt } from "../_shared/nova-whatsapp.mjs";
import { novaWhatsAppConfig } from "../_shared/nova-whatsapp-config.ts";
import { readWhatsAppMedia } from "../_shared/nova-whatsapp-media.ts";
import { resolveWhatsAppActor } from "./nova-whatsapp-identity.ts";
import { runWhatsAppNovaTurn, WHATSAPP_NOVA_FALLBACK_REPLY } from "./nova-turn.ts";

const invalidLink = 'Link adhura ya invalid lag raha hai. Plivex app mein wapas jaakar “Nova on WhatsApp” dobara tap karein, phir message bina edit kiye send karein.';
const openApp = "Please open Plivex to review or approve this request.";
const unknown = 'Nova se baat karne ke liye Plivex app mein “Nova on WhatsApp” tap karein.';
const maxMessageAge = 60 * 60;

export async function handleNovaMessage(admin: any, entryId: string, value: any, message: any) {
  const { enabled, accessToken, phoneId, accountIds, secret, graph } = novaWhatsAppConfig();
  if (!enabled || !accessToken || !phoneId || !secret || !accountIds.includes(entryId) || value?.metadata?.phone_number_id !== phoneId) return;
  if (!/^[1-9][0-9]{7,14}$/.test(message?.from || "") || !/^[A-Za-z0-9_.=:+/-]{6,220}$/.test(message?.id || "") || message.group_id || message.chat_type === "group") return;
  const sentAt = Number(message.timestamp);
  if (!Number.isSafeInteger(sentAt) || sentAt > Date.now() / 1000 + maxMessageAge) return;
  const sender = await channelDigest(secret, "sender", message.from);
  const eventKey = await channelDigest(secret, "event", message.id);
  const reply = async (operation: string, content?: object, lease?: string) => {
    const result = await admin.rpc("main_workspace_wa_reply", {
      sender, event_key: eventKey, operation, content: content ?? null, lease: lease ?? null,
    });
    if (result.error || result.data?.busy) throw new Error("CHANNEL_REPLY_RETRY");
    return result.data;
  };
  const deliver = async (pending: { content: object; lease: string }) => {
    try {
      const response = await fetch(graph + "/" + encodeURIComponent(phoneId) + "/messages", {
        method: "POST", headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({ messaging_product: "whatsapp", to: message.from, ...pending.content }),
      });
      if (!response.ok) throw new Error("CHANNEL_PROVIDER_RETRY");
    } catch {
      await reply("release", undefined, pending.lease);
      throw new Error("CHANNEL_PROVIDER_RETRY");
    }
    await reply("finish", undefined, pending.lease);
  };
  const pending = await reply("claim");
  if (pending) return await deliver(pending);
  if (Date.now() / 1000 - sentAt > maxMessageAge) return;

  const { text, code, linkAttempt, untrusted, tooLong } = readWhatsAppTextEnvelope(message);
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
  const send = async (body: string, buttons?: { id: string; title: string }[], permission?: string, overviewRole?: string) => {
    const content = buttons ? { type: "interactive", interactive: { type: "button", body: { text: body },
      action: { buttons: buttons.map(button => ({ type: "reply", reply: button })) } } } : { type: "text", text: { body } };
    const staged = await reply("stage", { ...content, permission, overview_role: overviewRole });
    if (staged) await deliver(staged);
  };
  if (data.kind === "invalid_link") return await send(invalidLink);
  if (data.kind === "unknown") return await send(unknown);
  if (data.kind === "confirm_in_app") return await send("Message mil gaya. Plivex app mein masked number verify karke Confirm tap karein.");
  const trustedActor = await resolveWhatsAppActor(admin, data.link, data.event);
  if (!trustedActor) return;
  const hinglish = /\b(mere|mera|karo|karna|chahiye|banao|haan|badlo|bhejo|dikhao|ji)\b/i.test(text);
  const review = hinglish ? "Isko review ya approve karne ke liye Plivex app kholein." : openApp;
  if (tooLong) return await send("Please resend one request within 1,200 characters. No new action taken.");
  if (untrusted) return await send(review);
  if (media) {
    const captionPause = pauseReply(message[message.type]?.caption);
    if (captionPause) return await send(captionPause);
  }
  if (media) {
    try {
      if (!(await tool("reserve_media"))?.ok) return send("Media limit reached. Please open Plivex.");
      const { fields, digest, arithmetic } = await readWhatsAppMedia(message[message.type], graph, accessToken, phoneId);
      if (fields.kind === "unknown" || fields.confidence === "low") return send(
        hinglish ? "Confidence kam hai. Details Plivex app mein manually check karein." : "Low confidence. Please open Plivex and check the details yourself.");
      const warning=documentWarning(arithmetic,fields.currency);
      if(warning)return await send(warning);
      const similar = fields.amount && fields.date && fields.party ? JSON.stringify([fields.kind, fields.amount, fields.currency, fields.date, fields.party.toLowerCase()]) : null;
      const draft = await business("document", {
        ...fields,
        media_source_id: message[message.type].id,
        media_mime: message[message.type].mime_type,
        fingerprint: fields.reference ? await channelDigest(secret, "media-reference", fields.reference) : null,
        secondary_fingerprint: similar ? await channelDigest(secret, "media-similarity", similar) : null,
        file_fingerprint: await channelDigest(secret, "media-file", digest),
      });
      if (draft?.error === "POSSIBLE_DUPLICATE") return send("This looks like a duplicate. Please check the draft in Plivex.");
      if (!draft?.ok) return send(review);
      return send([
        fields.suggested_category || "Document",
        fields.kind==="supplier_bill" ? (arithmetic.status==="match"?"Line totals match":"Line totals not verified") : "",
        fields.currency && fields.amount ? `${fields.currency} ${fields.amount}` : "",
        [fields.date, fields.time].filter(Boolean).join(" "),
        fields.direction || "",
        fields.reference ? `Ref ending ${fields.reference.slice(-4)}` : "",
        (hinglish ? "Bharosa: " : "Confidence: ") + fields.confidence,
        hinglish ? "Naam aur baaki details app mein check ya correct karein." : "Check or correct the party name and other details in the app.",
        review,
      ].filter(Boolean).join(" · "));
    } catch { return send("Could not read this file. Use a JPEG, PNG or PDF up to 4 MB, or open Plivex."); }
  }
  const button = message.type === "interactive" && message.interactive?.type === "button_reply" ? message.interactive.button_reply?.id : "";
  const selection = /^(save|save-business|edit|cancel):([0-9a-f-]{36})$/.exec(button || "");
  const draftButtons = (id: string, action: string) => [
    { id: (action === "task" ? "save:" : "save-business:") + id, title: "Haan" },
    { id: "edit:" + id, title: "Badlo" }, { id: "cancel:" + id, title: "Cancel" },
  ];
  const editDraft = async (operation: string, payload: object = {}) => {
    const { data: result, error } = await admin.rpc("main_workspace_wa_edit", {
      link_key: data.link, event_key: data.event, operation, payload,
    });
    if (error) throw new Error("CHANNEL_EDIT_FAILED");
    return result;
  };
  if (selection) {
    if (selection[1] === "edit") {
      const result = await editDraft("start", { id: selection[2] });
      return await send(result?.ok ? whatsappEditPrompt(result.action) : review);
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
  const pause = pauseReply(text) ?? scenarioReply(text);
  if (pause) return await send(pause);
  if (/^badlo\b/i.test(text)) {
    const context = await editDraft("context");
    if (!context?.ok) return await send("Draft ke Badlo button ko tap karke edit shuru karein.");
    const details = applyWhatsAppDraftEdit(context.action, context.fields, text);
    if (!details) return await send(whatsappEditPrompt(context.action));
    const draft = await editDraft("apply", { id: context.id, details });
    if (!draft?.ok) return await send("Yeh value save nahi hui. " + whatsappEditPrompt(context.action));
    return await send(whatsappDraftPreview(context.action, draft.fields || details, true), draftButtons(draft.id, context.action));
  }
  const linkedReport = await reportSession(text,
    {channel:"whatsapp",link:data.link,event:data.event,role:trustedActor.role},admin,admin);
  if (linkedReport) return await send(linkedReport.reply,undefined,linkedReport.role ? "nova.overview" : undefined,linkedReport.role);
  const topic = async (kind: string | null) => {
    try {
      const result = await admin.rpc("main_workspace_wa_topic", { link_key:data.link, event_key:data.event, topic:kind });
      return result.error ? null : result.data;
    } catch { return null; }
  };
  const follow = followupLanguage(text);
  const ownerQuestion = resolveRead(text, follow ? {kind:await topic(null)} : null);
  if (follow && !ownerQuestion) return await send(follow === "hi"
    ? "Kis cheez ko dobara dekhein — business update, sales growth ya personal tasks?"
    : "Which report should I check — business overview, sales growth or personal tasks?");
  if (ownerQuestion?.kind === "growth") {
    const result = await admin.rpc("main_workspace_wa_growth", { link_key: data.link, event_key: data.event });
    const snapshot = !result.error && result.data?.role === trustedActor.role ? result.data : null;
    if (snapshot) await topic("growth");
    return await send(growthReview(snapshot, ownerQuestion.lang, ownerQuestion.percent) + (ownerQuestion.followup ? growthNext(snapshot, ownerQuestion.lang) : ""), undefined,
      snapshot ? "nova.overview" : undefined, snapshot ? trustedActor.role : undefined);
  }
  if (ownerQuestion?.kind === "work") {
    return await send(ownerQuestion.lang === "hi"
      ? "Personal tasks se team ka daava verify nahi hota. Plivex app mein Nova ko yahi sawaal bhejein. Team report ke liye “Team workload” likhein."
      : "Personal tasks cannot verify a team claim. Ask Nova in the app for “Team workload” or repeat this question there.");
  }
  const language = ownerQuestion?.kind === "brief" ? ownerQuestion.lang : null;
  if (language) {
    const snapshot = await admin.rpc("main_workspace_wa_overview", { link_key: data.link, event_key: data.event });
    const brief = !snapshot.error && snapshot.data?.role === trustedActor.role
      ? renderBrief(snapshot.data, language) : null;
    if (brief) await topic("brief");
    if (brief) return await send(brief + (follow ? briefNext(language, snapshot.data.overdue, trustedActor.role === "accountant" ? 0 : snapshot.data.lowStock) : ""), undefined, "nova.overview", trustedActor.role);
    return await send(language === "hi"
      ? "Abhi verified business figures nahi mil paaye. Iska matlab zero sales nahi hai. Personal tasks ke liye “mere tasks” likhein."
      : "I couldn’t verify your business figures. This does not mean zero sales. Try “my tasks” for your personal task list.");
  }
  const help = whatsappQuickHelp(text);
  if (help) return await send(help);
  if (/^(nova )?(my tasks|mere tasks)[.!]?$/i.test(text) && BUSINESS_MODULE_CATALOG.tasks.readTools.includes("list_my_tasks")) {
    const result = await tool("list_my_tasks");
    return await send(result?.ok ? (hinglish ? `Aapke ${result.count} open personal tasks hain.` : `You have ${result.count} open personal tasks.`) : review, undefined, result?.ok ? "tasks.read" : undefined);
  }
  if (/\b(salary|payroll|aadhaar|aadhar|pan number|bank account|password|secret|tax filing)\b/i.test(text)) {
    return await send(review);
  }
  const approvalDraft = parseWhatsAppApprovalDraft(text);
  if (approvalDraft && isQuestion(text)) return await send(
    /[\u0900-\u097f]|\b(?:kya|niyam|kitna|batao|hai)\b/i.test(text)
      ? "Kis payment ya record ki baat hai? Reference aur sawaal likhein. Koi approval draft nahi bana."
      : "Which record are you asking about? Include its reference and what you want to check. No approval draft was created.");
  if (approvalDraft) {
    const result = await tool("approval_preview", approvalDraft);
    return await send(result?.ok ? (hinglish
      ? "Approval draft ready hai. Nova on WhatsApp mein review karke Plivex app se approval request bhejein."
      : "Approval draft is ready. Review it in Nova on WhatsApp and request approval in the Plivex app.") : review);
  }
  const task = /^(?:nova\s+)?(?:create task|task banao|task)\s*[:–-]\s*(.{2,120})$/i.exec(text);
  if (task && ASSISTANT_WRITE_TOOLS.create_task.approval === "user_confirmation") {
    const draft = await tool("task_preview", { title: task[1] });
    if (!draft?.ok) return await send(review);
    return await send(whatsappDraftPreview("task", { title: task[1] }, hinglish), draftButtons(draft.id, "task"));
  }
  const structured = parseWhatsAppBusinessDraft(text);
  if (structured && WHATSAPP_DRAFT_TOOLS[structured.action as keyof typeof WHATSAPP_DRAFT_TOOLS]?.approval === "user_confirmation") {
    const draft = await business("preview", structured);
    if (draft?.error === "LEAD_NOT_UNIQUE") return await send(hinglish ? "Us naam ka ek hi lead hona chahiye. Plivex mein lead select karein." : "Select the exact lead in Plivex before adding a note.");
    if (!draft?.ok) return await send(review);
    return await send(whatsappDraftPreview(structured.action, draft.fields || structured.details, hinglish), draftButtons(draft.id, structured.action));
  }
  if (/\b(invoice|quotation|expense|lead|receipt|note|crm)\b|\b[0-9]{2,6}\s*(?:pcs|pieces)\b/i.test(text)) {
    if (!isQuestion(text)) await tool("business_preview", { category: /lead|crm|pcs|pieces/i.test(text) ? "Lead" : "Business request", note: "Review this WhatsApp request in the app. No action was executed." });
    return await send(review);
  }
  const turn = await runWhatsAppNovaTurn(admin, trustedActor, data.link, data.event, text);
  if (turn.ok) return await send(turn.reply);
  return await send(WHATSAPP_NOVA_FALLBACK_REPLY);
}
