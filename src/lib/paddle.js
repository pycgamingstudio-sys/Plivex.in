import { supabase } from "@/api/backendClient";

export async function startPaddleCheckout({ planId }) {
  const { data, error } = await supabase.functions.invoke("create-paddle-transaction", {
    body: { planId },
  });
  if (error) {
    let message = "Could not start Paddle checkout. Please try again.";
    try {
      const response = error.context;
      const body = await (response?.clone ? response.clone() : response)?.json?.();
      if (typeof body?.error === "string") message = body.error;
    } catch {}
    throw new Error(message);
  }
  if (!data?.ok || typeof data.checkoutUrl !== "string" || !data.checkoutUrl.startsWith("https://")) {
    throw new Error(data?.error || "Paddle did not return a valid checkout link.");
  }
  const checkoutUrl = new URL(data.checkoutUrl);
  // Keep the customer in the workspace that launched checkout when they close it.
  checkoutUrl.searchParams.set("next", window.location.pathname);
  window.location.assign(checkoutUrl.href);
}
