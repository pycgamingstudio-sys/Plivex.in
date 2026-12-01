import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import NovaWorkspace from "@/nova/NovaWorkspace";
import { createPlivexNovaUiAdapter } from "@/nova/plivexAdapter";

export default function NovaPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const adapter = useMemo(
    () => createPlivexNovaUiAdapter({ workspaceId: user?.workspace_id, userId: user?.id }),
    [user?.workspace_id, user?.id],
  );

  return (
    <div className="nova-page-shell">
      <NovaWorkspace
        adapter={adapter}
        onInvoiceDesk={() => navigate("/workspace/dashboard")}
        onBack={() => navigate("/workspace/dashboard")}
      />
    </div>
  );
}
