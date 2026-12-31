import { backend as db, APP_EDITION, supabase } from '@/api/backendClient';

import React, { useState } from "react";
import { Link, useLocation } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LogIn, Mail, Lock, Loader2, Ticket } from "lucide-react";
import AuthLayout from "@/components/AuthLayout";
import GoogleSignInButton from "@/components/auth/GoogleSignInButton";
import { safeReturnTo } from "@/lib/authReturnTo";
import { getPendingInviteCode, rememberPendingInviteCode, clearPendingInviteCode, authPageLink } from "@/components/auth/workspaceInvite";

export default function Login() {
  const { state } = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [inviteCode, setInviteCode] = useState(getPendingInviteCode);
  // Post-login destination (e.g. the MCP OAuth consent page sends users here
  // with returnTo so the grant flow can resume). Same-origin paths only.
  const returnTo = safeReturnTo();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const code = getPendingInviteCode(inviteCode);
      if (APP_EDITION === "global" && code) throw new Error("Global workspace invitations are not available yet. Sign in without an invite link.");
      await db.auth.loginViaEmailPassword(email, password);
      if (code) {
        rememberPendingInviteCode(code);
        const response = await db.functions.invoke("verifyInviteCode", { code, email });
        if (!response.data?.ok) throw new Error(response.data?.error || "Your workspace invite could not be applied.");
        clearPendingInviteCode();
      }
      window.location.href = returnTo;
    } catch (err) {
      setError(err.message || "Invalid email or password");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      icon={LogIn}
      title="Sign in to continue Plivex"
      subtitle="Log in to your account"
      footer={
        <>
          Don't have an account?{" "}
          <Link
            to={authPageLink("/register", returnTo, getPendingInviteCode(inviteCode))}
            className="text-primary font-medium hover:underline"
          >
            Create one
          </Link>
        </>
      }
    >
      {state?.restartSignIn === true && (
        <p role="alert" className="mb-4 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm leading-5 text-blue-950">
          This sign-in request expired or is no longer valid. Start again below and finish verification in the same browser.
        </p>
      )}
      <GoogleSignInButton inviteCode={inviteCode} returnTo={returnTo} onError={setError} disabled={loading || (APP_EDITION === "global" && Boolean(getPendingInviteCode(inviteCode)))} className="mb-6" />

      {error && (
        <div className="mb-4 p-3 rounded-lg bg-destructive/10 text-destructive text-sm">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <div className="relative">
            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
            <Input
              id="email"
              type="email"
              autoComplete="email"
              autoFocus
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="pl-10 h-12"
              required
            />
          </div>
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Password</Label>
            <Link to="/forgot-password" className="text-xs text-primary hover:underline">
              Forgot password?
            </Link>
          </div>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="pl-10 h-12"
              required
            />
          </div>
        </div>
        {APP_EDITION !== "global" && (
        <div className="space-y-2">
          <Label htmlFor="inviteCode">Have a Workspace Invite Code? <span className="text-muted-foreground font-normal">(optional)</span></Label>
          <div className="relative">
            <Ticket className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
            <Input id="inviteCode" type="text" placeholder="e.g. AB3X9K" value={inviteCode} onChange={(e) => setInviteCode(e.target.value.toUpperCase())} className="pl-10 h-12" />
          </div>
        </div>
        )}
        <Button type="submit" className="w-full h-12 font-medium" disabled={loading}>
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              Logging in...
            </>
          ) : (
            "Log in"
          )}
        </Button>
      </form>
      {import.meta.env.VITE_WORKSPACE_SSO_ENABLED === "true" && !getPendingInviteCode(inviteCode) && (
        <CompanySignIn returnTo={returnTo} />
      )}
    </AuthLayout>
  );
}
function CompanySignIn({ returnTo }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const start = async event => {
    event.preventDefault();
    const email = new FormData(event.currentTarget).get("companyEmail").trim();
    const domain = email.slice(email.lastIndexOf("@") + 1).toLowerCase();
    setBusy(true);
    setError("");
    try {
      const { data, error: problem } = await supabase.auth.signInWithSSO({
        domain,
        options: { redirectTo: new URL(returnTo, window.location.origin).href, skipBrowserRedirect: true },
      });
      if (problem || !data?.url) throw new Error("Company sign-in is unavailable for this domain.");
      window.location.assign(data.url);
    } catch {
      setError("Company sign-in is unavailable for this domain. Check with your workspace administrator.");
      setBusy(false);
    }
  };

  return <details className="mt-5 space-y-3 rounded-xl border p-3">
    <summary className="cursor-pointer font-semibold text-[#123BB0]">Sign in with your company</summary>
    <form className="space-y-2" onSubmit={start}>
      <Label htmlFor="companyEmail">Company email</Label>
      <Input id="companyEmail" name="companyEmail" type="email" autoComplete="email" required />
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      <Button type="submit" className="min-h-11 w-full rounded-xl bg-[#123BB0]" disabled={busy}>{busy ? "Connecting…" : "Continue with company sign-in"}</Button>
    </form>
  </details>;
}
