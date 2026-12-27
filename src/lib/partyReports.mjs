export async function readPartyReport(rpc, name, workspaceId) {
  try {
    const data = await rpc(name, { p_workspace_id: workspaceId });
    if (!Array.isArray(data?.accounts_receivable) || !Array.isArray(data?.accounts_payable)) {
      throw new Error("Incomplete report");
    }
    return { data };
  } catch (error) {
    if (error?.message === "workspace_not_found") {
      return { unlinked: true };
    }
    if (error?.message === "global_workspace_membership_required") {
      return { message: "This report requires an active accounting workspace membership." };
    }
    if (["forbidden", "workspace_membership_required"].includes(error?.message)) {
      return { message: "Ask the workspace owner to check your accounting permissions." };
    }
    return { message: "Couldn’t load this report. Try again.", retry: true };
  }
}

export function invoiceDueLabel(due, today) {
  if (!due || !/^\d{4}-\d{2}-\d{2}$/.test(due)) return "No due date";
  const deadline = Date.parse(due);
  if (!Number.isFinite(deadline) || new Date(deadline).toISOString().slice(0,10) !== due) return "No due date";
  const days = (Date.parse(today) - deadline) / 86400000;
  if (days === 0) return "Due today";
  if (days < 0) return "Due " + due;
  return days === 1 ? "1 day overdue" : days + " days overdue";
}
