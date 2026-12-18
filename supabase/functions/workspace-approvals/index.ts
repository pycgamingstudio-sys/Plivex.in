import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const ORIGINS = new Set(["https://plivex.in","https://www.plivex.in","https://plivex.netlify.app"]);
const allowed = (origin: string | null) => !origin || ORIGINS.has(origin) || /^https:\/\/(?:[a-z0-9-]+\.)?[a-z0-9-]+\.(?:pages|workers)\.dev$/.test(origin);
const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && allowed(origin) ? origin : "https://plivex.in",
  "Vary": "Origin",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-correlation-id",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
});
const json = (body: unknown, status = 200, origin: string | null = null) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json", "Cache-Control": "no-store" } });
const isObject = (value: unknown): value is Record<string, any> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const clean = (value: unknown, max = 200) => String(value ?? "").trim().slice(0, max);
const ACTIONS = new Set(["expense.create","expense.update","invoice.issue","invoice.payment.record","invoice.refund","payroll.finalize","purchase_order.approve","purchase_order.receive","journal.post","bank.credit.allocate","bank.debit.allocate","bank.pay","payment.refund","tax.activate","period.reopen","stock.adjustment","stock.transfer","inventory.writeoff","document.delete","document.export"]);
const ROLES = new Set(["admin","manager","accountant","employee","storekeeper"]);
const CONDITION_KEYS = new Set(["entity_types","document_types","branch_ids","cost_centres","risk_levels"]);
const safeStringList = (value: unknown, max = 40) =>
  Array.isArray(value) && value.length <= max && value.every((item) => typeof item === "string" && item.length > 0 && item.length <= 160)
    ? [...new Set(value)] : null;

async function setup(req: Request) {
  const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) throw new Error("SERVICE_NOT_CONFIGURED");
  const authorization = req.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) throw new Error("AUTH_REQUIRED");
  const auth = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error: authError } = await auth.auth.getUser();
  if (authError || !user) throw new Error("AUTH_REQUIRED");
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: profile, error: profileError } = await admin.from("profiles").select("workspace_id").eq("id", user.id).maybeSingle();
  if (profileError || !profile?.workspace_id) throw new Error("WORKSPACE_NOT_FOUND");
  const workspaceId = String(profile.workspace_id);
  const { data: member, error: memberError } = await admin.from("workspace_members")
    .select("id,role,status").eq("workspace_id", workspaceId).eq("user_id", user.id).eq("status", "active").maybeSingle();
  if (memberError || !member) throw new Error("WORKSPACE_MEMBERSHIP_REQUIRED");
  return { admin, user, workspaceId, member };
}

async function requirePermission(ctx: any, key: string) {
  const { data, error } = await ctx.admin.rpc("main_workspace_user_has_permission", {
    p_workspace_id: ctx.workspaceId, p_user_id: ctx.user.id, p_permission_key: key,
  });
  if (error || data !== true) throw new Error("ACCESS_DENIED");
}

async function loadSnapshot(ctx: any, body: any) {
  const entityType = clean(body.entityType, 80);
  const entityId = body.entityId == null || body.entityId === "" ? null : clean(body.entityId, 80);
  if (!entityType) throw new Error("INVALID_ENTITY_TYPE");
  if (!entityId) {
    if (!isObject(body.snapshot)) throw new Error("APPROVAL_SNAPSHOT_REQUIRED");
    // For pre-create requests the submitted object is the exact proposed payload;
    // the eventual write path must use the returned approval snapshot hash.
    const snapshot = body.snapshot;
    const amount = Number(body.amount);
    const snapshotAmount = Number(snapshot.total ?? snapshot.amount ?? snapshot.amount_total ?? amount);
    if (!Number.isFinite(amount) || amount < 0 || !Number.isFinite(snapshotAmount) || Math.abs(snapshotAmount - amount) > 0.0001) {
      throw new Error("APPROVAL_AMOUNT_MISMATCH");
    }
    return {
      entityType, entityId: null, snapshot,
      context: { document_type: entityType },
      amount, currency: clean(body.currencyCode, 3).toUpperCase(),
    };
  }

  let table = "", select = "";
  if (entityType === "invoice") {
    table = "invoices";
    select = "id,number,client_id,client_name,subtotal,tax_value,cgst,sgst,igst,total,currency,tax_mode,issue_date,due_date,invoice_snapshot,status";
  } else if (entityType === "expense") {
    table = "expenses";
    select = "id,vendor,category,amount,date,method,notes,currency_code,client_id,status";
  } else if (entityType === "purchase_order") {
    table = "purchase_orders";
    select = "id,supplier_name,supplier_reference,status,order_date,expected_date,notes,currency_code";
  } else if (entityType === "journal_entry") {
    table = "journal_entries";
    select = "id,entry_number,entry_date,description,currency_code,source_type,source_id,status";
  } else if (entityType === "bank_transaction") {
    table = "bank_statement_transactions";
    select = "id,import_id,transaction_date,description,reference,amount,direction,currency_code,category,status,matched_invoice_id,matched_expense_id";
  } else {
    throw new Error("UNSUPPORTED_APPROVAL_ENTITY");
  }
  const { data: record, error } = await ctx.admin.from(table).select(select)
    .eq("workspace_id", ctx.workspaceId).eq("id", entityId).maybeSingle();
  if (error || !record) throw new Error("APPROVAL_ENTITY_NOT_FOUND");
  let amount = Number(record.total ?? record.amount ?? body.amount);
  let currency = clean(record.currency ?? record.currency_code ?? body.currencyCode, 3).toUpperCase();
  let snapshot: Record<string, any> = { ...record };
  if (entityType === "invoice" && ["invoice.payment.record","invoice.refund"].includes(String(body.actionType))) {
    const requestedAmount = Number(body.amount);
    if (!Number.isFinite(requestedAmount) || requestedAmount <= 0 || requestedAmount > Number(record.total)
      || (String(record.status).toLowerCase() === "paid" && String(body.actionType) === "invoice.payment.record")) {
      throw new Error("APPROVAL_INVOICE_AMOUNT_INVALID");
    }
    amount = requestedAmount;
    snapshot = { ...record, requested_amount: requestedAmount, approval_action: body.actionType };
  }
  if (entityType === "purchase_order") {
    const { data: items, error: itemError } = await ctx.admin.from("purchase_order_items")
      .select("id,stock_id,quantity_ordered,quantity_received,unit_cost,currency_code")
      .eq("workspace_id", ctx.workspaceId).eq("purchase_order_id", entityId);
    if (itemError || !items?.length) throw new Error("APPROVAL_PURCHASE_ORDER_ITEMS_UNAVAILABLE");
    const lineCurrencies = [...new Set(items.map((item: any) => String(item.currency_code || currency).toUpperCase()))];
    if (lineCurrencies.length !== 1 || lineCurrencies[0] !== currency) throw new Error("APPROVAL_CURRENCY_MISMATCH");
    amount = items.reduce((sum: number, item: any) => sum + Number(item.quantity_ordered) * Number(item.unit_cost), 0);
    if (!Number.isFinite(amount) || amount <= 0 || Math.abs(amount - Number(body.amount)) > 0.0001) throw new Error("APPROVAL_AMOUNT_MISMATCH");
    snapshot = { ...record, items };
  }
  if (entityType === "journal_entry") {
    if (String(record.status).toLowerCase() !== "draft") throw new Error("APPROVAL_JOURNAL_NOT_DRAFT");
    const { data: lines, error: lineError } = await ctx.admin.from("journal_entry_lines")
      .select("account_id,debit,credit,memo").eq("workspace_id", ctx.workspaceId).eq("entry_id", entityId);
    if (lineError || !lines?.length) throw new Error("APPROVAL_JOURNAL_LINES_UNAVAILABLE");
    const debit = lines.reduce((sum: number, line: any) => sum + Number(line.debit || 0), 0);
    const credit = lines.reduce((sum: number, line: any) => sum + Number(line.credit || 0), 0);
    if (Math.abs(debit - credit) > 0.0001 || debit <= 0) throw new Error("APPROVAL_JOURNAL_NOT_BALANCED");
    amount = debit;
    snapshot = { ...record, lines };
  } else if (entityType === "bank_transaction") {
    const transactionAmount = Math.abs(Number(record.amount));
    const requestedAmount = Number(body.amount);
    const expectedDirection = String(body.actionType) === "bank.credit.allocate" ? "credit" : "debit";
    if (!Number.isFinite(transactionAmount) || transactionAmount <= 0 || !Number.isFinite(requestedAmount)
      || requestedAmount <= 0 || requestedAmount > transactionAmount
      || String(record.direction).toLowerCase() !== expectedDirection
      || !["unmatched","suggested"].includes(String(record.status).toLowerCase())
      || record.matched_invoice_id || record.matched_expense_id) throw new Error("APPROVAL_BANK_ALLOCATION_INVALID");
    const relatedId = clean(body.relatedId, 80);
    if (!relatedId) throw new Error("APPROVAL_RELATED_RECORD_REQUIRED");
    if (String(body.actionType) === "bank.credit.allocate") {
      const { data: invoice, error: invoiceError } = await ctx.admin.from("invoices")
        .select("id,number,total,currency,status").eq("workspace_id", ctx.workspaceId).eq("id", relatedId).maybeSingle();
      if (invoiceError || !invoice) throw new Error("APPROVAL_RELATED_RECORD_NOT_FOUND");
      if (String(invoice.currency).toUpperCase() !== String(record.currency_code).toUpperCase()
        || requestedAmount > Number(invoice.total) || String(invoice.status).toLowerCase() === "paid") throw new Error("APPROVAL_RELATED_CURRENCY_MISMATCH");
      snapshot = { ...record, related_invoice: invoice, allocation_amount: requestedAmount, allocation_action: body.actionType };
    } else {
      const { data: expense, error: expenseError } = await ctx.admin.from("expenses")
        .select("id,vendor,category,amount,currency_code,date,method,notes,status")
        .eq("workspace_id", ctx.workspaceId).eq("id", relatedId).maybeSingle();
      if (expenseError || !expense) throw new Error("APPROVAL_RELATED_RECORD_NOT_FOUND");
      if (String(expense.currency_code).toUpperCase() !== String(record.currency_code).toUpperCase()
        || requestedAmount > Number(expense.amount)) throw new Error("APPROVAL_RELATED_CURRENCY_MISMATCH");
      snapshot = { ...record, related_expense: expense, allocation_amount: requestedAmount, allocation_action: body.actionType };
    }
    amount = requestedAmount;
  }
  if (entityType !== "bank_transaction" && !(entityType === "invoice" && ["invoice.payment.record","invoice.refund"].includes(String(body.actionType))) && entityType !== "purchase_order" && (!Number.isFinite(amount) || amount < 0 || Math.abs(amount - Number(body.amount)) > 0.0001)) throw new Error("APPROVAL_AMOUNT_MISMATCH");
  if (!/^[A-Z]{3}$/.test(currency) || currency !== clean(body.currencyCode, 3).toUpperCase()) throw new Error("APPROVAL_CURRENCY_MISMATCH");
  const context: Record<string, string> = { document_type: entityType };
  if (typeof record.branch_id === "string") context.branch_id = record.branch_id;
  if (typeof record.cost_centre === "string") context.cost_centre = record.cost_centre;
  if (typeof record.risk_level === "string") context.risk_level = record.risk_level;
  return { entityType, entityId, snapshot, context, amount, currency };
}

async function handle(ctx: any, body: any) {
  const action = clean(body.action, 40);
  if (action === "policy.list") {
    await requirePermission(ctx, "workspace.configure");
    const { data, error } = await ctx.admin.from("workspace_approval_policies")
      .select("id,action_type,enabled,minimum_amount,currency_code,approval_groups,conditions,expires_after_hours,escalation_after_hours,escalation_role,policy_version,updated_at")
      .eq("workspace_id", ctx.workspaceId).order("action_type");
    if (error) throw new Error("APPROVAL_POLICY_LIST_FAILED");
    return { ok: true, policies: data || [] };
  }
  if (action === "policy.save") {
    await requirePermission(ctx, "workspace.configure");
    const actionType = clean(body.actionType, 60);
    const groups = body.groups;
    const conditions = isObject(body.conditions) ? body.conditions : {};
    if (!ACTIONS.has(actionType) || !Array.isArray(groups) || groups.length < 1 || groups.length > 5) throw new Error("INVALID_APPROVAL_POLICY");
    if (Object.keys(conditions).some((key) => !CONDITION_KEYS.has(key))) throw new Error("INVALID_APPROVAL_CONDITIONS");
    const normalizedConditions: Record<string, string[]> = {};
    for (const [key, value] of Object.entries(conditions)) {
      const list = safeStringList(value, 40);
      if (!list || !list.length) throw new Error("INVALID_APPROVAL_CONDITIONS");
      normalizedConditions[key] = list;
    }
    for (const group of groups) {
      if (!isObject(group) || !["all","any"].includes(group.mode)) throw new Error("INVALID_APPROVAL_GROUP");
      const roles = safeStringList(group.roles, 5);
      if (!roles || !roles.length || roles.some((role) => !ROLES.has(role))) throw new Error("INVALID_APPROVAL_GROUP");
    }
    const minimum = Number(body.minimumAmount);
    const expiry = Number(body.expiresAfterHours ?? 168);
    const escalation = Number(body.escalationAfterHours ?? 24);
    const currency = clean(body.currencyCode, 3).toUpperCase();
    if (!Number.isFinite(minimum) || minimum < 0 || !/^[A-Z]{3}$/.test(currency)
      || !Number.isInteger(expiry) || expiry < 1 || expiry > 2160
      || !Number.isInteger(escalation) || escalation < 1 || escalation > 720
      || !["admin","manager","accountant"].includes(String(body.escalationRole))) throw new Error("INVALID_APPROVAL_POLICY");
    const { data, error } = await ctx.admin.rpc("main_workspace_set_approval_policy_v2", {
      p_workspace_id: ctx.workspaceId, p_actor_id: ctx.user.id, p_action_type: actionType,
      p_enabled: body.enabled !== false, p_minimum_amount: minimum, p_currency_code: currency,
      p_groups: groups, p_conditions: normalizedConditions, p_expires_after_hours: expiry,
      p_escalation_after_hours: escalation, p_escalation_role: body.escalationRole,
    });
    if (error || !data?.ok) throw new Error(data?.reason || "APPROVAL_POLICY_SAVE_FAILED");
    return data;
  }
  if (action === "request.list") {
    await requirePermission(ctx, "approval.read");
    const { data: requests, error } = await ctx.admin.from("workspace_approval_requests")
      .select("id,action_type,entity_type,entity_id,amount,currency_code,requested_by,status,current_level,approval_levels,approval_groups,approval_snapshot_hash,approval_snapshot,expires_at,stale_at,created_at")
      .eq("workspace_id", ctx.workspaceId).order("created_at", { ascending: false }).limit(200);
    if (error) throw new Error("APPROVAL_QUEUE_UNAVAILABLE");
    const ids = (requests || []).map((item: any) => item.id);
    const [parallel, sequential] = ids.length ? await Promise.all([
      ctx.admin.from("workspace_approval_group_steps").select("id,request_id,group_no,approval_mode,approver_role,status,due_at,escalated_at,decision_note").eq("workspace_id", ctx.workspaceId).in("request_id", ids),
      ctx.admin.from("workspace_approval_steps").select("id,request_id,level,approver_role,status,due_at,escalated_at,decision_note").eq("workspace_id", ctx.workspaceId).in("request_id", ids),
    ]) : [{ data: [], error: null }, { data: [], error: null }];
    if (parallel.error || sequential.error) throw new Error("APPROVAL_QUEUE_UNAVAILABLE");
    const byId = new Map<string, any>((requests || []).map(({approval_snapshot, ...item}: any) => {
      const contract = item.action_type === "contract.send" ? {
        title: approval_snapshot?.title, revision: approval_snapshot?.revision, signer: approval_snapshot?.signer_email,
      } : undefined;
      const campaign = item.action_type==="marketing.send" ? {subject:approval_snapshot?.subject,body:approval_snapshot?.body,
        channel:approval_snapshot?.channel,country:approval_snapshot?.country,count:approval_snapshot?.recipients?.length,
        schedule:approval_snapshot?.schedule} : undefined;
      const whatsappDraft = item.action_type === "nova.whatsapp.high_impact.review" ? {
        category: approval_snapshot?.category, reference: approval_snapshot?.reference,
      } : undefined;
      const whatsappTransaction = item.action_type === "whatsapp.transactional.send" ? {
        name: approval_snapshot?.name, language: approval_snapshot?.language, phone: approval_snapshot?.phone,
        values: approval_snapshot?.values, consent: approval_snapshot?.consent,
      } : undefined;
      const automationReview = item.entity_type === "automation_review" ? {
        title: approval_snapshot?.title, event: approval_snapshot?.event_type, sourceId: approval_snapshot?.entity_id,
      } : undefined;
      return [item.id, { ...item, contract, campaign, whatsapp_draft: whatsappDraft, whatsapp_transaction: whatsappTransaction, automation_review: automationReview, parallel_steps: [], steps: [] }];
    }));
    for (const step of parallel.data || []) byId.get(step.request_id)?.parallel_steps.push(step);
    for (const step of sequential.data || []) byId.get(step.request_id)?.steps.push(step);
    return { ok: true, requests: [...byId.values()] };
  }
  if (action === "request.create") {
    await requirePermission(ctx, "approval.request");
    const actionType = clean(body.actionType, 60);
    if (!ACTIONS.has(actionType)) throw new Error("INVALID_APPROVAL_ACTION");
    const record = await loadSnapshot(ctx, body);
    const { data, error } = await ctx.admin.rpc("main_workspace_request_approval_v2", {
      p_workspace_id: ctx.workspaceId, p_actor_id: ctx.user.id, p_action_type: actionType,
      p_entity_type: record.entityType, p_entity_id: record.entityId,
      p_amount: record.amount, p_currency_code: record.currency,
      p_snapshot: record.snapshot, p_context: record.context,
    });
    if (error || !data?.ok) throw new Error(data?.reason || "APPROVAL_REQUEST_FAILED");
    return data;
  }
  if (action === "request.decide") {
    await requirePermission(ctx, "approval.decide");
    if (typeof body.requestId !== "string" || !["approve","reject"].includes(String(body.decision))) throw new Error("INVALID_APPROVAL_DECISION");
    const { data, error } = await ctx.admin.rpc("main_workspace_decide_approval_v2", {
      p_workspace_id: ctx.workspaceId, p_actor_id: ctx.user.id, p_request_id: body.requestId,
      p_decision: body.decision, p_note: clean(body.note, 1000),
    });
    if (error || !data?.ok) throw new Error(data?.reason || "APPROVAL_DECISION_FAILED");
    return data;
  }
  if (action === "request.cancel") {
    if (typeof body.requestId !== "string") throw new Error("INVALID_APPROVAL_REQUEST");
    if (ctx.member.role !== "admin" && ctx.member.role !== "manager") {
      const { data: own, error: readError } = await ctx.admin.from("workspace_approval_requests")
        .select("id,requested_by").eq("workspace_id", ctx.workspaceId).eq("id", body.requestId).maybeSingle();
      if (readError || own?.requested_by !== ctx.user.id) throw new Error("ACCESS_DENIED");
    }
    const { data, error } = await ctx.admin.rpc("main_workspace_cancel_approval_v2", {
      p_workspace_id: ctx.workspaceId, p_actor_id: ctx.user.id, p_request_id: body.requestId,
    });
    if (error || !data?.ok) throw new Error(data?.reason || "APPROVAL_CANCEL_FAILED");
    return data;
  }
  throw new Error("UNKNOWN_ACTION");
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (!allowed(origin)) return json({ ok: false, error: "ORIGIN_NOT_ALLOWED" }, 403, origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return json({ ok: false, error: "METHOD_NOT_ALLOWED" }, 405, origin);
  try {
    const ctx = await setup(req);
    const body = await req.json();
    if (!isObject(body)) throw new Error("INVALID_REQUEST");
    return json(await handle(ctx, body), 200, origin);
  } catch (caught) {
    const code = caught instanceof Error ? caught.message : "REQUEST_FAILED";
    const status = code === "AUTH_REQUIRED" ? 401
      : code === "ACCESS_DENIED" || code === "WORKSPACE_MEMBERSHIP_REQUIRED" ? 403
      : code === "APPROVAL_ENTITY_NOT_FOUND" || code === "APPROVAL_RELATED_RECORD_NOT_FOUND" ? 404
      : code.startsWith("INVALID_") || code.endsWith("_REQUIRED") || code.includes("MISMATCH") || code.includes("NOT_DRAFT") || code.includes("NOT_BALANCED") || code.includes("ALLOCATION_INVALID") || code.includes("AMOUNT_INVALID") ? 400
      : code === "approval_expired" ? 409 : code.includes("UNAVAILABLE") ? 503 : 500;
    return json({ ok: false, error: code }, status, origin);
  }
});
