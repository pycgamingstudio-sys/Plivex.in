import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/api/backendClient";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, CheckCircle2, Clock3, Home, RefreshCw, X, XCircle } from "lucide-react";

const safeNextPath = (value) => {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || /[\u0000-\u0020\u007f\\]/.test(value)) return "/dashboard";
  return value.split("?")[0].split("#")[0] || "/dashboard";
};

const money = (value, currency, locale) => {
  const minor = Number(value);
  if (!Number.isSafeInteger(minor) || minor <= 0 || !/^[A-Z]{3}$/.test(currency || "")) return null;
  try { return new Intl.NumberFormat(locale || undefined, { style: "currency", currency, maximumFractionDigits: 2 }).format(minor / 100); } catch { return null; }
};

export default function PaymentResult() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const status = params.get("payment") || "pending";
  const provider = params.get("provider") || "";
  const paddleTransactionId = params.get("_ptxn");
  const isPaddleCheckoutEntry = Boolean(paddleTransactionId);
  const isPaddleFlow = provider === "paddle" || Boolean(params.get("_ptxn"));
  const [paddleStatus, setPaddleStatus] = useState("pending");
  const [paddleError, setPaddleError] = useState("");
  const [paddleCheckMessage, setPaddleCheckMessage] = useState("");
  const paddleOpened = useRef(false);
  const [isChecking, setIsChecking] = useState(false);
  const checkingRef = useRef(false);
  const nextPath = useMemo(() => safeNextPath(params.get("next")), [params]);
  const [seconds, setSeconds] = useState(15);
  const currency = (params.get("currency") || "INR").toUpperCase();
  const locale = params.get("locale") || undefined;
  const amount = money(params.get("amount"), currency, locale);
  const txnid = params.get("txnid") || paddleTransactionId;
  const plan = params.get("plan");

  const refreshPaddleStatus = useCallback(async () => {
    if (!txnid || checkingRef.current) return;
    checkingRef.current = true;
    setIsChecking(true);
    setPaddleCheckMessage("Checking your Plivex payment record…");
    try {
      const { data, error } = await supabase
        .from("subscriptions")
        .select("status,payment_status,provider_payment_status,provider_order_status,plan_id,expires_at")
        .eq("txnid", txnid)
        .maybeSingle();
      if (error) throw error;
      if (data?.status === "active") {
        setPaddleStatus("success");
        setPaddleCheckMessage("Payment confirmed. Your Plivex subscription is active.");
      } else if (["failed", "cancelled", "expired"].includes(String(data?.status || "").toLowerCase())
        || ["failed", "canceled", "cancelled", "expired"].includes(String(data?.provider_order_status || "").toLowerCase())) {
        setPaddleStatus("failed");
        setPaddleCheckMessage("This payment was not completed. No paid access was activated.");
      } else {
        setPaddleStatus("pending");
        setPaddleCheckMessage("Payment confirmation is still pending. You do not need to pay again; Plivex will activate your plan after the signed Paddle confirmation arrives.");
      }
    } catch {
      setPaddleCheckMessage("We could not refresh the payment record just now. Please try again shortly.");
    } finally {
      checkingRef.current = false;
      setIsChecking(false);
    }
  }, [txnid]);

  const leavePaddleCheckout = useCallback(() => {
    try { window.sessionStorage.removeItem("plivex:pendingDownload"); } catch { /* storage may be unavailable */ }
    // The callback page mounts its own route tree, so load the workspace from the browser.
    window.location.replace(nextPath);
  }, [nextPath]);

  useEffect(() => {
    if (!paddleTransactionId || paddleOpened.current) return undefined;
    const runtime = window.__PLIVEX_PADDLE_CONFIG__ || {};
    const productionHost = ["plivex.in", "www.plivex.in"].includes(window.location.hostname.toLowerCase());
    const production = productionHost || (runtime.environment || import.meta.env.VITE_PADDLE_ENV) === "production";
    const tokenPattern = production ? /^live_[A-Za-z0-9_-]+$/ : /^test_[A-Za-z0-9_-]+$/;
    const token = [runtime.token, import.meta.env.VITE_PADDLE_CLIENT_TOKEN]
      .map((value) => typeof value === "string" ? value.trim() : "")
      .find((value) => tokenPattern.test(value));
    const unavailable = "Secure checkout is unavailable right now. Return to Plivex and try again.";
    if (!token) {
      console.error("Paddle checkout client configuration unavailable", { production });
      setPaddleError(unavailable);
      return undefined;
    }

    let active = true;
    let completed = false;
    const sdkUrl = "https://cdn.paddle.com/paddle/v2/paddle.js";
    let script = document.querySelector('script[src="' + sdkUrl + '"]');
    const initialize = () => {
      if (!active || paddleOpened.current) return;
      const paddle = window.Paddle;
      try {
        if (typeof paddle?.Initialize !== "function") throw new Error("Paddle.js unavailable");
        if (!production) paddle.Environment.set("sandbox");
        const successOrigin = window.location.hostname === "www.plivex.in" ? "https://plivex.in" : window.location.origin;
        const successUrl = new URL("/payment-result", successOrigin);
        successUrl.search = new URLSearchParams({ provider: "paddle", payment: "pending", txnid: paddleTransactionId, next: nextPath }).toString();
        // Paddle opens the transaction in _ptxn after Initialize. Its server-side
        // address is authoritative, including the saved country and postal code.
        paddleOpened.current = true;
        paddle.Initialize({
          token,
          checkout: { settings: { successUrl: successUrl.href, displayMode: "overlay", theme: "light", allowLogout: false } },
          eventCallback: (event) => {
            if (!active) return;
            if (event?.name === "checkout.completed") {
              completed = true;
              return;
            }
            if (event?.name === "checkout.closed" && !completed) {
              leavePaddleCheckout();
              return;
            }
            if (event?.name === "checkout.error") {
              console.error("Paddle checkout could not open", {
                code: event.code || event.error?.code,
                requestId: event.meta?.request_id || event.error?.meta?.request_id,
                transactionId: paddleTransactionId,
              });
              setPaddleError(unavailable);
            }
          },
        });
      } catch {
        paddleOpened.current = false;
        setPaddleError(unavailable);
      }
    };
    const onScriptError = () => { if (active) setPaddleError(unavailable); };
    if (window.Paddle) initialize();
    else {
      const append = !script;
      if (append) {
        script = document.createElement("script");
        script.src = sdkUrl;
        script.async = true;
      }
      script.addEventListener("load", initialize);
      script.addEventListener("error", onScriptError);
      if (append) document.head.appendChild(script);
    }
    return () => {
      active = false;
      script?.removeEventListener("load", initialize);
      script?.removeEventListener("error", onScriptError);
    };
  }, [paddleTransactionId, nextPath, leavePaddleCheckout]);

  useEffect(() => {
    if (!isPaddleFlow || !txnid || isPaddleCheckoutEntry) return undefined;
    let active = true;
    let attempts = 0;
    const check = async () => {
      if (!active || attempts >= 30) return;
      attempts += 1;
      await refreshPaddleStatus();
    };
    void check();
    const timer = window.setInterval(() => {
      if (attempts >= 30 || !active) {
        window.clearInterval(timer);
        return;
      }
      void check();
    }, 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [isPaddleFlow, isPaddleCheckoutEntry, txnid, refreshPaddleStatus]);

  useEffect(() => {
    if (isPaddleFlow || (status !== "success" && status !== "failed" && status !== "pending")) return;
    const startedAt = Date.now();
    const tick = () => {
      const remaining = Math.max(0, 15 - Math.floor((Date.now() - startedAt) / 1000));
      setSeconds(remaining);
      if (remaining === 0) navigate(nextPath, { replace: true });
    };
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [status, nextPath, navigate, isPaddleFlow]);

  const displayStatus = isPaddleFlow ? paddleStatus : status;
  const isSuccess = displayStatus === "success";
  const isFailed = displayStatus === "failed";
  const title = isPaddleCheckoutEntry
    ? (paddleError ? "Checkout unavailable" : "Opening secure checkout")
    : isSuccess ? "Payment successful!" : isFailed ? "Payment not completed" : "Payment is being verified";
  const description = isPaddleCheckoutEntry
    ? (paddleError ? paddleError : "Connecting you to Paddle's secure payment page. No payment has been made yet.")
    : isPaddleFlow && !isSuccess && !isFailed
      ? "Your checkout has returned to Plivex. We are securely matching the payment with Paddle's signed confirmation before activating your subscription."
      : isSuccess
      ? "Thank you! Your Plivex plan has been activated. You’re all set."
      : isFailed
        ? "We couldn’t confirm this payment. No paid plan has been activated from this attempt."
        : "Your payment status is not final yet. Please check your Plivex account before trying again.";

  const goNow = () => {
    if (isPaddleCheckoutEntry) return leavePaddleCheckout();
    if (isPaddleFlow) return window.location.replace(nextPath);
    navigate(isFailed ? "/pricing" : nextPath, { replace: true });
  };

  return (
    <main className="min-h-[100dvh] bg-[#F8F7FC] px-4 py-8 text-[#171717] sm:grid sm:place-items-center">
      <section className="relative mx-auto flex min-h-[min(680px,calc(100dvh-4rem))] w-full max-w-md flex-col items-center justify-center rounded-[28px] border border-[#E8E7EF] bg-white px-6 py-10 text-center shadow-[0_20px_70px_rgba(23,73,216,0.10)] sm:min-h-[620px] sm:px-9">
        <button type="button" onClick={goNow} aria-label="Close payment result and return to Plivex" className="absolute right-4 top-4 grid h-11 w-11 place-items-center rounded-full border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 hover:text-slate-900">
          <X className="h-5 w-5" />
        </button>

        <div className="mb-7 flex items-center gap-2 rounded-full border border-[#DBEAFE] bg-[#EFF6FF] px-4 py-2">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-[#1749D8] text-sm font-black text-white">P</span>
          <span className="text-sm font-extrabold tracking-tight text-[#172554]">PLIVEX</span>
          <span className="h-4 w-px bg-[#BFDBFE]" />
          <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#1749D8]">Secure payments</span>
        </div>

        <div className={`mb-6 grid h-24 w-24 place-items-center rounded-full ${isSuccess ? "bg-emerald-50 text-emerald-600" : isFailed ? "bg-rose-50 text-rose-600" : "bg-[#EFF6FF] text-[#1749D8]"}`}>
          {isSuccess ? <CheckCircle2 className="h-14 w-14" strokeWidth={1.8} /> : isFailed ? <XCircle className="h-14 w-14" strokeWidth={1.8} /> : <Clock3 className="h-14 w-14" strokeWidth={1.8} />}
        </div>

        <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-[#1749D8]">PLIVEX PAYMENTS</p>
        <h1 className="text-3xl font-extrabold tracking-tight text-[#172554] sm:text-[34px]">{title}</h1>
        <p className="mt-3 max-w-sm text-sm leading-6 text-slate-500">{description}</p>

        {!isPaddleCheckoutEntry && (amount || plan || txnid) && (
          <div className="mt-8 w-full rounded-2xl border border-[#E8E7EF] bg-[#F8FAFC] p-4 text-left">
            {amount && <div className="mb-3 flex items-center justify-between gap-3"><span className="text-sm text-slate-500">Amount</span><strong className="text-lg font-extrabold text-[#211735]">{amount}</strong></div>}
            {plan && <div className="mb-3 flex items-center justify-between gap-3"><span className="text-sm text-slate-500">Plan</span><strong className="text-sm text-[#211735]">{plan}</strong></div>}
            {txnid && <div className="border-t border-[#E8E7EF] pt-3"><p className="text-xs text-slate-500">Transaction ID</p><p className="mt-1 break-all font-mono text-xs font-semibold text-slate-700">{txnid}</p></div>}
          </div>
        )}

        {isSuccess && <p className="mt-5 text-xs font-medium text-emerald-700">Your subscription has been verified by Plivex.</p>}
        {isPaddleFlow && !isPaddleCheckoutEntry && paddleCheckMessage && <p role="status" aria-live="polite" className="mt-5 text-xs leading-5 text-slate-600">{paddleCheckMessage}</p>}
        {isPaddleFlow && !isPaddleCheckoutEntry && !isSuccess && !isFailed && <button type="button" disabled={isChecking} onClick={() => void refreshPaddleStatus()} className="mt-4 inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-[#BFDBFE] bg-white px-4 py-2 text-sm font-semibold text-[#1749D8] transition hover:bg-[#EFF6FF] disabled:cursor-wait disabled:opacity-60"><RefreshCw className={`h-4 w-4 ${isChecking ? "animate-spin" : ""}`} />Check payment status</button>}
        {isFailed && <Link to="/pricing" className="mt-5 text-sm font-semibold text-[#1749D8] underline underline-offset-4">View plans and try again</Link>}
        {isPaddleFlow && !isPaddleCheckoutEntry && displayStatus === "pending" && <p className="mt-5 text-xs text-amber-700">Please don’t make another payment until the status is clear.</p>}

        <div className="mt-9 w-full">
          <button type="button" onClick={goNow} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#1749D8] px-5 py-3 text-sm font-bold text-white shadow-lg shadow-blue-200 transition hover:bg-[#123BB0] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1749D8]">
            {isFailed || isPaddleCheckoutEntry ? "Return to Plivex" : "Continue to Plivex"} <ArrowRight className="h-4 w-4" />
          </button>
          {!isPaddleFlow && <>
            <div className="mt-4 flex items-center justify-center gap-2 text-xs text-slate-400"><Home className="h-3.5 w-3.5" /> Returning automatically in {seconds}s</div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#DBEAFE]"><div className="h-full rounded-full bg-[#1749D8] transition-[width] duration-300" style={{ width: `${((15 - seconds) / 15) * 100}%` }} /></div>
          </>}
        </div>
        <p className="mt-8 text-[11px] text-slate-400">Secure payment experience by Plivex</p>
      </section>
    </main>
  );
}
