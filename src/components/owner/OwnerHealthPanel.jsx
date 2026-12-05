import { useState } from 'react';
import { Activity, ShieldCheck, FileCheck, Globe, AlertTriangle } from 'lucide-react';

export default function OwnerHealthPanel() {
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  async function loadReport(event) {
    setError('');
    setReport(null);
    try {
      const file = event.target.files?.[0];
      if (!file) return;
      if (file.size > 1000000) throw new Error('Report exceeds size limit');
      const data = JSON.parse(await file.text());
      if (data.scope !== 'public HTTP availability only' || !Array.isArray(data.results) || !Number.isFinite(Date.parse(data.checkedAt)) || !data.results.every(r => typeof r.path === 'string' && ['passed','failed'].includes(r.status) && Number.isFinite(r.durationMs))) throw new Error('Invalid health report');
      setReport(data);
    } catch (e) { setError(e.message); }
  }
  const passed = report?.results.filter(r => r.status === 'passed').length;
  return <main className="min-h-screen bg-slate-50 p-4 text-slate-900 md:p-8">
    <header className="rounded-3xl bg-gradient-to-r from-indigo-950 to-violet-800 p-6 text-white">
      <p className="text-sm font-semibold text-violet-200">PLIVEX / COMPANY OPERATIONS</p>
      <h1 className="mt-2 text-3xl font-bold">Command Center</h1>
      <p className="mt-2 text-violet-100">Evidence-based system health</p>
    </header>
    <section className="my-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {[[Activity,'HTTP checks',report?.results.length,'text-indigo-600'],[FileCheck,'Passed',passed,'text-emerald-600'],[AlertTriangle,'Failed',report ? report.results.length-passed : null,'text-rose-600'],[ShieldCheck,'Security','Not verified','text-amber-600']].map(([Icon,label,value,color]) => <article key={label} className="rounded-2xl border bg-white p-5 shadow-sm"><Icon className={color}/><p className="mt-3 text-sm text-slate-500">{label}</p><p className="mt-1 text-xl font-bold">{value ?? 'Unknown'}</p></article>)}
    </section>
    <section className="rounded-2xl border bg-white p-5">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><Globe className="text-blue-600"/> Public availability</h2>
      <label className="mt-4 block text-sm">Import GitHub scanner JSON report<input type="file" accept=".json,application/json" onChange={loadReport} className="mt-2 block w-full text-sm"/></label>
      {error && <p role="alert" className="mt-3 text-red-700">{error}</p>}
      {!report && <p className="mt-4 text-slate-500">No evidence loaded. Live monitoring is not connected.</p>}
      {report && <><p className="my-4 text-sm text-slate-500">Imported, not independently authenticated · {report.checkedAt}</p><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th>Route</th><th>Status</th><th>Latency</th></tr></thead><tbody>{report.results.map((r,i)=><tr key={i} className="border-t"><td className="py-3">{r.path}</td><td className={r.status==='passed'?'text-emerald-700':'text-red-700'}>{r.status}</td><td>{r.durationMs} ms</td></tr>)}</tbody></table></div></>}
      <p className="mt-5 text-sm text-amber-700">HTTP availability does not verify rendering, buttons, invoices, payments or tenant isolation.</p>
    </section>
  </main>;
}
