import { Link } from "react-router-dom";
import {
  ArrowRight, Users, BriefcaseBusiness, WalletCards, ListTodo, ShieldCheck,
  LockKeyhole, Network, ClipboardCheck, Globe2, FileCheck2, Activity,
} from "lucide-react";

const modules = [
  { title: "Messages", description: "Private chats, group conversations and announcements.", detail: "Active workspace members only.", to: "/workspace/messages", Icon: Users, tag: "Team" },
  {
    title: "Team & Roles",
    description: "Workspace membership, invitations, roles and access lifecycle.",
    detail: "Canonical membership and permission management.",
    to: "/team-management",
    Icon: Users,
    tag: "Identity & access",
  },
  {
    title: "Human Resources",
    description: "Employee records, departments, contracts, attendance, leave, shifts and private documents.",
    detail: "Employee identity remains separate from an optional Plivex login.",
    to: "/workspace/hr",
    Icon: BriefcaseBusiness,
    tag: "People operations",
  },
  {
    title: "Payroll",
    description: "Country-gated payroll workflows for the supported India and UAE paths.",
    detail: "Payroll review and accounting hand-off remain server-authorized.",
    to: "/workspace/payroll",
    Icon: WalletCards,
    tag: "Country-aware",
  },
  {
    title: "Tasks & Projects",
    description: "Tasks, comments, watchers, linked records, project lifecycle, milestones and dependencies.",
    detail: "Workload summaries reflect task counts, not timesheets or utilization.",
    to: "/workspace/tasks",
    Icon: ListTodo,
    tag: "Execution",
  },
  {
    title: "Approvals",
    description: "Shared request queue, policy configuration, decision notes and temporary delegation.",
    detail: "Approvals govern decisions; domain commands perform the underlying business action.",
    to: "/workspace/approvals",
    Icon: ShieldCheck,
    tag: "Governance",
  },
];

const principles = [
  { title: "One Main Workspace", text: "Workforce records and commands stay scoped to the authenticated Main Workspace. Country is a workspace attribute.", Icon: Network },
  { title: "Server-authoritative security", text: "UI visibility is not authorization. Mutations rely on server commands, RPC boundaries and database RLS.", Icon: LockKeyhole },
  { title: "Connected business records", text: "HR, payroll, projects and approvals use their existing canonical records and command paths.", Icon: Activity },
  { title: "Auditable operations", text: "Sensitive lifecycle and financial actions require validation, retry safety and audit events.", Icon: FileCheck2 },
];

const boundaries = [
  {
    title: "Team & Roles",
    items: [
      "Membership is the access identity source; employee records can exist without a Plivex login.",
      "Role changes, removal and owner protection must remain server-authoritative.",
      "A hidden button or client-side role label is never treated as a security control.",
    ],
  },
  {
    title: "Human Resources",
    items: [
      "Existing employee lifecycle, departments, contracts, attendance, leave, holidays, shifts, shift assignments and private employee documents are retained.",
      "List reads are bounded to 5,000 rows per table and must expose truncation rather than imply an unlimited directory.",
      "External time clocks, automatic leave accrual, legal determinations and automatic document-expiry notifications are not delivered.",
      "A complete employee self-service portal is not claimed.",
    ],
  },
  {
    title: "Payroll",
    items: [
      "India and UAE use separate country-specific paths; unsupported or missing legal inputs must fail closed.",
      "UAE WPS is readiness metadata only: compliant SIF generation, provider certification, wage transmission and provider activation are not delivered.",
      "Full India progressive TDS/state professional-tax coverage, attendance-driven payroll, UAE statutory overtime, proration and final settlement are not claimed.",
      "US, UK, Canada, Australia and Singapore payroll calculations are unavailable until reviewed country-specific rules and integrations exist.",
      "Invoice-tax rules must never be reused as payroll law.",
    ],
  },
  {
    title: "Tasks & Projects",
    items: [
      "Existing task creation, status, comments, watchers, linked business records, invoice follow-up preference, pagination, project lifecycle, milestones, dependencies and workload summaries are retained.",
      "Workload is a task-count summary, not timesheets, hours, capacity planning or utilization forecasting.",
      "Gantt scheduling, recurring tasks, calendar sync, external project integrations, automated task notifications and dependency-driven task blocking are not delivered.",
      "Project archive is a soft archive requiring active tasks to be Done; a restore workflow is not included.",
    ],
  },
  {
    title: "Approvals",
    items: [
      "The existing queue, policy configuration, multi-level step display, decision notes and permission delegation are retained.",
      "The queue returns the latest 200 requests; it does not imply complete historical coverage.",
      "Shared approval gates are not added to every HR lifecycle or task/project mutation. HR leave decisions remain on their existing server-authorized HR command path.",
      "An approval decision does not itself finalize payroll, post a journal, publish a payslip or perform another domain mutation.",
    ],
  },
];

const acceptance = [
  "Route registration and desktop/mobile navigation for Team, HR, Payroll, Tasks & Projects and Approvals.",
  "Global unit and contract tests.",
  "HR/payroll/task SQL integration tests and isolated migration replay.",
  "Workspace isolation, RLS, server authorization, owner protection and direct-write denial.",
  "Idempotent retries and audit-event assertions for sensitive commands.",
  "Payroll country gates and fail-closed behavior for missing or unreviewed rules.",
  "Approval decision authorization, self-approval restrictions and delegation expiry/revocation.",
  "Desktop and mobile browser journeys for critical workflows.",
  "Lint, typecheck, application/unified builds and CodeQL.",
  "Isolated PR preview deployment.",
  "Every result associated with the exact final commit SHA.",
];

export default function WorkspacePeopleWork() {
  return (
    <main className="min-w-0 space-y-8 pb-8">
      <section className="relative overflow-hidden rounded-3xl border border-slate-200 bg-gradient-to-br from-slate-950 via-slate-900 to-teal-950 px-5 py-7 text-white shadow-xl sm:px-8 sm:py-9">
        <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-teal-400/15 blur-3xl" />
        <div className="relative max-w-3xl">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold tracking-wide text-teal-100">
            <Globe2 size={14} /> PEOPLE & WORK · MAIN WORKSPACE
          </div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">People, teams and work — connected.</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-200 sm:text-base">
            A unified operating space for workforce identity, HR, country-aware payroll,
            project execution and accountable approvals. One connected experience, with
            clear boundaries around what is implemented and verified.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link to="/team-management" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-teal-400 px-4 text-sm font-bold text-slate-950 transition hover:bg-teal-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
              Open team workspace <ArrowRight size={16} />
            </Link>
            <a href="#integration-model" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-white/25 bg-white/5 px-4 text-sm font-semibold text-white transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
              Explore operating model
            </a>
          </div>
        </div>
        <div className="relative mt-8 grid grid-cols-2 gap-2 border-t border-white/15 pt-5 sm:grid-cols-4">
          {[
            ["01", "Identity & roles"],
            ["02", "People operations"],
            ["03", "Payroll controls"],
            ["04", "Work governance"],
          ].map(([number, label]) => <div key={number} className="rounded-xl bg-white/[0.06] p-3">
            <p className="text-xs font-bold tracking-widest text-teal-300">{number}</p>
            <p className="mt-1 text-sm font-semibold text-white">{label}</p>
          </div>)}
        </div>
      </section>

      <section aria-labelledby="modules-heading" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-teal-700">Your operating modules</p>
            <h2 id="modules-heading" className="mt-1 text-xl font-bold tracking-tight text-slate-900">One workforce. Six connected capabilities.</h2>
          </div>
          <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-600">Open a module</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {modules.map(({ title, description, detail, to, Icon, tag }) => <Link key={title} to={to}
            className="group flex min-h-52 flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-teal-300 hover:shadow-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600">
            <div className="flex items-start justify-between gap-3">
              <span className="grid h-11 w-11 place-items-center rounded-xl bg-teal-50 text-teal-800"><Icon size={21} /></span>
              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">{tag}</span>
            </div>
            <h3 className="mt-4 text-base font-bold text-slate-900">{title}</h3>
            <p className="mt-1 text-sm leading-5 text-slate-600">{description}</p>
            <div className="mt-auto flex items-center justify-between gap-2 pt-4">
              <span className="text-xs text-slate-500">{detail}</span>
              <ArrowRight size={17} className="shrink-0 text-teal-700 transition group-hover:translate-x-1" />
            </div>
          </Link>)}
        </div>
      </section>

      <section id="integration-model" aria-labelledby="model-heading" className="scroll-mt-6 space-y-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-teal-700">The integration contract</p>
          <h2 id="model-heading" className="mt-1 text-xl font-bold tracking-tight text-slate-900">Built around consistent operating rules.</h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {principles.map(({ title, text, Icon }) => <article key={title} className="flex gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-700"><Icon size={19} /></span>
            <div><h3 className="text-sm font-bold text-slate-900">{title}</h3><p className="mt-1 text-sm leading-5 text-slate-600">{text}</p></div>
          </article>)}
        </div>
        <div className="rounded-2xl border border-teal-100 bg-teal-50/70 p-4 sm:p-5">
          <h3 className="flex items-center gap-2 text-sm font-bold text-teal-950"><Network size={17} /> Connected workflow</h3>
          <div className="mt-3 grid gap-2 text-center text-xs font-semibold sm:grid-cols-5">
            {["Team identity", "HR records", "Payroll review", "Approval decision", "Accounting / execution"].map((item, index) => <div key={item} className="flex items-center justify-center gap-2 rounded-xl border border-teal-100 bg-white px-3 py-3 text-slate-700">
              <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-teal-100 text-[10px] text-teal-900">{index + 1}</span>{item}
            </div>)}
          </div>
          <p className="mt-3 text-xs leading-5 text-teal-900">This is the governance model, not an assertion that every module automatically triggers every downstream action. The owning server command remains responsible for each business transition.</p>
        </div>
      </section>

      <section aria-labelledby="capability-heading" className="space-y-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-teal-700">Capability boundaries</p>
          <h2 id="capability-heading" className="mt-1 text-xl font-bold tracking-tight text-slate-900">Clear scope. No pretend functionality.</h2>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">These boundaries are shown intentionally so teams can distinguish existing workflows from capabilities that still require implementation, legal review or external provider activation.</p>
        </div>
        <div className="space-y-3">
          {boundaries.map(({ title, items }, index) => <details key={title} className="group rounded-2xl border border-slate-200 bg-white shadow-sm" open={index === 0}>
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600">
              <span className="flex items-center gap-3"><span className="grid h-8 w-8 place-items-center rounded-lg bg-slate-100 text-xs font-bold text-slate-700">0{index + 1}</span><span className="text-sm font-bold text-slate-900">{title}</span></span>
              <span className="text-xs font-semibold text-teal-700 group-open:hidden">Expand</span>
              <span className="hidden text-xs font-semibold text-slate-500 group-open:inline">Collapse</span>
            </summary>
            <ul className="space-y-2 border-t border-slate-100 px-5 py-4">
              {items.map(item => <li key={item} className="flex gap-2 text-sm leading-5 text-slate-600"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-600" />{item}</li>)}
            </ul>
          </details>)}
        </div>
      </section>

      <section aria-labelledby="acceptance-heading" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-teal-50 text-teal-800"><ClipboardCheck size={20} /></span>
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-teal-700">Final acceptance gate</p>
            <h2 id="acceptance-heading" className="mt-1 text-xl font-bold tracking-tight text-slate-900">What must pass before release.</h2>
            <p className="mt-1 text-sm text-slate-600">A feature is not considered complete because its screen exists. Verification must be tied to the exact commit.</p>
          </div>
        </div>
        <ol className="mt-5 grid gap-3 sm:grid-cols-2">
          {acceptance.map((item, index) => <li key={item} className="flex gap-3 text-sm leading-5 text-slate-700">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-slate-100 text-[11px] font-bold text-slate-700">{index + 1}</span>{item}
          </li>)}
        </ol>
      </section>

      <section className="rounded-2xl border border-amber-200 bg-amber-50/80 p-5">
        <h2 className="flex items-center gap-2 text-sm font-bold text-amber-950"><LockKeyhole size={17} /> Release and production boundary</h2>
        <p className="mt-2 text-sm leading-6 text-amber-900">A green CI run or isolated preview is not a production release. This workspace hub does not initiate production migrations, change production data, run live payroll, decide approvals, activate providers, deploy to production or merge code. Those actions require their own authorization and verification.</p>
      </section>
    </main>
  );
}
