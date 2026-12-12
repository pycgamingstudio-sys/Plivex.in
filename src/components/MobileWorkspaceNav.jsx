import { Link, useLocation } from "react-router-dom";
import { LayoutDashboard, ReceiptText, BookOpen, MoreHorizontal } from "lucide-react";

export default function MobileWorkspaceNav({ role, section }) {
  const { pathname } = useLocation();
  const active = section || ({
    "/": "home",
    "/dashboard": "home",
    "/workspace/dashboard": "home",
    "/workspace/sales": "sales",
    "/workspace/books": "books",
    "/workspace/more": "more",
  })[pathname];
  const items = [
    { id: "home", to: "/workspace/dashboard", label: "Home", Icon: LayoutDashboard },
    { id: "sales", to: "/workspace/sales", label: "Sales", Icon: ReceiptText },
    ...(["admin", "manager", "accountant"].includes(role) ? [{ id: "books", to: "/workspace/books", label: "Books", Icon: BookOpen }] : []),
    { id: "more", to: "/workspace/more", label: "More", Icon: MoreHorizontal },
  ];

  return <nav aria-label="Main workspace navigation" className="plivex-review-mobile-menu fixed inset-x-0 bottom-0 z-[45] grid border-t border-slate-200 bg-white/95 shadow-[0_-8px_28px_rgba(24,24,40,.08)] backdrop-blur-xl md:hidden"
    style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`, paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
    {items.map(({ id, to, label, Icon }) => <Link key={id} to={to} aria-current={active === id ? "page" : undefined}
      className={"flex min-h-[62px] flex-col items-center justify-center gap-1 px-1 py-2 text-[10px] font-semibold transition-colors " + (active === id ? "text-[#123BB0]" : "text-slate-500 hover:text-slate-900")}>
      <Icon className="h-5 w-5" strokeWidth={1.8} /><span className="max-w-full truncate">{label}</span>
    </Link>)}
  </nav>;
}
