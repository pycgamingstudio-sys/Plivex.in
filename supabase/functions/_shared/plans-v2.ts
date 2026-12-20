export const isV2Plan = (id: unknown): id is string =>
  typeof id === "string" && /^v2_(plus|pro|business)_(monthly|yearly)$/.test(id);

type Quote = { id: string; name: string; tier: "plus"|"pro"|"business"; currency: string;
  period: "month"|"year"; priceId: string | null; amountMinor: number };
type Client = {rpc: (name: string, args: Record<string,unknown>)=>PromiseLike<{data: unknown; error: unknown}>};
export async function checkoutQuote(client: Client, workspace: string, plan: string, country: string,
  provider: "cashfree"|"paddle", live: boolean): Promise<Quote | null> {
  if (!isV2Plan(plan)) return null;
  const { data, error } = await client.rpc("plivex_checkout_v2", {
    p_workspace:workspace, p_plan:plan, p_country:country, p_provider:provider, p_live:live,
  });
  const value=data as Quote;
  if (error || !value || value.id!==plan || !Number.isSafeInteger(value.amountMinor) || value.amountMinor<=0 ||
      plan!=="v2_"+value.tier+"_"+value.period+"ly" ||
      (provider==="paddle" ? !value.priceId : value.currency!=="INR")) return null;
  return value;
}

// Block old checkout requests before resolving any old price or contacting the provider.
export async function previousCheckoutEnabled(client: Client, plan: string): Promise<boolean> {
  if (isV2Plan(plan)) return true;
  const {data,error} = await client.rpc("plivex_plans_v2_enabled",{});
  return !error && data===false;
}
