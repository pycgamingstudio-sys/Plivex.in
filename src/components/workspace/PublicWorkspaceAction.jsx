import Logo from "@/components/Logo";
import "./workspace-section.css";

export default function PublicWorkspaceAction({ title, children, wide = false }) {
  return <main className="plivex-public-action min-h-screen bg-[#f4f7fd] px-4 py-6 text-slate-900 sm:py-12">
    <section className={`mx-auto space-y-4 rounded-2xl border border-blue-100 bg-white p-5 shadow-sm sm:p-7 ${wide ? "max-w-2xl" : "max-w-md"}`}>
      <div className="flex items-center gap-2 text-sm font-bold text-[#123BB0]"><Logo className="h-8 w-8" />Plivex</div>
      <h1 className="text-2xl font-bold">{title}</h1>
      {children}
    </section>
  </main>;
}
