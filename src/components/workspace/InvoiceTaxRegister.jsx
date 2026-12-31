import { useState } from "react";
import { supabase } from "@/api/backendClient";

function cell(value) {
  const text = String(value ?? "");
  const safe = /^[\s\uFEFF]*[=+@-]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export default function InvoiceTaxRegister({ workspaceId, country }) {
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  async function download() {
    if (!workspaceId || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const lines = ["Invoice,Issue date,Currency,Recorded tax,Invoice total,Status"];
      let offset = 0;
      let total;
      const seen = new Set();
      do {
        const {data,error,count} = await supabase.from("invoices")
          .select("id,number,issue_date,currency,tax_value,total,status,is_draft",{count:"exact"})
          .eq("workspace_id",workspaceId).order("issue_date").order("id").range(offset,offset+499);
        if(error || !Array.isArray(data) || count == null || (offset && count !== total) || (!data.length && offset<count)) throw new Error();
        total = count;
        for(const row of data) {
          if(seen.has(row.id)) throw new Error();
          seen.add(row.id);
          if(row.is_draft || /^(draft|pending_approval|awaiting_approval|rejected)$/i.test(String(row.status).trim())) continue;
          if(!/^[A-Z]{3}$/.test(row.currency || "") || row.total == null || row.tax_value == null) {
            setMessage("An invoice is missing its currency, total or recorded tax. Review your invoices before exporting.");
            return;
          }
          lines.push([row.number,row.issue_date,row.currency,row.tax_value,row.total,row.status].map(cell).join(","));
        }
        offset += data.length;
      } while(offset<total);
      if(lines.length===1) { setMessage("No issued invoices to export."); return; }
      const link = document.createElement("a");
      const url = URL.createObjectURL(new Blob(["\uFEFF",lines.join("\r\n")],{type:"text/csv;charset=utf-8"}));
      link.href=url;
      link.download="Plivex-"+country+"-invoice-tax.csv";
      document.body.appendChild(link);
      try { link.click(); } finally { link.remove(); setTimeout(()=>URL.revokeObjectURL(url),30000); }
      setMessage("Prepared "+(lines.length-1)+" invoice rows.");
    } catch {
      setMessage("Could not prepare the complete register. Refresh the page and try again.");
    } finally { setBusy(false); }
  }
  return <section className="space-y-3 rounded-xl border bg-card p-5">
    <h2 className="text-base font-semibold">Invoice tax register</h2>
    <p className="text-sm text-muted-foreground">All issued invoices in this workspace, with recorded tax, original currency and status. Review cancellations and credit notes separately before filing.</p>
    <button type="button" className="min-h-11 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
      disabled={busy || !workspaceId} onClick={download}>{busy ? "Preparing CSV…" : "Export invoice tax CSV"}</button>
    <p role="status" className="text-sm">{message}</p>
  </section>;
}
