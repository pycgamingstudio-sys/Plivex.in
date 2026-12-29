// IDs come from the caller's authenticated profile and regional membership.
// The request is only a consistency check. A distinct ID needs an exact RLS-visible bridge.
export async function novaMainScope(client, profileId, regionalId) {
  if (!profileId || !regionalId || regionalId === profileId) return profileId || regionalId || null;
  const {data,error} = await client.from("workspace_settings")
    .select("workspace_id,legacy_global_workspace_id")
    .eq("workspace_id",profileId).maybeSingle();
  return !error && data?.workspace_id === profileId && data.legacy_global_workspace_id === regionalId
    ? profileId : null;
}

// Keep counts separate from monetary balances. Never infer zero or add two ledgers.
export function withDashboardCounts(context, dashboard) {
  if (!context?.business_analytics?.verified || context.business_analytics.ok !== true ||
      dashboard?.access?.invoices !== true || !/^[A-Z]{3}$/.test(dashboard.currency_code)) return context;
  const {currency_code:currency, pending_invoice_count:open, overdue_invoice_count:late} = dashboard;
  if (![open,late].every(x=>Number.isSafeInteger(x) && x>=0) || late>open) return context;
  const rows = context.receivables_analytics;
  if (!Array.isArray(rows)) return context;
  const match = rows.find(r=>r?.currency===currency);
  if (match || !open) return context;
  const extra = {currency,open_invoice_count:open,overdue_invoice_count:late,
    source:"Main Workspace dashboard",counts_only:true};
  const combined = [...rows,extra];
  return {...context,receivables_analytics:combined,
    business_analytics:{...context.business_analytics,receivables:combined}};
}
