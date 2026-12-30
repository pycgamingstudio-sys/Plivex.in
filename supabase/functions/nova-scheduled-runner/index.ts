import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { buildNovaScheduledReport, classifyNovaScheduledPrompt, nextNovaRunAt, novaDateOnlyInTimezone } from "./nova-scheduled-tasks.mjs";

const safeEqual = (left: string, right: string) => {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const EMPTY = { data: [], error: null };
const roleCanRun = (mode: string, role: string) => {
  if (mode === "low_stock") return ["admin", "manager", "storekeeper"].includes(role);
  if (mode === "expenses") return ["admin", "manager", "accountant"].includes(role);
  if (mode === "sales" || mode === "pending_invoices" || mode === "overdue_invoices" || mode === "overview") return ["admin", "manager", "accountant"].includes(role);
  return false;
};

async function executeTask(admin: any, task: any) {
  const idempotencyKey = String(task.id) + ":" + String(new Date(task.last_run_at || Date.now()).getTime());
  const { data: membership, error: membershipError } = await admin.from("workspace_members")
    .select("role,status").eq("workspace_id", task.workspace_id).eq("user_id", task.created_by).maybeSingle();
  if (membershipError || !membership || membership.status !== "active") {
    return { status: "failed", result: { message: "The task owner no longer has active workspace access. The task has been paused." }, disable: true, idempotencyKey };
  }

  const mode = classifyNovaScheduledPrompt(task.prompt);
  if (!mode || task.approval_required || !roleCanRun(mode, String(membership.role || ""))) {
    return {
      status: "needs_approval",
      result: { message: "This scheduled request is not in the automatic read-only report allowlist, or its current permission requires review. No business record was changed.", prompt: task.prompt },
      disable: true,
      idempotencyKey,
    };
  }

  const asOfDate = novaDateOnlyInTimezone(new Date(), task.timezone || "UTC");
  const since = new Date(Date.parse(asOfDate+"T00:00:00Z") - 6*86400000).toISOString().slice(0,10);
  const needsInvoices = ["sales", "pending_invoices", "overdue_invoices", "overview"].includes(mode);
  const needsExpenses = ["expenses", "overview"].includes(mode);
  const needsStock = ["low_stock", "overview"].includes(mode);
  const actor = {p_workspace_id:task.workspace_id,p_user_id:task.created_by};
  const scope = await admin.rpc("main_workspace_user_can_access_scope",{...actor,p_scope_type:"workspace",p_scope_id:"*"});
  const invoiceAccess = needsInvoices
    ? await admin.rpc("main_workspace_user_has_permission",{...actor,p_permission_key:"invoice.read"})
    : {data:true,error:null};
  if (scope.error || invoiceAccess.error) throw scope.error || invoiceAccess.error;
  if (scope.data!==true || invoiceAccess.data!==true || (needsStock && membership.role==="accountant")) {
    return {status:"needs_approval",result:{message:"Workspace report access needs review."},disable:true,idempotencyKey};
  }
  const [invoiceResult, expenseResult, stockResult] = await Promise.all([
    needsInvoices
      ? (() => { const query = admin.from("invoices").select("number,total,status,issue_date,due_date,currency,is_draft").eq("workspace_id", task.workspace_id).lte("issue_date",asOfDate).limit(500); if (mode === "pending_invoices") return query; if (mode === "overdue_invoices") return query.order("due_date", { ascending: true, nullsFirst: false }); return query.gte("issue_date", since); })()
      : Promise.resolve(EMPTY),
    needsExpenses
      ? admin.from("expenses").select("vendor,category,amount,currency_code,date,status").eq("workspace_id", task.workspace_id).gte("date", since).lte("date",asOfDate).limit(500)
      : Promise.resolve(EMPTY),
    needsStock
      ? admin.from("stock").select("name,quantity,unit,low_stock").eq("workspace_id", task.workspace_id).limit(500)
      : Promise.resolve(EMPTY),
  ]);
  if (invoiceResult.error || expenseResult.error || stockResult.error) {
    throw invoiceResult.error || expenseResult.error || stockResult.error;
  }
  const report = buildNovaScheduledReport(mode, {
    invoices: invoiceResult.data || [],
    expenses: expenseResult.data || [],
    stock: stockResult.data || [],
    asOfDate,
  });
  if (!report) throw new Error("Unsupported scheduled report");
  const limited=[invoiceResult,expenseResult,stockResult].some(r=>(r.data||[]).length>=500);
  return {
    status: "succeeded",
    result: { ...report, text:(limited?"Partial report · up to 500 rows per module.\n":"")+report.text, generated_at: new Date().toISOString(), window_days: mode === "pending_invoices" || mode === "overdue_invoices" || mode === "low_stock" ? null : 7, limited_snapshot: (invoiceResult.data || []).length >= 500 || (expenseResult.data || []).length >= 500 || (stockResult.data || []).length >= 500 },
    disable: false,
    idempotencyKey,
  };
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Scheduler is not configured." }, 503);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const supplied = request.headers.get("x-nova-cron-secret") || "";
  const { data: config, error: configError } = await admin.from("nova_scheduler_config")
    .select("secret").eq("singleton", true).maybeSingle();
  const expected = String(config?.secret || "");
  if (configError || expected.length < 32 || supplied.length < 32 || !safeEqual(supplied, expected)) {
    return json({ error: "Unauthorized scheduler request." }, 401);
  }

  const { data: tasks, error: claimError } = await admin.rpc("claim_due_nova_scheduled_tasks", { p_limit: 20 });
  if (claimError) {
    console.error("Nova scheduled task claim failed", claimError.message);
    return json({ error: "Could not claim scheduled tasks." }, 500);
  }

  const outcomes = [];
  for (const task of tasks || []) {
    const startedAt = new Date(task.last_run_at || Date.now()).toISOString();
    let outcome: any;
    try {
      outcome = await executeTask(admin, task);
    } catch (error) {
      outcome = {
        status: "failed",
        result: { message: "The scheduled report could not be generated. It will be retried at the next scheduled time." },
        disable: false,
        idempotencyKey: String(task.id) + ":" + String(new Date(task.last_run_at || Date.now()).getTime()),
      };
      console.error("Nova scheduled task execution failed", task.id, (error as Error)?.message || "unknown");
    }
    const finishedAt = new Date().toISOString();
    const once = task.schedule_kind === "once";
    let nextRunAt: string | null = null;
    if (!outcome.disable && !once) {
      try { nextRunAt = nextNovaRunAt(task, new Date()); }
      catch { outcome.status = "failed"; outcome.result = { message: "The task timezone or recurrence settings are invalid." }; outcome.disable = true; }
    }
    if (outcome.disable || once) {
      nextRunAt = null;
    }
    const { error: runError } = await admin.from("nova_task_runs").upsert({
      task_id: task.id, workspace_id: task.workspace_id, created_by: task.created_by,
      status: outcome.status, idempotency_key: outcome.idempotencyKey,
      result: outcome.result, error_code: outcome.status === "failed" ? "SCHEDULED_REPORT_FAILED" : null,
      started_at: startedAt, completed_at: finishedAt,
    }, { onConflict: "workspace_id,idempotency_key", ignoreDuplicates: true });
    if (runError) console.error("Nova scheduled run log failed", task.id, runError.message);
    const { error: taskUpdateError } = await admin.from("nova_scheduled_tasks").update({
      enabled: !outcome.disable && !once,
      next_run_at: nextRunAt,
      last_status: outcome.status,
      updated_at: finishedAt,
    }).eq("id", task.id).eq("workspace_id", task.workspace_id);
    if (taskUpdateError) console.error("Nova scheduled task state update failed", task.id, taskUpdateError.message);
    outcomes.push({ task_id: task.id, status: outcome.status });
  }
  return json({ ok: true, claimed: (tasks || []).length, outcomes });
});
