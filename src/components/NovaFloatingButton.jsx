import { Link, useLocation } from "react-router-dom";
import { Sparkles } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";

export default function NovaFloatingButton() {
  const { isAuthenticated, isLoadingAuth } = useAuth();
  const { pathname } = useLocation();
  if (!isAuthenticated || isLoadingAuth || pathname === "/nova") return null;
  return (
    <Link
      to="/nova"
      aria-label="Open Plivex Nova AI Business Manager"
      title="Open Plivex Nova"
      className="fixed bottom-20 right-4 z-[60] flex h-14 w-14 items-center justify-center rounded-full bg-[#6D28D9] text-white shadow-xl transition hover:-translate-y-0.5 hover:bg-[#5B21B6] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-violet-300 md:bottom-5"
    >
      <Sparkles className="h-6 w-6" />
      <span className="sr-only">Open Nova</span>
    </Link>
  );
}
