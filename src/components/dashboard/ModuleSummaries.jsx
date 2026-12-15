import { useRole } from "@/lib/roles";
import OwnerMasterControl from "./OwnerMasterControl";
import OwnerTrackingWidgets from "./OwnerTrackingWidgets";
import { useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { byModule } from "@/lib/moduleRegistry";
import OwnerBrief from "@/components/workspace/OwnerBrief";
import { AutomationCard } from "@/components/workspace/WorkspaceStage3Center";
import { ImportCard } from "@/components/workspace/imports/WorkspaceImport";
import { PayrollCard } from "@/components/workspace/WorkspaceHR";
import { CampaignCard } from "@/components/workspace/WorkspaceCampaigns";
import { ForecastCard } from "@/components/workspace/WorkspacePipelines";
import { ContractsCard } from "@/components/workspace/WorkspaceContracts";
import { SupportCard } from "@/components/workspace/WorkspaceSupport";
import { MyTasksCard } from "@/components/workspace/tasks/WorkspaceTasks";
import WorkspaceOperationalInsights from "@/components/workspace/WorkspaceOperationalInsights";

const widgets = {
  tasks: MyTasksCard,
  tickets: SupportCard,
  imports: ImportCard,
  payroll: PayrollCard,
  campaigns: CampaignCard,
  pipelines: ForecastCard,
  contracts: ContractsCard,
  brief: OwnerBrief,
  signals: WorkspaceOperationalInsights,
  automations: AutomationCard,
};

export function OptionalWidget({ id }) {
  const Widget = widgets[id];
  return Widget ? <Widget home /> : null;
}

export default function ModuleSummaries({ items, ready }) {
  const { role } = useRole();
  const { pathname } = useLocation();
  const [retry, setRetry] = useState(0);
  const id = Object.keys(widgets).find(key => byModule[key].route === pathname);
  if (!id) return null;
  const standalone = id === "brief" || id === "signals";
  if (!ready) return standalone ? <p role="status">Loading…</p> : null;
  if (!items.some(item => item.id === id && item.enabled && !item.locked))
    return standalone ? <Navigate to="/workspace/apps" replace /> : null;
  const Widget = widgets[id];
  return <div className="mb-4 min-w-0" data-module-group={byModule[id].group}>
    <Widget key={id + retry} onRetry={() => setRetry(value => value + 1)} />
    {id === "brief" && role === "admin" && <div className="mt-4 space-y-4"><OwnerMasterControl /><OwnerTrackingWidgets /></div>}
  </div>;
}
