import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/api/backendClient";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, CheckCircle2, Clock3, Home, RefreshCw, X, XCircle } from "lucide-react";

const safeNextPath = (value) => {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.includes(String.fromCharCode(92))) return "/dashboard";
  return value.split("?")[0].split("#")[0] || "/dashboard";
};

const money = (value, currency, locale) => {
  const minor = Number(value);
  if (!Number.isSafeInteger(minor) || minor <= 0 || !/^[A-Z]{3}$/.test(currency || "")) return null;
  try { return new Intl.NumberFormat(locale || undefined, { style: "currency", currency, maximumFractionDigits: 2 }).format(minor / 100); } catch { return null; }
};

const explainPaddleError = (code, type, message) => {
  const normalizedCode = String(code || "").toLowerCase();
  const normalizedType = String(type || "").toLowerCase();
  const haystack = `${normalizedCode} ${normalizedType} ${message || ""}`.toLowerCase();
  if (["checkout_url_domain_not_approved", "checkout_domain_domain_not_approved"].includes(normalizedCode)) {
    return { heading: "Paddle checkout domain approval missing", cause: "Paddle ke exact error code ke mutabik checkout URL ka domain approved/recognized nahi hai.", action: "Paddle account ke approved checkout domain ko browser ke current host aur transaction checkout URL se match karein. www aur apex host ko alag-alag verify karein." };
  }
  if (["invalid_client_token", "invalid_access_token", "authentication_missing", "authentication_malformed"].includes(normalizedCode) || /authentication/.test(normalizedType)) {
    return { heading: "Paddle authentication / client token rejected", cause: "Paddle ne frontend checkout token ya authentication ko reject kiya.", action: "Production/sandbox environment aur usi environment ka active client-side token match karein. Client token hi frontend mein rahe; API secret kabhi browser mein na bhejein." };
  }
  if (["forbidden"].includes(normalizedCode) || normalizedType === "permission_error") {
    return { heading: "Paddle permission denied (exact cause not yet identified)", cause: "Paddle ne request ko permission nahi di. Is code se akela domain approval prove nahi hota.", action: "Paddle documentation link aur request ID dekhein; checkout domain approval, token permissions/environment aur account checkout settings ko alag-alag verify karein." };
  }
  if (["invalid_field", "checkout_creation_invalid_field", "invalid_json", "bad_request"].includes(normalizedCode)) {
    return { heading: "Paddle checkout input validation failed", cause: "Paddle ne bheje gaye checkout data mein invalid ya missing field identify ki hai.", action: "Paddle ke field-wise errors mein diye gaye exact field path aur message ko follow karein. Sirf confirmed field mapping ko fix karein; price/currency configuration ko andaze se na badlein." };
  }
  if (["not_found", "transaction_not_found"].includes(normalizedCode) || /not found/.test(haystack)) {
    return { heading: "Paddle transaction reference not found", cause: "Checkout ke liye bheja gaya transaction reference Paddle par nahi mila.", action: "Backend create-transaction response ki txn_ ID aur Checkout.open({ transactionId }) wali ID ka exact match verify karein; transaction status bhi inspect karein." };
  }
  if (normalizedCode === "no_payment_methods_available") {
    return { heading: "Customer ke liye koi payment method available nahi", cause: "Paddle.js ne report kiya ki is customer/browser/country ke liye checkout par koi usable payment method nahi hai.", action: "Paddle account mein enabled methods, customer country aur browser/device compatibility verify karein. Customer ko available alternate payment method dikhayein." };
  }
  if (normalizedType === "front-end_error" || /network|fetch|load|script|connection|timeout/.test(haystack)) {
    return { heading: "Paddle.js / browser integration failure", cause: "Error Paddle frontend integration, script load, browser request ya checkout initialization side par report hua.", action: "Paddle.js load, Initialize/Checkout.open inputs, browser console aur Network tab mein failed Paddle request inspect karein." };
  }
  if (normalizedType === "api_error") {
    return { heading: "Paddle API rejected checkout request", cause: "Paddle API ne checkout request reject ki. Exact reason neeche diye gaye provider code/detail se decide hoga.", action: "Paddle code, detail, field errors, documentation link aur request ID ko use karke usi API validation/permission rule ko fix karein." };
  }
  return { heading: "Paddle checkout failure — exact category unconfirmed", cause: "Paddle event mila, lekin returned code/type se exact root cause safely classify nahi ho raha.", action: "Paddle ka raw top-level code/type/detail, documentation URL aur request ID dekhein. HTTP status event mein supplied nahi hota; usse guess nahi kiya jayega." };
};

const readPaddleErrorEvent = (event) => {
  const source = event && typeof event === "object" ? event : {};
  const nested = source.error && typeof source.error === "object" ? source.error : {};
  const data = source.data && typeof source.data === "object" ? source.data : {};
  const payload = Object.keys(nested).length ? nested : data;
  const code = String(source.code || payload.code || "unknown").slice(0, 100);
  const type = String(source.type || payload.type || "unknown").slice(0, 100);
  const detail = String(source.detail || source.message || payload.detail || payload.message || "Paddle did not provide a readable detail.").replace(/[\r\n\t]+/g, " ").slice(0, 500);
  const errors = Array.isArray(source.errors) ? source.errors : Array.isArray(payload.errors) ? payload.errors : [];
  const fieldErrors = errors.slice(0, 8).map((item) => {
    const field = String(item?.field || item?.path || "Field").slice(0, 120);
    const reason = String(item?.message || "Invalid value").replace(/[\r\n\t]+/g, " ").slice(0, 240);
    return `${field}: ${reason}`;
  });
  const documentationUrl = String(source.documentation_url || payload.documentation_url || "").slice(0, 500);
  const requestId = String(source.meta?.request_id || payload.meta?.request_id || source.request_id || "").slice(0, 120);
  return { eventName: String(source.name || "unknown").slice(0, 80), code, type, detail, fieldErrors, documentationUrl, requestId };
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
  const [paddleDiagnostic, setPaddleDiagnostic] = useState(null);
  const [paddleNotice, setPaddleNotice] = useState(null);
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

  useEffect(() => {
    // Paddle payment links append _ptxn. Initialize Paddle.js only on that
    // checkout-entry URL; the success URL carries txnid instead so it never
    // reopens a completed checkout.
    if (!paddleTransactionId || paddleOpened.current) return undefined;
    const runtimePaddleConfig = window.__PLIVEX_PADDLE_CONFIG__ || {};
    // The HTML runtime config is served with index.html (no-cache) and is the
    // canonical config for this exact deployed Worker version. Prefer it over
    // potentially stale JS chunk constants after a rolling deployment.
    const normalizeToken = (value) => typeof value === "string" ? value.trim() : "";
    const runtimeToken = normalizeToken(runtimePaddleConfig.token);
    const bundledToken = normalizeToken(import.meta.env.VITE_PADDLE_CLIENT_TOKEN);
    const tokenKindOf = (value) => {
      if (!value || value.startsWith("%VITE_")) return "missing";
      if (/^live_[A-Za-z0-9_-]+$/.test(value)) return "live";
      if (/^test_[A-Za-z0-9_-]+$/.test(value)) return "test";
      return "invalid";
    };
    const runtimeTokenKind = tokenKindOf(runtimeToken);
    const bundledTokenKind = tokenKindOf(bundledToken);
    const isProductionHost = ["plivex.in", "www.plivex.in"].includes(window.location.hostname.toLowerCase());
    const configuredEnvironment = runtimePaddleConfig.environment || import.meta.env.VITE_PADDLE_ENV || "sandbox";
    // Select a valid token from either source. An invalid runtime value must not
    // mask a valid build-time token; production hosts accept live_ tokens only.
    const validTokens = [runtimeToken, bundledToken].filter((value) => ["live", "test"].includes(tokenKindOf(value)));
    const token = isProductionHost
      ? validTokens.find((value) => value.startsWith("live_")) || ""
      : validTokens.find((value) => value.startsWith(configuredEnvironment === "production" ? "live_" : "test_")) || validTokens[0] || "";
    // Public production domains must never silently initialize Paddle sandbox.
    const paddleEnvironment = isProductionHost ? "production" : configuredEnvironment;
    if (!token) {
      const explanation = explainPaddleError("missing_client_token", "front-end_error", "No Paddle client-side token was available in the production runtime configuration.");
      setPaddleDiagnostic({
        eventName: "configuration.preflight", code: "missing_client_token", type: "front-end_error",
        detail: "Paddle client-side token missing from build and runtime configuration.",
        fieldErrors: [], requestId: "", ...explanation,
        context: { pageHost: window.location.hostname, paddleEnvironment, tokenPresent: false, tokenKind: "missing", runtimeTokenKind, bundledTokenKind, transactionId: paddleTransactionId },
      });
      setPaddleError(explanation.heading);
      return undefined;
    }
    let active = true;
    let script = document.querySelector('script[src="https://cdn.paddle.com/paddle/v2/paddle.js"]');
    const openCheckout = async () => {
      if (!active || paddleOpened.current || !window.Paddle) return;
      try {
        const isProduction = paddleEnvironment === "production";
        if (isProduction && !token.startsWith("live_")) {
          throw new Error("The production Paddle client token is missing or invalid. Please contact Plivex support.");
        }
        if (!isProduction) window.Paddle.Environment.set("sandbox");
        // Paddle's approved checkout domain and default payment link use the apex host.
        // Keep the success URL on that same canonical origin even when the customer
        // entered Plivex through www; this avoids mixing two checkout return hosts.
        const successOrigin = window.location.hostname === "www.plivex.in"
          ? "https://plivex.in"
          : window.location.origin;
        const successUrl = successOrigin + "/payment-result?provider=paddle&payment=pending&txnid=" + encodeURIComponent(paddleTransactionId);
        let checkoutCustomer = null;
        window.Paddle.Initialize({
          token,
          checkout: { settings: { successUrl, displayMode: "overlay", theme: "light" } },
          eventCallback: (event) => {
            if (event?.name === "checkout.completed") {
              setPaddleCheckMessage("Payment submitted. Waiting for Plivex to verify the signed Paddle confirmation…");
              return;
            }
            if (event?.name === "checkout.loaded") {
              // Reapply the verified Workspace customer details after Paddle has
              // mounted the overlay. This prevents a browser/IP country suggestion
              // from replacing the Workspace country prefill on the first screen.
              if (checkoutCustomer && typeof window.Paddle.Checkout?.updateCheckout === "function") {
                try {
                  window.Paddle.Checkout.updateCheckout({ customer: checkoutCustomer });
                } catch (prefillError) {
                  console.warn("Paddle workspace country prefill retry failed", {
                    transactionId: paddleTransactionId,
                    countryCode: checkoutCustomer.address?.countryCode || "",
                  });
                }
              }
              setPaddleCheckMessage("Paddle checkout loaded. Payment is not complete until Paddle confirms it.");
              return;
            }
            if (event?.name === "checkout.warning" || event?.name === "checkout.error" || event?.name === "checkout.payment.error") {
              // Paddle documents these error fields at the event top level. Keep nested
              // fallbacks only for forward compatibility; never infer HTTP status.
              const diagnostic = readPaddleErrorEvent(event);
              const explanation = explainPaddleError(diagnostic.code, diagnostic.type, diagnostic.detail);
              const enriched = { ...diagnostic, ...explanation, severity: event.name === "checkout.warning" ? "warning" : "error" };
              console.error("Paddle checkout diagnostic", {
                ...diagnostic,
                transactionId: paddleTransactionId,
                currentHost: window.location.hostname,
                paddleEnvironment,
                tokenPresent: Boolean(token),
                tokenKind: token.startsWith("live_") ? "live" : token.startsWith("test_") ? "test" : "unknown",
                httpStatus: "not supplied by Paddle.js event",
              });
              setPaddleDiagnostic({
                ...enriched,
                context: {
                  pageHost: window.location.hostname,
                  paddleEnvironment,
                  tokenPresent: Boolean(token),
                  tokenKind: token.startsWith("live_") ? "live" : token.startsWith("test_") ? "test" : "unknown",
                  successUrlHost: new URL(successUrl).hostname,
                  transactionId: paddleTransactionId,
                },
              });
              if (event.name === "checkout.warning") {
                setPaddleNotice(enriched);
              } else {
                setPaddleError(enriched.heading);
              }
            }
          }
        });
        if (typeof window.Paddle.Checkout?.open !== "function") {
          throw new Error("Paddle Checkout did not initialize correctly. Please reload and retry.");
        }
        // Read the persisted order context from Supabase first. Unlike sessionStorage,
        // this survives Paddle's apex/www return-host normalization.
        let customer;
        let paddleCustomerId = "";
        let paddleAddressId = "";
        try {
          const { data: authData } = await supabase.auth.getUser();
          const currentUserId = authData?.user?.id;
          if (currentUserId) {
            const { data: orderContext } = await supabase
              .from("subscriptions")
              .select("user_email,country_code")
              .eq("txnid", paddleTransactionId)
              .eq("user_id", currentUserId)
              .maybeSingle();
            const email = typeof orderContext?.user_email === "string" ? orderContext.user_email.trim() : "";
            const countryCode = typeof orderContext?.country_code === "string" ? orderContext.country_code.trim().toUpperCase() : "";
            if (email && /^[A-Z]{2}$/.test(countryCode)) customer = { email, address: { countryCode } };
          }
        } catch {
          // Fall back to the same-origin hint if the order lookup is temporarily unavailable.
        }
        try {
          const raw = window.sessionStorage.getItem(`plivex:paddle-checkout:${paddleTransactionId}`);
          const saved = raw ? JSON.parse(raw) : null;
          const email = typeof saved?.email === "string" ? saved.email.trim() : "";
          const countryCode = typeof saved?.countryCode === "string" ? saved.countryCode.trim().toUpperCase() : "";
          paddleCustomerId = typeof saved?.customerId === "string" ? saved.customerId : "";
          paddleAddressId = typeof saved?.addressId === "string" ? saved.addressId : "";
          if (!customer && email && /^[A-Z]{2}$/.test(countryCode)) customer = { email, address: { countryCode } };
        } catch { /* Optional prefill must never prevent checkout. */ }
        if (!active) return;
        checkoutCustomer = customer || null;
        if (paddleCustomerId && /^ctm_[a-z0-9]{26}$/i.test(paddleCustomerId) && checkoutCustomer) {
          checkoutCustomer = { id: paddleCustomerId, address: paddleAddressId && /^add_[a-z0-9]{26}$/i.test(paddleAddressId) ? { id: paddleAddressId } : checkoutCustomer.address };
        }
        paddleOpened.current = true;
        window.Paddle.Checkout.open({ transactionId: paddleTransactionId, discountCode: null, ...(checkoutCustomer ? { customer: checkoutCustomer } : {}) });
        try { window.sessionStorage.removeItem(`plivex:paddle-checkout:${paddleTransactionId}`); } catch {}
      } catch (error) {
        paddleOpened.current = false;
        const message = String(error?.message || "Paddle Checkout could not be opened.").slice(0, 360);
        const code = String(error?.code || error?.name || "checkout_initialization_error").slice(0, 80);
        const explanation = explainPaddleError(code, "front-end_error", message);
        setPaddleDiagnostic({
          eventName: "checkout.initialize", code, type: "front-end_error", detail: message,
          fieldErrors: [], requestId: "", ...explanation,
          context: {
            pageHost: window.location.hostname,
            paddleEnvironment,
            tokenPresent: Boolean(token),
            tokenKind: token.startsWith("live_") ? "live" : token.startsWith("test_") ? "test" : "unknown",
            transactionId: paddleTransactionId,
          },
        });
        setPaddleError(explanation.heading);
      }
    };
    if (window.Paddle) openCheckout();
    else if (script) script.addEventListener("load", openCheckout, { once: true });
    else {
      script = document.createElement("script");
      script.src = "https://cdn.paddle.com/paddle/v2/paddle.js";
      script.async = true;
      script.addEventListener("load", openCheckout, { once: true });
      script.addEventListener("error", () => {
        const explanation = explainPaddleError("paddle_js_load_failed", "front-end_error", "The Paddle.js CDN script failed to load in this browser.");
        setPaddleDiagnostic({
          eventName: "script.load", code: "paddle_js_load_failed", type: "front-end_error",
          detail: "Paddle.js CDN script failed to load.", fieldErrors: [], requestId: "", ...explanation,
          context: { pageHost: window.location.hostname, paddleEnvironment, tokenPresent: Boolean(token), tokenKind: token.startsWith("live_") ? "live" : token.startsWith("test_") ? "test" : "unknown", transactionId: paddleTransactionId },
        });
        setPaddleError(explanation.heading);
      }, { once: true });
      document.head.appendChild(script);
    }
    return () => { active = false; };
  }, [paddleTransactionId]);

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
    ? (paddleError ? "Checkout could not be opened" : "Opening secure checkout")
    : isSuccess ? "Payment successful!" : isFailed ? "Payment not completed" : "Payment is being verified";
  const description = isPaddleCheckoutEntry
    ? (paddleError ? "Plivex could not open Paddle checkout. Review the checkout details below and retry when ready." : "Connecting you to Paddle's secure payment page. No payment has been made yet.")
    : isPaddleFlow && !isSuccess && !isFailed
      ? "Your checkout has returned to Plivex. We are securely matching the payment with Paddle's signed confirmation before activating your subscription."
      : isSuccess
      ? "Thank you! Your Plivex plan has been activated. You’re all set."
      : isFailed
        ? "We couldn’t confirm this payment. No paid plan has been activated from this attempt."
        : "Your payment status is not final yet. Please check your Plivex account before trying again.";

  const goNow = () => navigate(isFailed ? "/pricing" : nextPath, { replace: true });

  return (
    <main className="min-h-[100dvh] bg-[#F8F7FC] px-4 py-8 text-[#171717] sm:grid sm:place-items-center">
      <section className="relative mx-auto flex min-h-[min(680px,calc(100dvh-4rem))] w-full max-w-md flex-col items-center justify-center rounded-[28px] border border-[#E8E7EF] bg-white px-6 py-10 text-center shadow-[0_20px_70px_rgba(91,33,182,0.10)] sm:min-h-[620px] sm:px-9">
        <button type="button" onClick={goNow} aria-label="Close payment result and return to Plivex" className="absolute right-4 top-4 grid h-11 w-11 place-items-center rounded-full border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 hover:text-slate-900">
          <X className="h-5 w-5" />
        </button>

        <div className="mb-7 flex items-center gap-2 rounded-full border border-[#E8E0FA] bg-[#F7F3FF] px-4 py-2">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-[#6D28D9] text-sm font-black text-white">P</span>
          <span className="text-sm font-extrabold tracking-tight text-[#30204F]">PLIVEX</span>
          <span className="h-4 w-px bg-[#D8CCF5]" />
          <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#6D28D9]">Secure payments</span>
        </div>

        <div className={`mb-6 grid h-24 w-24 place-items-center rounded-full ${isSuccess ? "bg-emerald-50 text-emerald-600" : isFailed ? "bg-rose-50 text-rose-600" : "bg-[#F7F3FF] text-[#6D28D9]"}`}>
          {isSuccess ? <CheckCircle2 className="h-14 w-14" strokeWidth={1.8} /> : isFailed ? <XCircle className="h-14 w-14" strokeWidth={1.8} /> : <Clock3 className="h-14 w-14" strokeWidth={1.8} />}
        </div>

        <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-[#6D28D9]">PLIVEX PAYMENTS</p>
        <h1 className="text-3xl font-extrabold tracking-tight text-[#211735] sm:text-[34px]">{title}</h1>
        <p className="mt-3 max-w-sm text-sm leading-6 text-slate-500">{description}</p>

        {(amount || plan || txnid) && (
          <div className="mt-8 w-full rounded-2xl border border-[#E8E7EF] bg-[#FAF9FC] p-4 text-left">
            {amount && <div className="mb-3 flex items-center justify-between gap-3"><span className="text-sm text-slate-500">Amount</span><strong className="text-lg font-extrabold text-[#211735]">{amount}</strong></div>}
            {plan && <div className="mb-3 flex items-center justify-between gap-3"><span className="text-sm text-slate-500">Plan</span><strong className="text-sm text-[#211735]">{plan}</strong></div>}
            {txnid && <div className="border-t border-[#E8E7EF] pt-3"><p className="text-xs text-slate-500">Transaction ID</p><p className="mt-1 break-all font-mono text-xs font-semibold text-slate-700">{txnid}</p></div>}
          </div>
        )}

        {isSuccess && <p className="mt-5 text-xs font-medium text-emerald-700">Your subscription has been verified by Plivex.</p>}
        {isPaddleFlow && paddleNotice && <section role="status" className="mt-5 w-full rounded-xl border border-amber-200 bg-amber-50 p-3 text-left"><p className="text-sm font-bold text-amber-900">Paddle warning: {paddleNotice.heading}</p><p className="mt-1 text-xs text-amber-800">{paddleNotice.detail}</p><p className="mt-1 text-xs text-amber-800">Code: {paddleNotice.code} · Type: {paddleNotice.type}</p>{paddleNotice.fieldErrors?.map((item, index) => <p key={index} className="mt-1 text-xs text-amber-800">{item}</p>)}</section>}
        {isPaddleFlow && paddleError && (
          <section role="alert" aria-live="assertive" className="mt-5 w-full rounded-2xl border border-rose-200 bg-rose-50 p-4 text-left">
            <p className="text-sm font-extrabold text-rose-900">Checkout mein dikkat kahan hai?</p>
            <p className="mt-2 text-sm font-bold text-rose-800">{paddleDiagnostic?.heading || "Paddle checkout error"}</p>
            <p className="mt-1 text-xs leading-5 text-rose-800">{paddleDiagnostic?.cause || paddleError}</p>
            <div className="mt-3 rounded-xl bg-white/80 p-3">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Kya check / fix karna hai</p>
              <p className="mt-1 text-xs leading-5 text-slate-700">{paddleDiagnostic?.action || "Paddle configuration aur checkout request details verify karein."}</p>
            </div>
            <div className="mt-3 space-y-1 border-t border-rose-200 pt-3 text-xs text-slate-700">
              <p><strong>Error code:</strong> <span className="font-mono break-all">{paddleDiagnostic?.code || "unknown"}</span></p>
              {paddleDiagnostic?.type && <p><strong>Paddle error type:</strong> <span className="font-mono">{paddleDiagnostic.type}</span></p>}
              <p><strong>HTTP status:</strong> Paddle.js event mein provide nahi hua</p>
              {paddleDiagnostic?.requestId && <p><strong>Paddle request ID:</strong> <span className="break-all font-mono">{paddleDiagnostic.requestId}</span></p>}
              {paddleDiagnostic?.eventName && <p><strong>Event:</strong> <span className="font-mono">{paddleDiagnostic.eventName}</span></p>}
              {paddleDiagnostic?.detail && <p><strong>Paddle detail:</strong> {paddleDiagnostic.detail}</p>}
              {paddleDiagnostic?.context && <div className="mt-2 rounded-lg bg-slate-50 p-2"><p><strong>Browser host:</strong> {paddleDiagnostic.context.pageHost}</p><p><strong>Checkout domain:</strong> {paddleDiagnostic.context.successUrlHost || "not created (initialization failed)"}</p><p><strong>Paddle environment:</strong> {paddleDiagnostic.context.paddleEnvironment}</p><p><strong>Client token:</strong> {paddleDiagnostic.context.tokenPresent ? `${paddleDiagnostic.context.tokenKind} token detected (value hidden)` : "missing"}</p></div>}
              {paddleDiagnostic?.fieldErrors?.length > 0 && <div><strong>Invalid fields:</strong><ul className="mt-1 list-disc pl-5">{paddleDiagnostic.fieldErrors.map((item, index) => <li key={index}>{item}</li>)}</ul></div>}
              {txnid && <p><strong>Transaction:</strong> <span className="break-all font-mono">{txnid}</span></p>}
              {paddleDiagnostic?.documentationUrl && <a className="mt-2 inline-block font-semibold text-rose-800 underline" href={paddleDiagnostic.documentationUrl} target="_blank" rel="noreferrer">Paddle error documentation</a>}
            </div>
            <p className="mt-3 text-[11px] leading-4 text-rose-800">Yeh diagnostic guidance returned error data par based hai. Agar Paddle ne status ya detail nahi bheji, to exact root cause confirm karne ke liye browser network response / Paddle event payload inspect karna hoga. Payment isse activate nahi hota.</p>
          </section>
        )}
        {isPaddleFlow && !isPaddleCheckoutEntry && paddleCheckMessage && <p role="status" aria-live="polite" className="mt-5 text-xs leading-5 text-slate-600">{paddleCheckMessage}</p>}
        {isPaddleFlow && !isPaddleCheckoutEntry && !isSuccess && !isFailed && <button type="button" disabled={isChecking} onClick={() => void refreshPaddleStatus()} className="mt-4 inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-[#D8CCF5] bg-white px-4 py-2 text-sm font-semibold text-[#6D28D9] transition hover:bg-[#F8F5FF] disabled:cursor-wait disabled:opacity-60"><RefreshCw className={`h-4 w-4 ${isChecking ? "animate-spin" : ""}`} />Check payment status</button>}
        {isFailed && <Link to="/pricing" className="mt-5 text-sm font-semibold text-[#6D28D9] underline underline-offset-4">View plans and try again</Link>}
        {isPaddleFlow && !isPaddleCheckoutEntry && displayStatus === "pending" && <p className="mt-5 text-xs text-amber-700">Please don’t make another payment until the status is clear.</p>}

        <div className="mt-9 w-full">
          <button type="button" onClick={goNow} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#6D28D9] px-5 py-3 text-sm font-bold text-white shadow-lg shadow-violet-200 transition hover:bg-[#5B21B6] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6D28D9]">
            {isFailed ? "Return to Plivex" : "Continue to Plivex"} <ArrowRight className="h-4 w-4" />
          </button>
          {!isPaddleFlow && <>
            <div className="mt-4 flex items-center justify-center gap-2 text-xs text-slate-400"><Home className="h-3.5 w-3.5" /> Returning automatically in {seconds}s</div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#EEE7FA]"><div className="h-full rounded-full bg-[#6D28D9] transition-[width] duration-300" style={{ width: `${((15 - seconds) / 15) * 100}%` }} /></div>
          </>}
        </div>
        <p className="mt-8 text-[11px] text-slate-400">Secure payment experience by Plivex</p>
      </section>
    </main>
  );
}
