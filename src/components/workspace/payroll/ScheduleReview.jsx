import { useEffect, useState } from "react";
import { supabase } from "@/api/backendClient";
import PaySchedules from "./PaySchedules";

export default function ScheduleReview({ workspace, currency }) {
  const [access, setAccess] = useState(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let live = true;
    setAccess(null);
    async function load() {
      const { data, error } = await supabase.rpc("workspace_monthly_pay", { w: workspace, action: "list", args: {} });
      if (live) setAccess(error ? "error" : data?.review === true);
    }
    load().catch(() => { if (live) setAccess("error"); });
    return () => { live = false; };
  }, [workspace, retry]);
  if (access === "error") return <div role="alert">Could not check payroll review access. <button className="underline" onClick={() => setRetry(n => n + 1)}>Retry</button></div>;
  if (access !== true) return null;
  return <section className="space-y-2 rounded-xl border border-blue-100 bg-blue-50/50 p-4">
    <h2 className="text-base font-bold text-slate-900">Payroll review</h2>
    <p className="text-sm text-slate-700">Check the dates and deductions before approval. Approved schedules create drafts for review. No money is sent.</p>
    <PaySchedules workspace={workspace} currency={currency} spec={{manage:false}} reviewOnly />
  </section>;
}
