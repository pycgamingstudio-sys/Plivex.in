import NovaWhatsAppDialog from "@/components/workspace/NovaWhatsAppDialog";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/api/backendClient";
import { useAuth } from "@/lib/AuthContext";
import NovaWorkspace from "@/nova/NovaWorkspace";
import { createPlivexNovaUiAdapter } from "@/nova/plivexAdapter";

export default function NovaPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [whatsAppOpen, setWhatsAppOpen] = useState(false);
  const [currencyCode, setCurrencyCode] = useState("");
  const adapter = useMemo(
    () => createPlivexNovaUiAdapter({ workspaceId: user?.workspace_id, userId: user?.id, countryCode: user?.country_code }),
    [user?.workspace_id, user?.id, user?.country_code],
  );

  useEffect(() => {
    let active = true;
    if (!user?.workspace_id) { setCurrencyCode("Workspace unavailable"); return () => { active = false; }; }
    if (user?.currency_code) { setCurrencyCode(String(user.currency_code)); return () => { active = false; }; }
    supabase.from("workspace_settings").select("currency_code").eq("workspace_id", user.workspace_id).maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        setCurrencyCode(error ? "Currency unavailable" : String(data?.currency_code || "Currency not set"));
      });
    return () => { active = false; };
  }, [user?.workspace_id, user?.currency_code]);

  const userName = String(user?.full_name || "").trim().split(/\s+/)[0];
  const country = String(user?.country_code || "").trim().toUpperCase();
  const countryName = country ? (() => { try { return new Intl.DisplayNames(["en"], { type: "region" }).of(country) || country; } catch { return country; } })() : "Country unavailable";
  const workspaceChip = [countryName, currencyCode || "Loading currency…"].join(" · ");

  return (
    <div className="nova-page-shell">
      <NovaWorkspace
        adapter={adapter}
        userName={userName}
        workspaceChip={workspaceChip}
        onWhatsApp={() => setWhatsAppOpen(true)}
        onInvoiceDesk={() => navigate("/workspace/dashboard")}
        onBack={() => navigate("/workspace/dashboard")}
      />
      {user?.workspace_id && <NovaWhatsAppDialog key={user.workspace_id} open={whatsAppOpen} onOpenChange={setWhatsAppOpen} workspaceId={user.workspace_id} />}
    </div>
  );
}
