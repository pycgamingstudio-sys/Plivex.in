import { useMemo, useState } from "react";
import { useRole, ROLES, ROLE_ORDER, getRoleLabel, normalizeRole } from "@/lib/roles";
import { UsersRound, UserPlus, Pencil, Trash2, Search, X } from "lucide-react";
import MemberModal from "@/components/team/MemberModal";
import useTeamActions from "@/components/team/useTeamActions";
import useWorkspaceTeam from "@/components/team/useWorkspaceTeam";
import WorkspaceTeamStatus from "@/components/team/WorkspaceTeamStatus";

const roleStyle = (role) => ({
  admin: "bg-[#1749D8]/10 text-[#1749D8]",
  manager: "bg-blue-50 text-blue-700",
  employee: "bg-blue-50 text-blue-700",
  storekeeper: "bg-teal-50 text-teal-700",
  accountant: "bg-amber-50 text-amber-700",
}[normalizeRole(role)] || "bg-slate-100 text-slate-600");

const statusStyle = (status) => ({
  active: "bg-emerald-100 text-emerald-700",
  accepted: "bg-sky-100 text-sky-700",
  invited: "bg-amber-100 text-amber-700",
  removed: "bg-slate-100 text-slate-500",
}[status] || "bg-slate-100 text-slate-600");

const statusLabel = (status) => ({
  active: "Active",
  accepted: "Accepted",
  invited: "Pending invite",
  removed: "Removed",
}[status] || "Unknown");

export default function TeamManagement() {
  const { role } = useRole();
  const { data: team, isPending: loading, error, refetch, retryAttempt, hasMore, loadMore, isLoadingMore } = useWorkspaceTeam();
  const [addOpen, setAddOpen] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const actions = useTeamActions(refetch);
  const { busy, error: actionError, invitation: inviteResult } = actions;

  const members = team?.members || [];
  const counts = team?.counts || {};
  const visibleMembers = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return members.filter((member) => {
      const matchesSearch = !term || [member.name, member.email, member.role]
        .some((value) => String(value || "").toLocaleLowerCase().includes(term));
      const matchesRole = roleFilter === "all" || normalizeRole(member.role) === roleFilter;
      const matchesStatus = statusFilter === "all" || member.status === statusFilter;
      return matchesSearch && matchesRole && matchesStatus;
    });
  }, [members, search, roleFilter, statusFilter]);
  const hasFilters = Boolean(search.trim()) || roleFilter !== "all" || statusFilter !== "all";
  const clearFilters = () => { setSearch(""); setRoleFilter("all"); setStatusFilter("all"); };
  const refresh = () => refetch();
  const addMember = async (details) => { if (await actions.addMember(details)) setAddOpen(false); };
  const updateRole = async (member, nextRole) => { if (await actions.updateRole(member, nextRole)) setEditTarget(null); };
  const removeMember = (member) => actions.removeMember(member);

  const stats = [
    { label: "Total members", value: team?.totalMembers || 0, color: "from-[#1749D8] to-[#123BB0]" },
    { label: "Owners", value: counts.admin || 0, color: "from-[#1749D8] to-[#123BB0]" },
    { label: "Managers", value: counts.manager || 0, color: "from-[#4F46E5] to-[#6366F1]" },
    { label: "Billing / Sales", value: counts.employee || 0, color: "from-[#2563EB] to-[#3B82F6]" },
    { label: "Store Keepers", value: counts.storekeeper || 0, color: "from-[#0D9488] to-[#14B8A6]" },
    { label: "Accountants", value: counts.accountant || 0, color: "from-[#D97706] to-[#F59E0B]" },
  ];

  return (
    <div className="space-y-5">
      <a href="/workspace/hr" className="inline-flex min-h-11 items-center rounded-xl border border-blue-100 bg-blue-50 px-3 text-sm font-semibold text-[#123BB0]">HR &amp; Payroll</a>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#1749D8]/10 text-[#1749D8]"><UsersRound className="h-5 w-5" /></span>
          <div>
            <h1 className="text-[20px] font-bold tracking-[-0.03em] text-slate-900">Team &amp; Roles</h1>
            <p className="text-[12px] text-slate-500">Manage workspace access, responsibilities and invitations.</p>
          </div>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="rounded-full bg-slate-100 px-3 py-1.5 text-[11px] font-semibold text-slate-600">Your role: {getRoleLabel(role)}</span>
          <button type="button" onClick={() => { actions.clearError(); setAddOpen(true); }} className="inline-flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-xl bg-[#1749D8] px-3.5 py-2.5 text-[12px] font-bold text-white transition hover:bg-[#123BB0] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1749D8]"><UserPlus className="h-4 w-4 shrink-0" />Add team member</button>
        </div>
      </div>

      {loading || error ? <WorkspaceTeamStatus loading={loading} error={error} retryAttempt={retryAttempt} onRetry={refresh} /> : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {stats.map((stat) => (
            <div key={stat.label} className={`rounded-2xl bg-gradient-to-br ${stat.color} p-4 text-white shadow-sm`}>
              <p className="text-[22px] font-bold leading-none tabular-nums">{stat.value}</p>
              <p className="mt-2 text-[11px] font-semibold text-white/80">{stat.label}</p>
            </div>
          ))}
        </div>
      )}
      {actionError && !addOpen && !editTarget && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{actionError}</p>}

      {inviteResult && (
        <div className="fade-up rounded-2xl border border-[#1749D8]/30 bg-[#1749D8]/5 p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[12px] font-bold text-slate-900">Invitation created for {inviteResult.email}</p>
              <p className="mt-0.5 text-[11px] text-slate-500">Share this secure workspace invitation if the email does not arrive:</p>
              <p className="mt-1 break-all font-mono-ui text-[13px] font-bold text-[#1749D8]">{inviteResult.code}</p>
              {inviteResult.warning && <p role="alert" className="mt-2 text-[12px] text-destructive">{inviteResult.warning}</p>}
            </div>
            {inviteResult.code && (
              <button type="button" onClick={async () => {
                const link = `${window.location.origin}/register?invite_token=${encodeURIComponent(inviteResult.code)}`;
                try {
                  await navigator.clipboard.writeText(link);
                  actions.clearError();
                } catch {
                  // Clipboard permissions may be unavailable in embedded browsers.
                }
              }} className="min-h-10 shrink-0 rounded-xl bg-[#1749D8] px-3.5 py-2 text-[11px] font-bold text-white hover:bg-[#123BB0]">Copy invite link</button>
            )}
          </div>
        </div>
      )}

      <section className="overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-sm" aria-labelledby="team-directory-heading">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB] px-4 py-3">
          <div>
            <h2 id="team-directory-heading" className="text-[14px] font-bold text-slate-900">Team directory</h2>
            <p className="mt-0.5 text-[11px] text-slate-500">{team ? `${team.totalMembers} members · ${counts.pending || 0} pending · ${counts.accepted || 0} active` : error ? "Directory unavailable" : "Loading directory…"}</p>
          </div>
          <button type="button" onClick={refresh} disabled={loading} className="min-h-9 rounded-lg border border-[#E5E7EB] px-3 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">Refresh</button>
        </div>

        {!loading && !error && (
          <div className="grid gap-2 border-b border-[#E5E7EB] bg-slate-50/70 p-3 sm:grid-cols-[minmax(200px,1fr)_180px_180px_auto]">
            <label className="relative block">
              <span className="sr-only">Search team members</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, email or role" className="min-h-10 w-full rounded-xl border border-[#E5E7EB] bg-white py-2 pl-9 pr-3 text-[12px] text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-[#1749D8] focus:ring-2 focus:ring-[#1749D8]/10" />
            </label>
            <label className="block">
              <span className="sr-only">Filter by role</span>
              <select value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)} className="min-h-10 w-full rounded-xl border border-[#E5E7EB] bg-white px-3 text-[12px] text-slate-700 outline-none focus:border-[#1749D8] focus:ring-2 focus:ring-[#1749D8]/10">
                <option value="all">All roles</option>
                {ROLE_ORDER.map((item) => <option key={item} value={item}>{getRoleLabel(item)}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="sr-only">Filter by status</span>
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="min-h-10 w-full rounded-xl border border-[#E5E7EB] bg-white px-3 text-[12px] text-slate-700 outline-none focus:border-[#1749D8] focus:ring-2 focus:ring-[#1749D8]/10">
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="accepted">Accepted</option>
                <option value="invited">Pending invite</option>
              </select>
            </label>
            {hasFilters && <button type="button" onClick={clearFilters} className="inline-flex min-h-10 items-center justify-center gap-1 rounded-xl px-3 text-[11px] font-semibold text-[#1749D8] hover:bg-[#1749D8]/5"><X className="h-3.5 w-3.5" />Clear</button>}
          </div>
        )}

        {loading ? <WorkspaceTeamStatus loading retryAttempt={retryAttempt} /> : error ? <WorkspaceTeamStatus error={error} onRetry={refresh} /> : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-[12px]">
                <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  <tr><th scope="col" className="px-4 py-3">Member</th><th scope="col" className="px-4 py-3">Email</th><th scope="col" className="px-4 py-3">Role</th><th scope="col" className="px-4 py-3">Status</th><th scope="col" className="px-4 py-3 text-right">Actions</th></tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {visibleMembers.map((member) => (
                    <tr key={member.id} className="transition-colors hover:bg-slate-50/80">
                      <td className="px-4 py-3.5">
                        <div className="font-bold text-slate-900">{member.name || "Name not provided"}</div>
                        {member.isOwner && <span className="mt-1 inline-flex rounded-full bg-[#1749D8]/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-[#1749D8]">Workspace owner</span>}
                      </td>
                      <td className="px-4 py-3.5 text-slate-500">{member.email || "—"}</td>
                      <td className="px-4 py-3.5"><span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-bold ${roleStyle(member.role)}`}>{getRoleLabel(member.role)}</span></td>
                      <td className="px-4 py-3.5"><span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-bold ${statusStyle(member.status)}`}>{statusLabel(member.status)}</span></td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          {!member.isOwner ? (
                            <button type="button" onClick={() => { actions.clearError(); setEditTarget(member); }} disabled={busy} className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border border-[#E5E7EB] text-slate-500 hover:bg-slate-50 disabled:opacity-50" aria-label={`Edit role for ${member.name || member.email}`} title="Edit role"><Pencil className="h-3.5 w-3.5" /></button>
                          ) : <span className="text-[10px] font-semibold text-slate-400">Protected</span>}
                          {!member.isOwner && <button type="button" onClick={() => removeMember(member)} disabled={busy} className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border border-red-100 text-red-600 hover:bg-red-50 disabled:opacity-50" aria-label={`Remove ${member.name || member.email}`} title="Remove member"><Trash2 className="h-3.5 w-3.5" /></button>}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {visibleMembers.length === 0 && (
                    <tr><td colSpan={5} className="px-4 py-12 text-center">
                      <p className="text-[13px] font-semibold text-slate-700">{hasFilters ? "No members match these filters" : "No team members yet"}</p>
                      <p className="mt-1 text-[11px] text-slate-500">{hasFilters ? "Try a different search or clear the filters." : "Invite your first teammate to get started."}</p>
                      {hasFilters && <button type="button" onClick={clearFilters} className="mt-3 text-[11px] font-bold text-[#1749D8] hover:underline">Clear filters</button>}
                    </td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E7EB] px-4 py-3">
              <span className="text-[11px] text-slate-500">Showing {visibleMembers.length} matching of {members.length} loaded · {team?.totalMembers || 0} total</span>
              {hasMore && (
                <button type="button" onClick={() => loadMore()} disabled={isLoadingMore} className="min-h-10 rounded-xl border border-[#1749D8]/30 px-3.5 py-2 text-[11px] font-bold text-[#1749D8] hover:bg-[#1749D8]/5 disabled:cursor-wait disabled:opacity-60">
                  {isLoadingMore ? "Loading members…" : "Load more members"}
                </button>
              )}
            </div>
            {hasMore && <p className="px-4 pb-3 text-[10px] text-slate-400">Search and filters apply to loaded pages. Load more to include additional members.</p>}
          </>
        )}
      </section>

      <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-sm" aria-labelledby="role-permissions-heading">
        <div>
          <h2 id="role-permissions-heading" className="text-[14px] font-bold text-slate-900">Role overview</h2>
          <p className="mt-1 text-[11px] text-slate-500">A quick guide to the responsibilities assigned to each workspace role.</p>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {ROLE_ORDER.map((item) => (
            <article key={item} className="rounded-xl border border-[#E5E7EB] p-4 transition-colors hover:border-[#1749D8]/30 hover:bg-slate-50/50">
              <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-bold ${roleStyle(item)}`}>{ROLES[item].label}</span>
              <p className="mt-2 text-[11px] leading-relaxed text-slate-600">{ROLES[item].description}</p>
            </article>
          ))}
        </div>
      </section>

      {addOpen && <MemberModal mode="add" onClose={() => setAddOpen(false)} onSubmit={addMember} busy={busy} error={actionError} />}
      {editTarget && <MemberModal mode="edit" member={editTarget} onClose={() => setEditTarget(null)} onSubmit={(data) => updateRole(editTarget, data.role)} busy={busy} error={actionError} />}
    </div>
  );
}
