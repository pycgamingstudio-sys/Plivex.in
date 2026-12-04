const PADDLE_CHECKOUT_HOSTS = new Set([
  "pay.paddle.io",
  "checkout.paddle.com",
  "sandbox-checkout.paddle.com",
]);

/**
 * Paddle transaction checkout URLs are hosted checkouts, not Paddle.js overlays.
 * Hosted checkouts accept customer prefill through URL query parameters.
 */
export function addPaddleHostedCheckoutPrefill(checkoutUrl, { email, countryCode } = {}) {
  const url = new URL(checkoutUrl);
  if (url.protocol !== "https:" || !PADDLE_CHECKOUT_HOSTS.has(url.hostname)) {
    throw new Error("Paddle returned an unrecognized hosted checkout URL.");
  }

  const normalizedCountry = typeof countryCode === "string" ? countryCode.trim().toUpperCase() : "";
  if (/^[A-Z]{2}$/.test(normalizedCountry)) {
    url.searchParams.set("country_code", normalizedCountry);
  }

  const normalizedEmail = typeof email === "string" ? email.trim() : "";
  if (normalizedEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    url.searchParams.set("user_email", normalizedEmail);
  }

  return url.toString();
}
