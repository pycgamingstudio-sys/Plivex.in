export async function readPartyReport(rpc, name, workspaceId) {
  try {
    const data = await rpc(name, { p_workspace_id: workspaceId });
    if (!Array.isArray(data?.accounts_receivable) || !Array.isArray(data?.accounts_payable)) {
      throw new Error("Incomplete report");
    }
    return { data };
  } catch (error) {
    if (error?.message === "global_workspace_membership_required") {
      return { message: "This report requires an active accounting workspace membership." };
    }
    if (["forbidden", "workspace_membership_required"].includes(error?.message)) {
      return { message: "Ask the workspace owner to check your accounting permissions." };
    }
    return { message: "Couldn’t load this report. Try again.", retry: true };
  }
}
