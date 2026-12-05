import { useEffect, useState } from "react";
import { supabase } from "@/api/backendClient";
import { ShieldCheck, Loader2, RefreshCw } from "lucide-react";

const cleanCode = (value) => String(value || "").replace(/\\D/g, "").slice(0, 6);

export default function OwnerMfaSetup({ onVerified }) {
  const [phase, setPhase] = useState("loading");
  const [factorId, setFactorId] = useState("");
  const [qrCode, setQrCode] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const prepare = async () => {
    setBusy(true);
    setError("");
    try {
      const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
      if (listError) throw listError;
      const verified = (factors?.totp || []).find((factor) => factor.status === "verified");
      if (verified) {
        setFactorId(verified.id);
        setQrCode("");
        setPhase("challenge");
      } else {
        // Remove an abandoned, unverified enrollment before issuing a fresh QR.
        const abandoned = (factors?.totp || []).find((factor) => factor.status === "unverified");
        if (abandoned) {
          const { error: cleanupError } = await supabase.auth.mfa.unenroll({ factorId: abandoned.id });
          if (cleanupError) throw cleanupError;
        }
        const { data, error: enrollError } = await supabase.auth.mfa.enroll({
          factorType: "totp",
          friendlyName: "Plivex Controls"
        });
        if (enrollError) throw enrollError;
        if (!data?.id || !data?.totp?.qr_code) throw new Error("Authenticator QR code could not be created.");
        setFactorId(data.id);
        setQrCode(data.totp.qr_code);
        setPhase("enroll");
      }
    } catch (e) {
      setError(e?.message || "MFA setup could not be loaded.");
      setPhase("error");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => { void prepare(); }, []);

  const verify = async (event) => {
    event.preventDefault();
    if (code.length !== 6 || !factorId) return;
    setBusy(true);
    setError("");
    try {
      const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
        factorId,
        code
      });
      if (verifyError) throw verifyError;
      // challengeAndVerify updates the Supabase session to AAL2.
      onVerified?.();
    } catch (e) {
      setError(e?.message || "That code could not be verified. Check your authenticator and try again.");
      setCode("");
    } finally {
      setBusy(false);
    }
  };

  return <main className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-50 text-violet-700"><ShieldCheck className="h-6 w-6"/></div>
    <h1 className="mt-4 text-center text-xl font-bold text-slate-900">Secure Plivex Controls</h1>
    <p className="mt-2 text-center text-sm leading-6 text-slate-600">Platform Owner access requires an authenticator app and a verified six-digit code. Your authenticator secret stays in your account and is never sent to Plivex support.</p>

    {phase === "loading" && <p className="mt-6 flex items-center justify-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin"/>Preparing secure verification…</p>}
    {phase === "enroll" && <div className="mt-6">
      <p className="text-sm font-semibold text-slate-800">1. Scan this QR code</p>
      <p className="mt-1 text-xs leading-5 text-slate-500">Open Google Authenticator, Microsoft Authenticator, or another TOTP authenticator and add a new account by scanning this code.</p>
      <div className="mx-auto mt-4 flex w-fit rounded-xl border bg-white p-3"><img src={qrCode} alt="Authenticator setup QR code" className="h-52 w-52" /></div>
      <p className="mt-4 text-sm font-semibold text-slate-800">2. Enter the six-digit code</p>
    </div>}
    {phase === "challenge" && <div className="mt-6 rounded-xl bg-slate-50 p-4 text-sm text-slate-700">An authenticator is already enrolled. Enter its current six-digit code to verify this session.</div>}
    {(phase === "enroll" || phase === "challenge") && <form onSubmit={verify} className="mt-4 space-y-3">
      <label htmlFor="owner-mfa-code" className="block text-sm font-medium text-slate-700">Authenticator verification code</label>
      <input id="owner-mfa-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(event) => setCode(cleanCode(event.target.value))} placeholder="000000" className="h-12 w-full rounded-xl border border-slate-300 px-4 text-center text-xl tracking-[.45em] outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100" required />
      <button type="submit" disabled={busy || code.length !== 6} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-violet-700 px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{busy ? <Loader2 className="h-4 w-4 animate-spin"/> : <ShieldCheck className="h-4 w-4"/>}Verify and open Controls</button>
    </form>}
    {phase === "error" && <button onClick={() => void prepare()} disabled={busy} className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold text-slate-700 disabled:opacity-50"><RefreshCw className="h-4 w-4"/>Retry MFA setup</button>}
    {error && <p role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    <p className="mt-5 text-center text-xs leading-5 text-slate-500">Never share your authenticator QR code or six-digit codes with anyone.</p>
  </main>;
}
