import { Link } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import WorkspaceEntityReports from "./WorkspaceEntityReports";

export default function WorkspaceEntityConsolidation() {
  const { user } = useAuth();

  return <div className="mx-auto max-w-5xl space-y-4">
    <Link className="text-sm font-semibold text-[#123BB0] underline" to="/workspace/financial-intelligence">← Financial Intelligence</Link>
    <h2 className="text-xl font-bold">Entity consolidation</h2>
    {user?.workspace_id && <WorkspaceEntityReports key={user.workspace_id} workspaceId={user.workspace_id} role={user.role} locale={user.locale_code} />}
  </div>;
}
