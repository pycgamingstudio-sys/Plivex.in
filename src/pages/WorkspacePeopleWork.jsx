import { Link } from "react-router-dom";
import { ArrowRight, Users, BriefcaseBusiness, WalletCards, ListTodo, ShieldCheck, MessagesSquare } from "lucide-react";

const modules = [
  ["Messages", "Chat with teammates and read announcements.", "/workspace/messages", MessagesSquare],
  ["Team & Roles", "Invite teammates and manage who can access your workspace.", "/team-management", Users],
  ["Human Resources", "Add employees, track attendance and manage leave.", "/workspace/hr", BriefcaseBusiness],
  ["Payroll", "Review pay schedules, salary details and payslips.", "/workspace/payroll", WalletCards],
  ["Tasks & Projects", "Assign work, set deadlines and follow progress.", "/workspace/tasks", ListTodo],
  ["Approvals", "Review requests and see which decisions are pending.", "/workspace/approvals", ShieldCheck],
];

export default function WorkspacePeopleWork() {
  return (
    <main className="min-w-0 space-y-6 pb-8">
      <header className="rounded-3xl bg-rose-50 p-6">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">People &amp; Work</h1>
        <p className="mt-2 text-sm leading-6 text-slate-700">
          To give someone workspace access, invite them in Team &amp; Roles.
          To add an employee without a login, use Human Resources.
        </p>
      </header>
      <nav aria-label="People & Work tools" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {modules.map(([title, description, to, Icon]) => (
          <Link key={to} to={to} className="flex min-w-0 items-start gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm hover:border-blue-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1749D8]">
            <span className="rounded-xl bg-rose-50 p-2 text-rose-800"><Icon aria-hidden="true" size={20} /></span>
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold text-slate-900">{title}</h2>
              <p className="mt-1 text-sm leading-5 text-slate-600">{description}</p>
            </div>
            <ArrowRight aria-hidden="true" size={16} className="mt-1 shrink-0 text-[#1749D8]" />
          </Link>
        ))}
      </nav>
    </main>
  );
}
