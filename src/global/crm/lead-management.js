const hasText = (value) => String(value ?? "").trim().length > 0;

export function scoreLead(lead = {}) {
  const factors = [
    { key: "email", label: "Email available", points: 15, earned: hasText(lead.email) },
    { key: "phone", label: "Phone available", points: 20, earned: hasText(lead.phone) },
    { key: "company", label: "Company identified", points: 15, earned: hasText(lead.company) },
    { key: "requirement", label: "Requirement recorded", points: 20, earned: hasText(lead.requirement) },
    { key: "value", label: "Potential value entered", points: 20, earned: Number.isFinite(Number(lead.value)) && Number(lead.value) > 0 },
    { key: "followUp", label: "Next follow-up scheduled", points: 10, earned: hasText(lead.nextFollowUpAt ?? lead.next_follow_up_at) },
  ];
  const earned = factors.filter((factor) => factor.earned);
  return {
    score: earned.reduce((total, factor) => total + factor.points, 0),
    earned,
    missing: factors.filter((factor) => !factor.earned),
    factors,
  };
}

export function filterWorkspaceLeads(leads, { query = "", filter = "all", userId = null, now = Date.now() } = {}) {
  const needle = String(query ?? "").trim().toLowerCase();
  return (Array.isArray(leads) ? leads : []).filter((lead) => {
    const searchable = [lead?.name, lead?.company, lead?.email, lead?.phone, lead?.requirement, lead?.source]
      .map((value) => String(value ?? "").toLowerCase()).join(" ");
    if (needle && !searchable.includes(needle)) return false;
    if (filter === "mine" && lead?.owner_id !== userId) return false;
    if (filter === "unassigned" && lead?.owner_id) return false;
    if (filter === "overdue") {
      const due = Date.parse(lead?.next_follow_up_at ?? "");
      if (!Number.isFinite(due) || due >= now || ["Won", "Lost"].includes(lead?.stage)) return false;
    }
    if (filter === "high-score" && Number(lead?.score ?? scoreLead(lead).score) < 70) return false;
    return true;
  });
}
