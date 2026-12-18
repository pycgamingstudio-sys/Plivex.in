import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/api/backendClient";
import { Copy, KeyRound, RefreshCw, ShieldCheck } from "lucide-react";

const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm";
const primary = "rounded-lg bg-blue-700 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50";
const secondary = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50";

export default function WorkspaceInventoryApiAccess({ user }) {
  const workspaceId = user?.workspace_id;
  const [keys, setKeys] = useState([]);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState(["inventory:read"]);
  const [expires, setExpires] = useState("");
  const [oneTimeKey, setOneTimeKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    if (!workspaceId) return;
    const { data, error } = await supabase.rpc("main_workspace_list_inventory_api_keys", { p_workspace_id: workspaceId });
    if (error) throw error;
    if (data?.ok !== true) throw new Error(data?.reason || "API key register unavailable.");
    setKeys(data.keys || []);
  }, [workspaceId]);

  useEffect(() => { load().catch((e) => setError(e.message || "Could not load API keys.")); }, [load]);

  const createKey = async (event) => {
    event.preventDefault();
    setBusy(true); setError(""); setNotice(""); setOneTimeKey("");
    try {
      if (name.trim().length < 2 || !scopes.length) throw new Error("Enter a key name and choose at least one scope.");
      const { data, error } = await supabase.rpc("main_workspace_create_inventory_api_key", {
        p_workspace_id: workspaceId, p_name: name.trim(), p_scopes: scopes,
        p_expires_at: expires ? new Date(expires + "T23:59:59").toISOString() : null,
      });
      if (error) throw error;
      if (data?.ok !== true || !data.api_key) throw new Error(data?.reason || "API key could not be created.");
      setOneTimeKey(data.api_key);
      setName(""); setExpires(""); setScopes(["inventory:read"]);
      setNotice("API key created. Copy it now; the full token will not be shown again.");
      await load();
    } catch (e) { setError(e.message || "API key creation failed."); }
    finally { setBusy(false); }
  };

  const revoke = async (item) => {
    setBusy(true); setError(""); setNotice("");
    try {
      const { data, error } = await supabase.rpc("main_workspace_revoke_inventory_api_key", {
        p_workspace_id: workspaceId, p_key_id: item.id,
      });
      if (error) throw error;
      if (data?.ok !== true) throw new Error(data?.reason || "API key could not be revoked.");
      setNotice("API key revoked.");
      await load();
    } catch (e) { setError(e.message || "API key revocation failed."); }
    finally { setBusy(false); }
  };

  if (user?.role !== "admin") return null;
  const base = String(import.meta.env.VITE_SUPABASE_URL || "").replace(/\/$/, "") + "/functions/v1/inventory-api-v1";

  return <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2"><KeyRound className="h-5 w-5 text-blue-700"/><div><h4 className="text-sm font-bold text-slate-900">External inventory API v1</h4><p className="text-xs text-slate-500">Scoped, read-only access for approved ERP, POS and commerce integrations.</p></div></div><button type="button" className={secondary} disabled={busy} onClick={() => load().catch((e) => setError(e.message))}><RefreshCw className="mr-1 inline h-3.5 w-3.5"/>Refresh</button></div>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">{notice}</p>}
    {oneTimeKey && <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3"><p className="text-xs font-bold text-amber-900">Copy this key now — it is shown only once.</p><code className="block break-all text-xs text-slate-800">{oneTimeKey}</code><button type="button" className={primary} onClick={() => navigator.clipboard.writeText(oneTimeKey)}><Copy className="mr-1 inline h-3.5 w-3.5"/>Copy API key</button></div>}
    <form onSubmit={createKey} className="grid gap-3 rounded-lg border border-slate-100 p-3 sm:grid-cols-2">
      <input required minLength={2} maxLength={100} className={field} placeholder="Integration name (e.g. Warehouse ERP)" value={name} onChange={(e) => setName(e.target.value)}/>
      <input type="date" className={field} min={new Date().toISOString().slice(0,10)} value={expires} onChange={(e) => setExpires(e.target.value)} aria-label="Optional API key expiry"/>
      <div className="flex flex-wrap gap-3 text-xs sm:col-span-2">
        {["inventory:read","procurement:read"].map((scope) => <label key={scope} className="inline-flex items-center gap-2"><input type="checkbox" checked={scopes.includes(scope)} onChange={(e) => setScopes((current) => e.target.checked ? [...current,scope] : current.filter((value) => value !== scope))}/>{scope}</label>)}
      </div>
      <button className={primary+" sm:col-span-2"} disabled={busy}>Create API key</button>
    </form>
    <div className="rounded-lg border border-slate-100">
      <div className="border-b border-slate-100 px-3 py-2"><p className="text-xs font-bold text-slate-800">API keys ({keys.length})</p></div>
      {!keys.length ? <p className="p-3 text-xs text-slate-500">No API keys created.</p> : <div className="divide-y divide-slate-100">{keys.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 p-3"><div><p className="text-xs font-semibold text-slate-900">{item.name}</p><p className="mt-1 text-[10px] text-slate-500">{(item.scopes || []).join(" · ")} · Created {new Date(item.created_at).toLocaleDateString()} · {item.expires_at ? "Expires "+new Date(item.expires_at).toLocaleDateString() : "No expiry"}</p></div>{item.revoked_at ? <span className="text-[10px] font-bold text-rose-700">Revoked</span> : <button type="button" className={secondary} disabled={busy} onClick={() => revoke(item)}>Revoke</button>}</div>)}</div>}
    </div>
    <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600"><div className="mb-1 flex items-center gap-2 font-semibold text-slate-800"><ShieldCheck className="h-4 w-4"/>API endpoints</div><p className="break-all font-mono">{base}/v1/inventory/stock</p><p className="break-all font-mono">{base}/v1/procurement/purchase-orders</p><p className="mt-2">Send the key in the <code>x-plivex-api-key</code> header. Read-only scopes, workspace isolation, cursor pagination (up to 200 rows/page) and 120 requests/minute per key are enforced.</p></div>
  </section>;
}
