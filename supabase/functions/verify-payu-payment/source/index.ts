// Retired legacy PayU callback. India subscriptions are now handled by Cashfree.
// Keep this explicit 410 response so a future deploy cannot reactivate PayU
// hash verification or subscription activation by accident.
Deno.serve((req: Request) => new Response(JSON.stringify({
  error: "PayU payment verification has been retired. India subscriptions use Cashfree; international subscriptions use Paddle.",
  code: "PAYU_RETIRED",
}), {
  status: 410,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
}));
