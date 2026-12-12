import { Link, useLocation } from "react-router-dom";
import { createPortal } from "react-dom";
import { Sparkles } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";

export default function NovaFloatingButton() {
  const { isAuthenticated, isLoadingAuth } = useAuth();
  const { pathname } = useLocation();
  if (!isAuthenticated || isLoadingAuth || pathname === "/nova") return null;
  return createPortal(
    <Link
      to="/nova"
      aria-label="Open Plivex Nova AI Business Manager"
      title="Open Plivex Nova"
      className="fixed bottom-20 right-4 z-[60] flex h-14 w-14 items-center justify-center rounded-full bg-[#1749D8] text-white shadow-xl transition hover:-translate-y-0.5 hover:bg-[#123BB0] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-300 md:bottom-5"
    >
      <Sparkles className="h-6 w-6" />
      <span className="sr-only">Open Nova</span>
    </Link>,
    document.body
  );
}
