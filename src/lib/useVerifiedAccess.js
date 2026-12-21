import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { APP_EDITION, supabase } from "@/api/backendClient";
import { accessForScope, brandingAccessForScope, createAccessRequestSlot, getWorkspaceAccessScope, normalizeAccessStatus } from "./verifiedAccess";

const REVALIDATE_MS = 60_000;
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_TIMEOUT_MS = 2_147_483_647;
const EMPTY_CATALOG = [];
const LEGACY_ACCESS = {
  plan: "free",
  limits: { invoices_monthly: -1, clients: -1, stock: -1 },
  usage: { invoices_monthly: 0, clients: 0, stock: 0 },
  features: { download_pdf: true, save: true, base_currency: true, multi_currency: false },
};

async function loadAccessStatus(userId, workspaceId, signal) {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (sessionData?.session?.user?.id !== userId) throw new Error("Session changed");

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("workspace_id, created_at")
    .eq("id", userId)
    .abortSignal(signal)
    .maybeSingle();
  if (profileError) throw profileError;
  if (profile?.workspace_id !== workspaceId) throw new Error("Workspace changed");

  const [status, catalog] = await Promise.all([
    supabase.rpc("get_access_status", { p_workspace_id: workspaceId }).abortSignal(signal),
    supabase.from("plan_features").select("plan, feature, allowed").in("plan", ["free", "basic", "pro"]).abortSignal(signal),
  ]);
  if (status.error) throw status.error;
  if (!status.data || typeof status.data !== "object" || Array.isArray(status.data)) {
    throw new Error("Invalid access status");
  }
  return {
    status: {...normalizeAccessStatus(status.data, profile.created_at),workspaceId},
    catalog: catalog.error ? EMPTY_CATALOG : catalog.data || EMPTY_CATALOG,
  };
}

export function useVerifiedAccess(userId, workspaceId) {
  const legacy = APP_EDITION === "global";
  const scopeKey = legacy ? "" : getWorkspaceAccessScope(userId, workspaceId);
  // A return to an earlier workspace must start a fresh verification.
  const scope = useMemo(() => scopeKey ? { key: scopeKey } : null, [scopeKey]);
  const [snapshot, setSnapshot] = useState(null);
  const slotRef = useRef(null);

  useLayoutEffect(() => {
    if (!scope) return undefined;
    const slot = createAccessRequestSlot();
    const entry = { scope, slot };
    slotRef.current = entry;
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || session?.user?.id !== userId) {
        slot.close();
        setSnapshot((previous) => previous?.scope === scope ? null : previous);
      }
    });
    return () => {
      data.subscription.unsubscribe();
      slot.close();
      if (slotRef.current === entry) slotRef.current = null;
    };
  }, [scope, userId]);

  const refresh = useCallback((supersede = false) => {
    const entry = slotRef.current;
    if (!scope || entry?.scope !== scope) return Promise.resolve(false);
    const { slot } = entry;
    if (slot.current && !supersede) return slot.current.promise;
    const request = slot.begin();
    if (!request) return Promise.resolve(false);

    const { controller } = request;
    const { signal } = controller;
    let rejectAborted;
    const aborted = new Promise((_, reject) => {
      rejectAborted = () => reject(new Error("Access status request aborted"));
      signal.addEventListener("abort", rejectAborted, { once: true });
    });
    const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    request.promise = Promise.race([loadAccessStatus(userId, workspaceId, signal), aborted])
      .then((result) => {
        if (!slot.isCurrent(request)) return false;
        setSnapshot({ scope, ...result, brandingStatus: result.status, brandingUntil: Date.now() + 120_000 });
        return true;
      })
      .catch((error) => {
        if (slot.isCurrent(request)) setSnapshot((previous) => {
          const transient = signal.aborted || error instanceof TypeError || /network|fetch|timeout|abort/i.test(String(error?.message || ""));
          const retain = transient && previous?.scope === scope;
          return { scope, status: null, catalog: EMPTY_CATALOG,
            brandingStatus: retain ? previous.brandingStatus : null,
            brandingUntil: retain ? previous.brandingUntil : 0 };
        });
        return false;
      })
      .finally(() => {
        window.clearTimeout(timeout);
        signal.removeEventListener("abort", rejectAborted);
        slot.finish(request);
      });
    return request.promise;
  }, [scope, userId, workspaceId]);

  useEffect(() => {
    if (!scope) return undefined;
    const revalidateVisible = () => {
      if (document.visibilityState === "hidden") return;
      // Re-render immediately if the browser suspended the expiry timer.
      setSnapshot((previous) => {
        const status = previous?.scope === scope ? previous.status : null;
        const expired = status && status.plan !== "free" && Date.parse(status.expiresAt) <= Date.now();
        return expired ? { ...previous } : previous;
      });
      void refresh();
    };
    void refresh();
    const interval = window.setInterval(revalidateVisible, REVALIDATE_MS);
    window.addEventListener("focus", revalidateVisible);
    window.addEventListener("online", revalidateVisible);
    window.addEventListener("pageshow", revalidateVisible);
    document.addEventListener("visibilitychange", revalidateVisible);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", revalidateVisible);
      window.removeEventListener("online", revalidateVisible);
      window.removeEventListener("pageshow", revalidateVisible);
      document.removeEventListener("visibilitychange", revalidateVisible);
    };
  }, [scope, refresh]);

  const scopedSnapshot = scope && snapshot?.scope === scope ? snapshot : null;
  const expiry = Math.min(Date.parse(scopedSnapshot?.brandingStatus?.expiresAt), scopedSnapshot?.brandingUntil || 0);
  useEffect(() => {
    if (scopedSnapshot?.brandingStatus?.plan === "free" || !Number.isFinite(expiry) || expiry <= Date.now()) return undefined;
    // Date.now is also checked during render. If background timer throttling delays
    // this callback, visibility/focus revalidation still fetches the effective tier.
    let timeout;
    function scheduleExpiry() {
      const remaining = expiry - Date.now();
      if (remaining > 0) {
        timeout = window.setTimeout(scheduleExpiry, Math.min(remaining, MAX_TIMEOUT_MS));
        return;
      }
      setSnapshot((previous) => previous === scopedSnapshot ? { ...previous } : previous);
      void refresh(true);
    }
    scheduleExpiry();
    return () => window.clearTimeout(timeout);
  }, [expiry, refresh, scopedSnapshot]);

  const refreshAccessStatus = useCallback(() => refresh(true), [refresh]);
  return {
    accessStatus: legacy ? LEGACY_ACCESS : accessForScope(scopedSnapshot, scope),
    brandingAccess: brandingAccessForScope(scopedSnapshot, scope),
    planLoading: Boolean(scope && !scopedSnapshot),
    verified: Boolean(scopedSnapshot?.status),
    featureCatalog: scopedSnapshot?.catalog || EMPTY_CATALOG,
    refreshAccessStatus,
  };
}
