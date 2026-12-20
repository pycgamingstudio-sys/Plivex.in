import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { api, config, majorToMinorUnits } from "./cashfree.ts";
import { mandatePlan, requestId } from "./lifecycle.mjs";
import { checkoutQuote } from "./plans-v2.ts";
type DB = SupabaseClient;
export async function transition(db: DB, id: string, action: string, args: Record<string, unknown> = {}) {
  const { data, error } = await db.rpc("plivex_billing_transition", {
    p_id: id,
    p_action: action,
    p_args: args,
  });
  if (error) throw Error("Billing transition unavailable");
  return data;
}
export async function cf(path: string, body?: unknown, key?: string) {
  return await api(path, {
    method: body ? "POST" : "GET",
    signal: AbortSignal.timeout(8000),
    headers: { "x-api-version": "2025-01-01", ...(key ? { "x-idempotency-key": key } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
}
export async function switchPlan(ref: string, plan: string, key: string) {
  const path = "/subscriptions/" + encodeURIComponent(ref);
  const current = await cf(path);
  if (current.subscription_id !== ref || current.subscription_status !== "ACTIVE") throw Error("Not active");
  if (current.plan_details?.plan_id === plan) return;
  await cf(path + "/manage", {
    subscription_id: ref,
    action: "CHANGE_PLAN",
    action_details: { plan_id: plan },
  }, key);
  const updated = await cf(path);
  if (updated.plan_details?.plan_id !== plan) throw Error("Plan not confirmed");
}
export async function cashfreeEvent(db: DB, event: any) {
  const d = event.data || {};
  const orderId = d.order?.order_id;
  const ref = orderId || d.subscription_id || d.subscription_details?.subscription_id;
  const request = requestId(ref);
  if (!request) return false;
  const { data: c, error } = await db.rpc("plivex_change_lookup", { p_request: request });
  if (error || !c) throw Error("Unknown payment");
  const { data: s, error: e } = await db.from("subscriptions").select(
    "id,workspace_id,country_code,provider_subscription_id,plan_id,expires_at",
  ).eq("id", c.subscription_id).eq("provider", "cashfree").single();
  if (e || !s) throw Error("Missing subscription");
  const live = config().environment === "production";
  const key = "/subscriptions/" + encodeURIComponent(ref);
  if (orderId) {
    if (c.operation !== "upgrade" || c.state !== "processing") return true;
    const order = await api("/orders/" + ref, { signal: AbortSignal.timeout(8000) });
    if (["EXPIRED", "TERMINATED"].includes(order.order_status)) {
      await transition(db, s.id, "failed", { request });
      return true;
    }
    if (d.payment?.payment_status !== "SUCCESS") return true;
    const receipt = String(d.payment.cf_payment_id);
    if (!/^\d+$/.test(receipt)) throw Error("Invalid receipt");
    const payment = await api("/orders/" + ref + "/payments/" + receipt, {
      signal: AbortSignal.timeout(8000),
    });
    if (
      order.order_id !== ref || order.order_status !== "PAID" || order.order_currency !== "INR" ||
      payment.payment_status !== "SUCCESS" || payment.payment_currency !== "INR" ||
      String(payment.cf_payment_id) !== receipt ||
      majorToMinorUnits(payment.payment_amount) !== c.amount_due ||
      majorToMinorUnits(order.order_amount) !== c.amount_due
    ) throw Error("Invalid payment");
    const target = await checkoutQuote(db, s.workspace_id, c.target, "IN", "cashfree", live);
    if (!target || target.amountMinor !== c.recurring) throw Error("Price mismatch");
    if (s.provider_subscription_id) {
      await switchPlan(s.provider_subscription_id, mandatePlan(target).plan_id, request);
    }
    await transition(db, s.id, "upgrade", {
      request,
      reference: s.provider_subscription_id,
      receipt,
      target: c.target,
      paid: c.amount_due,
      currency: "INR",
      live,
    });
    return true;
  }
  if (c.operation !== "enable") throw Error("Invalid mandate");
  const sub = await cf(key);
  if (sub.subscription_id !== ref) throw Error("Wrong mandate");
  if (c.state === "processing") {
    if (
      ["CANCELLED", "CUSTOMER_CANCELLED", "EXPIRED", "LINK_EXPIRED", "BANK_APPROVAL_REJECTED"].includes(
        sub.subscription_status,
      )
    ) {
      await transition(db, s.id, "failed", { request });
      return true;
    }
    if (sub.subscription_status !== "ACTIVE") return true;
    if (
      sub.plan_details?.plan_currency !== "INR" ||
      majorToMinorUnits(sub.plan_details?.plan_amount ?? sub.plan_details?.plan_recurring_amount) !==
        c.recurring
    ) throw Error("Wrong mandate price");
    await transition(db, s.id, "enabled", { request, reference: ref });
  } else if (s.provider_subscription_id !== ref) return true;
  if (["CANCELLED", "CUSTOMER_CANCELLED", "EXPIRED", "COMPLETED"].includes(sub.subscription_status)) {
    const { error } = await db.from("subscriptions").update({
      cancel_at_period_end: true,
      provider_subscription_id: null,
    }).eq("id", s.id).eq("provider_subscription_id", ref);
    if (error) throw Error("Cancellation pending");
    return true;
  }
  if (event.type === "SUBSCRIPTION_PAYMENT_FAILED" && d.payment_type === "CHARGE") {
    const failed = await cf(key + "/payments/" + encodeURIComponent(d.payment_id));
    if (
      failed.payment_status === "FAILED" && failed.subscription_id === ref &&
      Date.parse(failed.payment_schedule_date) >= Date.parse(s.expires_at) - 86400000
    ) {
      const { error } = await db.from("subscriptions").update({
        payment_status: "failed",
        provider_payment_status: "FAILED",
      })
        .eq("id", s.id).eq("expires_at", s.expires_at).eq("provider_subscription_id", ref);
      if (error) throw Error("Failed payment status pending");
    }
    return true;
  }
  if (event.type !== "SUBSCRIPTION_PAYMENT_SUCCESS" || d.payment_type === "AUTH") return true;
  const pay = await cf(key + "/payments/" + encodeURIComponent(d.payment_id));
  if (pay.payment_type === "AUTH") return true;
  if (
    pay.payment_type !== "CHARGE" || pay.subscription_id !== ref || pay.payment_status !== "SUCCESS" ||
    !pay.cf_payment_id ||
    String(pay.cf_payment_id) !== String(d.cf_payment_id) || !pay.payment_schedule_date
  ) throw Error("Invalid charge");
  const pending = await transition(db, s.id, "read");
  const amount = majorToMinorUnits(pay.payment_amount);
  await transition(db, s.id, "renew", {
    reference: ref,
    receipt: String(pay.cf_payment_id),
    live,
    currency: "INR",
    target: pending.target || s.plan_id,
    start: pay.payment_schedule_date,
    subtotal: amount,
    paid: amount,
  });
  return true;
}
export async function paddleEvent(db: DB, id: string, data: any) {
  const { data: s, error } = await db.from("subscriptions").select(
    "id,plan_id,provider_subscription_id,workspace_id,country_code",
  ).eq("id", id).eq("provider", "paddle").single();
  if (error || !s) throw Error("Subscription not found");
  if (
    !s.plan_id.startsWith("v2_") || !["subscription_update", "subscription_recurring"].includes(data.origin)
  ) return false;
  if (
    data.status !== "completed" || !data.subscription_id ||
    s.provider_subscription_id !== data.subscription_id
  ) throw Error("Invalid payment");
  const upgrade = data.origin === "subscription_update";
  const c = await transition(db, id, "read");
  if (upgrade && !c.id) {
    const { data: seen, error } = await db.from("payment_logs").select("id").eq("provider", "paddle").eq(
      "subscription_id",
      id,
    ).eq("provider_payment_id", data.id).maybeSingle();
    if (!error && seen) return true;
    throw Error("Unexpected change");
  }
  const live = Deno.env.get("PADDLE_ENV") === "production";
  const target = c.target || s.plan_id;
  const q = await checkoutQuote(db, s.workspace_id, target, s.country_code, "paddle", live);
  const items = data.items?.filter((x: any) => x.price?.id === q?.priceId && x.quantity === 1);
  const totals = data.details?.totals;
  if (
    !q || items?.length !== 1 || !totals || (!upgrade && data.items.length !== 1) ||
    (!upgrade && (!data.billing_period?.starts_at || !data.billing_period?.ends_at))
  ) throw Error("Wrong line items");
  await transition(db, id, upgrade ? "upgrade" : "renew", {
    request: c.id,
    reference: data.subscription_id,
    receipt: data.id,
    currency: data.currency_code,
    live,
    target,
    price: q.priceId,
    subtotal: totals.subtotal,
    paid: totals.grand_total ?? totals.total,
    start: data.billing_period?.starts_at,
    end: data.billing_period?.ends_at,
  });
  return true;
}
