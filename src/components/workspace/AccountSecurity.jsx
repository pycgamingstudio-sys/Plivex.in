import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/api/backendClient";

const button = "min-h-11 rounded-xl border border-blue-200 px-3 font-semibold text-[#123BB0] disabled:opacity-50";

export default function AccountSecurity() {
  const [factors, setFactors] = useState(null);
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const read = useCallback(async () => {
    const { data, error: problem } = await supabase.auth.mfa.listFactors();
    if (problem) throw problem;
    setFactors(data.all.filter(factor => factor.factor_type === "totp"));
  }, []);

  useEffect(() => { read().catch(() => setError("Could not check your two-step verification settings.")); }, [read]);

  const run = async (action, confirmation) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      if (confirmation) setNotice(confirmation);
      await read();
    } catch (problem) { setError(problem.message || "Could not update your security settings."); }
    finally { setBusy(false); }
  };

  const start = () => run(async () => {
    const { data, error: problem } = await supabase.auth.mfa.enroll({ factorType: "totp" });
    if (problem) throw problem;
    setPending({ id: data.id, secret: data.totp.secret });
  });

  const verify = event => {
    event.preventDefault();
    const code = new FormData(event.currentTarget).get("code");
    return run(async () => {
      const { error: problem } = await supabase.auth.mfa.challengeAndVerify({ factorId: pending.id, code });
      if (problem) throw problem;
      setPending(null);
    }, "Authenticator code accepted.");
  };

  const remove = factorId => run(async () => {
    const { error: problem } = await supabase.auth.mfa.unenroll({ factorId });
    if (problem) throw problem;
    setPending(null);
  }, "Authenticator removed.");

  const signOutOthers = () => run(async () => {
    const { error: problem } = await supabase.auth.signOut({ scope: "others" });
    if (problem) throw problem;
  }, "Signed out other sessions.");

  return <section className="space-y-3 rounded-2xl border bg-blue-50/60 p-4">
    <h2 className="text-lg font-semibold">Account security</h2>
    {error && <p role="alert" className="text-red-800">{error}</p>}
    {notice && <p role="status" className="text-emerald-800">{notice}</p>}
    {!factors && !error && <p role="status">Checking your account…</p>}
    {factors && <p>{factors.some(factor => factor.status === "verified") ? "An authenticator is registered." : "No authenticator has been verified."}</p>}
    {factors && !pending && <div className="flex flex-wrap gap-2">
      {factors.some(factor => factor.status === "verified")
        ? factors.filter(factor => factor.status === "verified").map(factor => <button key={factor.id} className={button} type="button" disabled={busy} onClick={() => setPending({ id: factor.id })}>Verify authenticator</button>)
        : <button className={button} type="button" disabled={busy} onClick={start}>Set up authenticator</button>}
      <button className={button} type="button" disabled={busy} onClick={signOutOthers}>Sign out other sessions</button>
    </div>}
    {pending && <form className="space-y-2" onSubmit={verify}>
      {pending.secret && <p>Add this setup key to your authenticator app. <code className="break-all font-semibold">{pending.secret}</code></p>}
      <label className="block">Six-digit code
        <input name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" required className="ml-2 min-h-11 rounded-xl border px-2" />
      </label>
      <div className="flex flex-wrap gap-2">
        <button className={button} disabled={busy}>Verify code</button>
        <button className={button} disabled={busy} type="button" onClick={() => pending.secret ? remove(pending.id) : setPending(null)}>Cancel</button>
      </div>
    </form>}
  </section>;
}
