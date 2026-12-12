import { Link, NavLink } from "react-router-dom";
import { useRole } from "@/lib/roles";
import HomeGate from "@/components/HomeGate";
import "./workspace-section.css";

const links = {
  crm: [
    ["/workspace/crm", "CRM"],
    ["/workspace/pipelines", "Pipelines"],
    ["/workspace/campaigns", "Campaigns"],
    ["/workspace/support", "Support"],
  ],
  sales: [["/workspace/sales", "Sales"], ["/workspace/contracts", "Contracts"]],
};

const parents = {
  "HR & Payroll": ["/team-management", "Team"],
  "Data Import": ["/settings", "Settings"],
  "Financial Intelligence": ["/platform/finance", "Finance & tax"],
  "Developer Docs": ["/platform/integrations", "Connected apps"],
};

export default function WorkspaceSection({ title, tab, children }) {
  const { canAccessRoute } = useRole();
  const parent = parents[title];
  return <HomeGate initialTab={tab || "dashboard"} workspaceTitle={title} menuSection={tab === "sales" ? "sales" : "more"}
    workspacePage={<div className="plivex-workspace-section">
      {links[tab] && <nav aria-label={tab === "crm" ? "CRM sections" : "Sales sections"} className="workspace-section-links">
        {links[tab].filter(([path]) => ["/workspace/sales", "/workspace/crm"].includes(path) || canAccessRoute(path)).map(([path, label]) => <NavLink end key={path} to={path}>{label}</NavLink>)}
      </nav>}
      {parent && <div className="workspace-section-links"><Link to={parent[0]}>← {parent[1]}</Link></div>}
      {children}
    </div>} />;
}
