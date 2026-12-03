import { supabase } from "@/api/backendClient";

export async function startPaddleCheckout({ planId }) {
  const { data, error } = await supabase.functions.invoke("create-paddle-transaction", {
    body: { planId },
  });
  if (error) {
    let message = error.message || "Could not start Paddle checkout.";
    try {
      const body = await error.context?.clone?.json();
      if (typeof body?.error === "string") message = body.error;
    } catch {}
    throw new Error(message);
  }
  if (!data?.ok || typeof data.checkoutUrl !== "string" || !data.checkoutUrl.startsWith("https://")) {
    throw new Error(data?.error || "Paddle did not return a valid checkout link.");
  }
  // Keep only non-secret prefill data for the same-tab return to Plivex.
  // Paddle transaction IDs are unique; the return page consumes and clears this entry.
  try {
    if (data.transactionId && data.email && data.countryCode) {
      window.sessionStorage.setItem(`plivex:paddle-checkout:${data.transactionId}`, JSON.stringify({
        email: data.email,
        countryCode: data.countryCode,
      }));
    }
  } catch {
    // Checkout remains usable if browser storage is unavailable; Paddle will ask for details.
  }
  window.location.assign(data.checkoutUrl);
}
