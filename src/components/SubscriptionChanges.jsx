import { useEffect, useState, useImperativeHandle, useRef } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/api/backendClient";
import { openSubscriptionCheckout } from "@/lib/cashfree";
import { formatPlanPrice } from "@/global/billing/pricing.js";
import { names, price, tiers } from "@/lib/billing/registry.mjs";

async function billing(body) {
  const { data, error } = await supabase.functions.invoke("subscription-lifecycle", { body });
  if (error) {
    const response = await error.context?.clone?.().json().catch(() => null);
    throw Error(response?.error || "Billing is temporarily unavailable.");
  }
  return data;
}
const button =
  "min-h-11 rounded-xl border border-blue-200 px-4 font-semibold text-blue-800 disabled:opacity-50";
const label = (id) => names[tiers.indexOf(id?.split("_")[1])] || "Plan";

export default function SubscriptionChanges({ country, locale, refresh, access, onStatus, preview }) {
  const [status, setStatus] = useState(null);
  const [quote, setQuote] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    billing({ action: "status" }).then((s) => {
      if (active) setStatus(s);
    }).catch((e) => {
      if (active) setStatus({managed:false});
    });
    return () => {
      active = false;
    };
  }, []);
  useEffect(()=>{onStatus?.(status ? {...status,pending:status.pending||busy||!!quote}:null)},[onStatus,status,busy,quote]);
  async function run(action, plan) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await billing({
        ...(action === "confirm" ? quote : {}),
        action,
        plan,
        from: status.plan,
      });
      if (action === "preview") {
        setQuote(result);
        return;
      }
      setQuote(null);
      if (result.paymentSessionId || result.subscriptionSessionId) await openSubscriptionCheckout(result);
      setStatus(await billing({ action: "status" }));
      await refresh?.();
    } catch (e) {
      setQuote(null);
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const container=useRef(null);
  useImperativeHandle(preview,()=>tier=>{
    if(!status || status.managed===false || busy || quote || status.pending)return;
    const target=tier===access.plan ? status.plan : price(country,tier,status.period+"ly")?.id;
    if(!target)return;
    container.current?.scrollIntoView({block:"center"});
    void run("preview",target);
  });
  const date = status?.until && new Date(status.until).toLocaleDateString(locale, { dateStyle: "medium" });
  const amount = (value) => formatPlanPrice(value, quote.currency, locale);
  return (
    <div
      ref={container} id="subscription-changes"
      className="space-y-3 rounded-2xl border bg-white p-4 text-sm text-slate-800"
    >
      <h3 className="font-bold">{access?.planName} · Current plan</h3>
      {access?.expiresAt && <p>Access through {new Date(access.expiresAt).toLocaleDateString(locale,{dateStyle:"medium"})}</p>}
      {error && (
        <p role="alert" className="text-amber-900">
          {error}{" "}<Link className="underline" to="/contact-us">Contact support</Link>
        </p>
      )}
      {!status && !error && <p role="status">Checking the subscription…</p>}
      {status?.managed===false && <p className="text-sm text-slate-600">Renewal requires a billing review. <Link className="underline" to="/contact-us">Contact support</Link></p>}
      {status && status.managed!==false && (
        <>
          <p>
            {label(status.plan)} · {status.period === "year" ? "Yearly" : "Monthly"} · Paid through {date}
            {" "}
            · Auto-renewal {status.auto ? "on" : "off"}
          </p>
          {status.pending && !quote
            ? (
              <div role="status" className="space-y-2">
                <p>
                  {status.state === "scheduled"
                    ? label(status.target) +
                      " starts at the next successful renewal. Your current access continues until " + date +
                      "."
                    : "Waiting for payment provider confirmation. Avoid starting another payment."}
                </p>
                {status.state === "scheduled" && (
                  <button
                    type="button"
                    className={button}
                    disabled={busy}
                    onClick={() => run("preview", status.plan)}
                  >
                    Stop auto-renewal
                  </button>
                )}
                <button
                  type="button"
                  className={button}
                  disabled={busy}
                  onClick={() => run(status.provider === "cashfree" ? "sync" : "status", status.plan)}
                >
                  Refresh billing
                </button>
              </div>
            )
            : quote
            ? (
              <div className="space-y-3 rounded-xl bg-blue-50 p-4">
                <strong>
                  {({
                    stop: "Stop automatic renewal",
                    enable: "Enable automatic renewal",
                    upgrade: "Upgrade to " + label(quote.plan),
                    downgrade: "Downgrade to " + label(quote.plan),
                  })[quote.operation]}
                </strong>
                <p>
                  {quote.operation === "upgrade"
                    ? "Prorated amount due now up to " + amount(quote.due) +
                      ". Access changes after confirmation."
                    : "No plan charge today."}
                </p>
                {quote.operation === "enable" && (
                  <p>Approve the recurring mandate with Cashfree. A refundable ₹1 verification may appear.</p>
                )}
                {quote.operation === "stop" || (!quote.auto && quote.operation === "upgrade")
                  ? <p>Access ends on {date}. Your workspace returns to Free.</p>
                  : (
                    <p>
                      From {date}, {amount(quote.recurring)} per{" "}
                      {quote.period}, excluding applicable tax. Your provider will renew automatically until
                      cancelled.
                    </p>
                  )}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    className="min-h-11 rounded-xl bg-blue-700 px-4 font-semibold text-white"
                    onClick={() => run("confirm", quote.plan)}
                  >
                    {busy ? "Processing…" : "Confirm " +
                      ({
                        enable: "auto-renewal",
                        stop: "cancellation",
                        upgrade: "upgrade and pay",
                        downgrade: "downgrade",
                      })[quote.operation]}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    className={button}
                    onClick={() => setQuote(null)}
                  >
                    Back
                  </button>
                </div>
              </div>
            )
            : (
              <div className="flex flex-wrap gap-2">
                {tiers.slice(1, 4).map((t) => {
                  const next = price(country, t, status.period + "ly");
                  if (!next || next.id === status.plan) return null;
                  const up = tiers.indexOf(t) > tiers.indexOf(status.plan.split("_")[1]);
                  return (
                    <button
                      type="button"
                      key={t}
                      disabled={busy}
                      className={button}
                      onClick={() => run("preview", next.id)}
                    >
                      {up ? "Upgrade" : "Downgrade"} to {label(next.id)}
                    </button>
                  );
                })}
                {(status.auto || status.provider === "cashfree") && (
                  <button
                    type="button"
                    className={button}
                    disabled={busy}
                    onClick={() => run("preview", status.plan)}
                  >
                    {status.auto ? "Stop auto-renewal" : "Enable auto-renewal"}
                  </button>
                )}
              </div>
            )}
        </>
      )}
    </div>
  );
}
