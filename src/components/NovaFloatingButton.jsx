import { Link, useLocation } from "react-router-dom";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";

const BUTTON_SIZE = 56;
const VIEWPORT_GAP = 8;

export default function NovaFloatingButton() {
  const { isAuthenticated, isLoadingAuth } = useAuth();
  const { pathname } = useLocation();
  const [position, setPosition] = useState(null);
  const dragStart = useRef(null);
  const dragged = useRef(false);

  useEffect(() => {
    if (!position) return undefined;
    const keepButtonInViewport = () => {
      setPosition((current) => {
        if (!current) return current;
        const maxLeft = Math.max(VIEWPORT_GAP, window.innerWidth - BUTTON_SIZE - VIEWPORT_GAP);
        const maxTop = Math.max(VIEWPORT_GAP, window.innerHeight - BUTTON_SIZE - VIEWPORT_GAP);
        return {
          left: Math.min(maxLeft, Math.max(VIEWPORT_GAP, current.left)),
          top: Math.min(maxTop, Math.max(VIEWPORT_GAP, current.top)),
        };
      });
    };
    window.addEventListener("resize", keepButtonInViewport);
    return () => window.removeEventListener("resize", keepButtonInViewport);
  }, [position]);

  if (!isAuthenticated || isLoadingAuth || pathname === "/nova") return null;

  const handlePointerDown = (event) => {
    if (event.button !== 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    dragStart.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      left: rect.left,
      top: rect.top,
    };
    dragged.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event) => {
    if (!dragStart.current) return;
    const dx = event.clientX - dragStart.current.pointerX;
    const dy = event.clientY - dragStart.current.pointerY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragged.current = true;
    if (!dragged.current) return;

    const maxLeft = Math.max(VIEWPORT_GAP, window.innerWidth - BUTTON_SIZE - VIEWPORT_GAP);
    const maxTop = Math.max(VIEWPORT_GAP, window.innerHeight - BUTTON_SIZE - VIEWPORT_GAP);
    setPosition({
      left: Math.min(maxLeft, Math.max(VIEWPORT_GAP, dragStart.current.left + dx)),
      top: Math.min(maxTop, Math.max(VIEWPORT_GAP, dragStart.current.top + dy)),
    });
  };

  const handlePointerEnd = () => {
    dragStart.current = null;
  };

  return createPortal(
    <Link
      to="/nova"
      aria-label="Open Plivex Nova AI Business Manager"
      title="Drag to move · Tap to open Nova"
      draggable={false}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onClick={(event) => {
        if (dragged.current) {
          event.preventDefault();
          dragged.current = false;
        }
      }}
      style={position ? { left: position.left, top: position.top } : undefined}
      className={`fixed z-[46] flex h-14 w-14 touch-none select-none items-center justify-center rounded-full bg-primary text-white shadow-xl transition-colors hover:bg-[var(--plivex-brand-hover)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-300 cursor-grab active:cursor-grabbing ${position ? "" : "bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 md:bottom-5"}`}
    >
      <Sparkles className="h-6 w-6" />
      <span className="sr-only">Open Nova</span>
    </Link>,
    document.body
  );
}
