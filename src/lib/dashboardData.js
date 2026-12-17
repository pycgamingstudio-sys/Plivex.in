import { formatMoney } from "@/lib/currency";

export const money2 = (v, c = "INR", locale) => formatMoney(Number(v) || 0, c, locale);
export const dateLabel = (v, locale = "en-IN") => (v ? new Date(v).toLocaleDateString(locale, { day: "2-digit", month: "short", year: "numeric" }) : "—");

export const btnAccent = "inline-flex min-h-10 min-w-max shrink-0 whitespace-nowrap items-center justify-center gap-2 rounded-xl bg-[#1749D8] px-4 py-2.5 text-[12px] font-bold leading-5 text-white shadow-sm transition-all hover:-translate-y-0.5 hover:bg-[#123BB0] hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1749D8] disabled:pointer-events-none disabled:opacity-60";
export const subPill = (cur, key) => `min-h-10 flex-1 rounded-lg px-2 py-2 text-[12px] font-bold transition-colors ${cur === key ? "bg-[#1749D8] text-white shadow-sm" : "text-slate-500 hover:bg-slate-100"}`;
export const statusBadge = (s) => `inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-bold leading-4 uppercase ${["Paid", "Sent", "Won"].includes(s) ? "bg-emerald-100 text-emerald-700" : ["Pending", "Negotiation", "Draft"].includes(s) ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-600"}`;
export { Empty } from "@/components/dashboard/Empty";

// Demo data is no longer seeded: every workspace starts empty and real data lives on the server.
export function seedDashboard() { /* intentionally empty */ }

export function exportCsv(filename, rows) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const csv = [headers.join(","), ...rows.map((r) => headers.map((h) => `"${String(r[h] ?? "").replace(/"/g, '""')}"`).join(","))].join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url);
}