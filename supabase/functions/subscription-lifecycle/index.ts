import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { checkoutQuote, isV2Plan } from "../_shared/plans-v2.ts";
import { paddleApi, paddleConfig } from "../_shared/paddle.ts";
import { api, config, majorToMinorUnits, origins } from "../_shared/cashfree.ts";
import { cashfreeEvent, cf, switchPlan, transition } from "../_shared/billing-events.ts";
import { mandatePlan, paddleChange, paddleDue, prorate, reference } from "../_shared/lifecycle.mjs";

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin") || "https://plivex.in";
  const headers = {
    "Access-Control-Allow-Origin": origins.has(origin) ? origin : "https://plivex.in",
    "Vary": "Origin",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST,OPTIONS",
    "Cache-Control": "no-store",
  };
  const json = (data: object, status = 200) => Response.json(data, { headers, status });
  const reject = (error: string, status = 409) => json({ error }, status);
  if (!origins.has(origin)) return reject("Origin denied", 403);
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return reject("POST required", 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const token = req.headers.get("Authorization");
    if (!token?.startsWith("Bearer ")) return reject("Sign in again", 401);
    const { data: { user }, error: auth } = await db.auth.getUser(token.slice(7));
    if (auth || !user) return reject("Sign in again", 401);
    const { data: profile, error: pe } = await db.from("profiles").select("workspace_id,role,full_name").eq(
      "id",
      user.id,
    ).single();
    if (pe || !profile?.workspace_id || !["admin", "owner"].includes(profile.role)) {
      return reject("Only a workspace admin can change billing.", 403);
    }
    const body = await req.json();
    const unavailable = () => body.action==="status"
      ? json({managed:false})
      : reject("Billing review required. Your current access is unchanged.");
    const now = Date.now();
    const { data: rows, error } = await db.from("subscriptions").select(
      "id,workspace_id,provider,provider_subscription_id,plan_id,plan_version,country_code,currency,billing_period,started_at,expires_at,amount_minor_units,cancel_at_period_end",
    )
      .eq("workspace_id", profile.workspace_id).eq("status", "active").is("refunded_at", null).eq(
        "provider_paused",
        false,
      )
      .lte("started_at", new Date(now).toISOString()).gt("expires_at", new Date(now).toISOString()).limit(2);
    if (error) throw error;
    if (rows?.length !== 1) {
      return unavailable();
    }
    const s = rows[0], ref = s.provider_subscription_id;
    const paddle = s.provider === "paddle";
    if (
      s.plan_version !== 2 || !isV2Plan(s.plan_id) || (!paddle && s.provider !== "cashfree") ||
      (paddle && !/^sub_[a-z0-9]{26}$/.test(ref))
    ) {
      return unavailable();
    }
    const { data: access, error: accessError } = await db.rpc("get_access_status", {p_workspace_id: profile.workspace_id});
    if(accessError || access?.planId !== s.plan_id || access?.trialActive ||
      Date.parse(access.expiresAt)!==Date.parse(s.expires_at)) return unavailable();
    const live = paddle ? paddleConfig().environment === "production" : config().environment === "production";
    const environment = live ? "production" : "sandbox";
    const pending = await transition(db, s.id, "read");
    const auto = !!ref && !s.cancel_at_period_end;
    const status = {
      auto,
      provider: s.provider,
      period: s.billing_period,
      until: s.expires_at,
      plan: s.plan_id,
      pending: pending.operation,
      state: pending.state,
      target: pending.target,
    };
    if (body.action === "status") return json(status);
    if (body.action === "sync" && pending.id && s.provider === "cashfree") {
      const order = reference(pending.id);
      if (pending.operation === "enable") await cashfreeEvent(db, { data: { subscription_id: order } });
      if (pending.operation === "upgrade") {
        const payments = await api("/orders/" + order + "/payments", { signal: AbortSignal.timeout(8000) });
        const payment = payments.find((p: any) => p.payment_status === "SUCCESS");
        await cashfreeEvent(db, { data: { order: { order_id: order }, payment } });
      }
      return json({ ok: true });
    }
    if (
      !["preview", "confirm"].includes(body.action) ||
      (pending.id && !(pending.state === "scheduled" && body.plan === s.plan_id && auto))
    ) return reject("A change is already pending or this request is invalid.");
    const target = body.plan;
    if (!isV2Plan(target)) return reject("Choose a valid plan.");
    const q = await checkoutQuote(db, s.workspace_id, target, s.country_code, s.provider, live);
    if (!q || q.period !== s.billing_period || q.currency !== s.currency) {
      return reject("Choose the same billing cycle and workspace currency.");
    }
    const op = target === s.plan_id
      ? (auto ? "stop" : "enable")
      : (q.amountMinor > s.amount_minor_units ? "upgrade" : "downgrade");
    if ((s.cancel_at_period_end && paddle) || (op === "enable" && paddle)) {
      return reject("Your cancellation is already scheduled.");
    }
    if (!auto && op === "downgrade") {
      return reject("Enable auto-renewal first or choose a lower plan when this paid period ends.");
    }
    const until = Date.parse(s.expires_at);
    if (until - now <= (paddle ? 1800000 : 86400000) && op !== "stop") {
      return reject("A payment is too close to renewal. Try again after it settles.");
    }
    const id = body.action === "preview" ? crypto.randomUUID() : String(body.request);
    const code = reference(id);
    const providerPath = "/subscriptions/" + encodeURIComponent(ref || "");
    let due = 0, update;
    const phone = String(user.phone || user.user_metadata?.phone || user.user_metadata?.phone_number || "")
      .replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");
    if (paddle) {
      const remote = (await paddleApi(providerPath, { signal: AbortSignal.timeout(8000) })).data;
      const currentPlan = op === "stop" && pending.state === "scheduled" ? pending.target : s.plan_id;
      const current = await checkoutQuote(db, s.workspace_id, currentPlan, s.country_code, s.provider, live);
      if (
        !current || remote?.id !== ref || remote.status !== "active" || remote.scheduled_change ||
        remote.items?.length !== 1 || remote.items[0].quantity !== 1 ||
        remote.items[0].price?.id !== current.priceId || remote.currency_code !== q.currency ||
        remote.collection_mode !== "automatic"
      ) {
        return reject("Paddle membership has changed. Please refresh billing.");
      }
      if (op !== "stop") {
        update = paddleChange(q.priceId, op);
        const preview = (await paddleApi(providerPath + "/preview", {
          method: "PATCH",
          body: JSON.stringify(update),
          signal: AbortSignal.timeout(8000),
        })).data;
        if (op === "upgrade") due = paddleDue(preview, q.currency);
        else if (preview?.immediate_transaction) {
          return reject("Unexpected immediate charge. No change was made.");
        }
      }
    } else {
      if ((op === "upgrade" || op === "enable") && (!/^\d{10}$/.test(phone) || !user.email)) {
        return reject("Add a valid phone number and email first.");
      }
      if (op === "enable" && until - now < 5 * 86400000) {
        return reject("Allow at least five days for mandate approval.");
      }
      if (op === "upgrade") {
        due = prorate(Number(s.amount_minor_units), q.amountMinor, Date.parse(s.started_at), until, now);
        if (due < 100) return reject("The remaining difference is below the gateway minimum.");
        if (auto) {
          const active = await cf(providerPath);
          if (!(Number(active.plan_details?.plan_max_amount) >= q.amountMinor / 100)) {
            return reject(
              "The current mandate is too small. Stop auto-renewal, upgrade, then approve the new amount.",
            );
          }
        }
      }
    }
    const quote = {
      ...status,
      operation: op,
      plan: target,
      request: id,
      due,
      currency: q.currency,
      recurring: q.amountMinor,
    };
    if (body.action === "preview") return json(quote);
    if (
      body.operation !== op || body.from !== s.plan_id || body.until !== s.expires_at ||
      body.recurring !== q.amountMinor ||
      body.currency !== q.currency || !Number.isSafeInteger(body.due) || body.due < due ||
      body.due > due + 100
    ) return reject("Your quote changed. Review a fresh quote.");
    await transition(db, s.id, "reserve", {
      actor: user.id,
      request: id,
      from: s.plan_id,
      until: s.expires_at,
      operation: op,
      target,
      due,
      recurring: q.amountMinor,
      reference: ref,
      live,
    });
    // Do all read-only checks and catalogue setup before making a reservation permanent.
    let submitted = false;
    try {
      if (op === "stop") {
        submitted = true;
        if (paddle) {
          const stop = await paddleApi(providerPath + "/cancel", {
            method: "POST",
            body: JSON.stringify({ effective_from: "next_billing_period" }),
            signal: AbortSignal.timeout(10000),
          });
          if (stop.data?.scheduled_change?.action !== "cancel") throw Error("Not scheduled");
        } else {
          await cf(providerPath + "/manage", { subscription_id: ref, action: "CANCEL" }, id);
          if (!["CANCELLED", "CUSTOMER_CANCELLED"].includes((await cf(providerPath)).subscription_status)) {
            throw Error("Not cancelled");
          }
        }
        await transition(db, s.id, "stopped", { request: id });
      } else if (paddle) {
        submitted = true;
        const result = await paddleApi(providerPath, {
          method: "PATCH",
          body: JSON.stringify(update),
          signal: AbortSignal.timeout(15000),
        });
        if (result.data?.items?.[0]?.price?.id !== q.priceId) throw Error("Could not confirm change");
        if (op === "downgrade") await transition(db, s.id, "schedule", { request: id });
        // Upgrades are granted only by transaction.completed, never by this PATCH response.
      } else {
        const plan = mandatePlan(q);
        if (op === "enable" || auto) {
          const existing = await cf("/plans/" + plan.plan_id).catch(() => null);
          if (!existing) await cf("/plans", plan, crypto.randomUUID());
          const verified = await cf("/plans/" + plan.plan_id);
          if (
            verified.plan_id !== plan.plan_id || verified.plan_currency !== "INR" ||
            verified.plan_interval_type !== plan.plan_interval_type ||
            majorToMinorUnits(verified.plan_recurring_amount) !== q.amountMinor
          ) throw Error("Wrong plan");
        }
        if (op === "downgrade") {
          submitted = true;
          await switchPlan(ref, plan.plan_id, id);
          await transition(db, s.id, "schedule", { request: id });
        } else if (op === "enable") {
          submitted = true;
          const result = await cf("/subscriptions", {
            subscription_id: code,
            customer_details: {
              customer_name: profile.full_name || "Plivex customer",
              customer_email: user.email,
              customer_phone: phone,
            },
            plan_details: { plan_id: plan.plan_id },
            authorization_details: { authorization_amount: 1, authorization_amount_refund: true },
            subscription_first_charge_time: new Date(until).toISOString().replace(/\.\d+Z$/, "+00:00"),
            subscription_meta: { return_url: origin + "/pricing" },
          }, id);
          if (!result.subscription_session_id) throw Error("No mandate session");
          return json({ environment, subscriptionSessionId: result.subscription_session_id });
        } else {
          submitted = true;
          const result = await api("/orders", {
            method: "POST",
            headers: { "x-idempotency-key": id },
            signal: AbortSignal.timeout(12000),
            body: JSON.stringify({
              order_id: code,
              order_currency: "INR",
              order_amount: due / 100,
              customer_details: { customer_id: user.id, customer_email: user.email, customer_phone: phone },
              order_meta: {
                return_url: origin + "/pricing",
                notify_url: url + "/functions/v1/cashfree-webhook",
              },
            }),
          });
          if (
            result.order_id !== code || !result.payment_session_id ||
            majorToMinorUnits(result.order_amount) !== due
          ) throw Error("Wrong order");
          return json({ environment, paymentSessionId: result.payment_session_id });
        }
      }
      return json({ ok: true });
    } catch (err) {
      // A timeout after a write is ambiguous. Keep the lock until the provider confirms.
      if (!submitted || (err instanceof Error && err.name === "BillingRequestRejected")) {
        await transition(db, s.id, "failed", { request: id });
      }
      throw err;
    }
  } catch {
    return reject("Could not confirm this request. Refresh billing before retrying.", 503);
  }
});
