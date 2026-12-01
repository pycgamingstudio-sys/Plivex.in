import { supabase } from "@/api/backendClient";
// Real workspace figures only. Queries use the signed-in user's JWT, workspace_id and database RLS.
// workspace_business_insights deliberately denies client reads, so insights are derived from RLS-readable records instead.
const ymd = (d) => d.toLocaleDateString("en-CA");
const money = (n, cur) => { try { return new Intl.NumberFormat(undefined, { style: "currency", currency: cur, maximumFractionDigits: 0 }).format(n); } catch { return cur + " " + Math.round(n); } };
const sum = (rows, key) => rows.reduce((t, r) => t + (Number(r[key]) || 0), 0);
const fail = (...rs) => { const e = rs.find((r) => r.error); if (e) throw new Error(e.error.message || "Could not load overview"); };
const capped = (result, label) => { if ((result.count ?? 0) >= 2000) throw new Error(label + " has reached the 2,000-row overview limit. A database aggregate is required before totals can be shown safely."); };

export async function loadPlivexOverview({ workspaceId }) {
  if (!workspaceId) throw new Error("Your signed-in Main Workspace could not be verified.");
  const now = new Date();
  const today = ymd(now);
  const monthStart = ymd(new Date(now.getFullYear(), now.getMonth(), 1));
  const q = (t, cols) => supabase.from(t).select(cols, { count: "exact" }).eq("workspace_id", workspaceId);
  const [ws, inv, exp, stk] = await Promise.all([
    supabase.from("workspace_settings").select("currency_code").eq("workspace_id", workspaceId).maybeSingle(),
    q("invoices", "number,client_name,issue_date,due_date,status,total,currency,is_draft").eq("is_draft", false).limit(2000),
    q("expenses", "amount,date,currency_code").gte("date", monthStart).limit(2000),
    q("stock", "name,sku,quantity,unit,low_stock").limit(2000),
  ]);
  fail(ws, inv, exp, stk);
  capped(inv, "Invoices"); capped(exp, "Expenses"); capped(stk, "Stock");
  const cur = ws.data?.currency_code || "INR";
  const same = (c) => !c || c === cur;
  const invoices = (inv.data || []).filter((r) => same(r.currency));
  const sales = invoices.filter((r) => r.issue_date >= monthStart && !["cancelled","void"].includes(String(r.status||"").toLowerCase()));
  const pending = invoices.filter((r) => !["paid", "cancelled", "void", "written_off"].includes(String(r.status || "").toLowerCase()));
  const overdue = pending.filter((r) => r.due_date && r.due_date < today);
  const spent = (exp.data || []).filter((r) => same(r.currency_code));
  const low = (stk.data || []).filter((r) => Number(r.low_stock ?? 5) > 0 && Number(r.quantity) <= Number(r.low_stock ?? 5));
  const days = Array.from({ length: 7 }, (_, i) => new Date(now.getTime() - (6 - i) * 864e5));
  const daily = days.map((d) => sum(invoices.filter((r) => r.issue_date === ymd(d)), "total"));
  const insights = [];
  if (overdue.length) insights.push({ title: "Overdue invoices need attention", summary: overdue.length + " open invoices have passed their due date.", severity: "high", prompt: "Overdue invoices dikhao" });
  if (low.length) insights.push({ title: "Some products are at reorder level", summary: low.length + " products are at or below their configured reorder level.", severity: "medium", prompt: "Low stock products dikhao" });
  const blocks = [{ type: "kpis", items: [
    { label: "Sales this month", value: money(sum(sales, "total"), cur), prompt: "Is mahine ki sales ka summary do" },
    { label: "Pending invoices", value: String(pending.length), delta: overdue.length ? overdue.length + " overdue" : undefined, tone: overdue.length ? "down" : undefined, prompt: "Pending invoices dikhao" },
    { label: "Expenses this month", value: money(sum(spent, "amount"), cur), prompt: "Is mahine ka expense vs sales batao" },
    { label: "Low stock", value: String(low.length), tone: low.length ? "down" : undefined, prompt: "Low stock products dikhao" },
  ] }];
  if (daily.some((v) => v > 0)) blocks.push({ type: "chart", kind: "bar", title: "Sales, last 7 days (" + cur + ")", labels: days.map((d) => d.toLocaleDateString(undefined, { weekday: "short" })), values: daily });
  if (insights.length) blocks.push({ type: "insights", items: insights });
  return blocks;
}
