import WorkspaceDialog from "./ui/WorkspaceDialog";
import { backend as db } from '@/api/backendClient';

import { useState } from "react";
import { X, Copy, Check, LogOut, Upload } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { usePaywall } from "@/lib/paywall";
import { getRoleLabel } from "@/lib/roles";
import { WorkspaceProfile } from "./workspace/FinishSetup";
import WorkspaceActions from "@/components/WorkspaceActions";
import { getCountryByCode } from "@/global/countries/country-registry.js";

export default function AccountProfileModal({ onClose }) {
  const { user, logout, checkUserAuth } = useAuth();
  const { planName, planStartedAt, planExpiresAt, isPremium, trialStartAt, trialExpiresAt, openPaywall } = usePaywall();
  const fmtDate = (v) => { if (!v) return "—"; const d = new Date(v); return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }); };
  const planStartsAt = isPremium ? planStartedAt : trialStartAt;
  const planEndsAt = isPremium ? planExpiresAt : trialExpiresAt;
  const [name, setName] = useState(user?.full_name || "");
  const [avatar, setAvatar] = useState(user?.profilePicture || "");
  const [phone, setPhone] = useState(user?.phone || "");
  const phonePrefix = getCountryByCode(user?.country_code)?.phoneCode || "+91";
  const phoneDigits = phonePrefix === "+91" ? 10 : 15;
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [toast, setToast] = useState("");

  const notify = (m) => { setToast(m); window.setTimeout(() => setToast(""), 2000); };

  const onUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setSaving(true);
      const { file_url } = await db.integrations.Core.UploadFile({ file });
      setAvatar(file_url);
    } catch {
      notify("Upload failed");
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    try {
      setSaving(true);
      const profilePatch = { full_name: name, profilePicture: avatar };
      const digits = phone.replace(/\D/g, "");
      const normalizedPhone = phonePrefix === "+91" && digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
      if (normalizedPhone && (phonePrefix === "+91" ? !/^[6-9]\d{9}$/.test(normalizedPhone) : !/^\d{7,15}$/.test(normalizedPhone))) {
        notify(phonePrefix === "+91" ? "Enter a valid 10-digit Indian mobile number" : "Enter a valid mobile number (7 to 15 digits)");
        return;
      }
      profilePatch.phone = normalizedPhone;
      await db.auth.updateMe(profilePatch);
      if (checkUserAuth) await checkUserAuth();
      notify("Profile updated");
    } catch {
      notify("Update failed");
    } finally {
      setSaving(false);
    }
  };

  const copyId = async () => {
    if (!user?.id) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable.");
      await navigator.clipboard.writeText(user.id);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
      notify("Could not copy user ID. Select and copy it manually.");
    }
  };

  const initial = (user?.full_name || user?.email || "U").charAt(0).toUpperCase();
  // This recognition banner is intentionally restricted to Sumit’s exact account.
  const isSumitPremiumCustomer = String(user?.email || "").trim().toLowerCase() === "sumitgorai1986@gmail.com";

  return (
    <WorkspaceDialog titleId="account-title" dismiss={onClose}>
    <div className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto overscroll-contain bg-black/50 px-3 py-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <div className="my-auto max-h-[calc(100dvh-1rem)] w-full max-w-[420px] overflow-x-hidden overflow-y-auto overscroll-contain rounded-2xl border border-[#E5E7EB] bg-white shadow-xl sm:max-h-[calc(100dvh-2rem)]" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 z-10 flex items-center justify-between border-b bg-white px-4 py-3 text-slate-900 sm:px-5 sm:py-4">
          <h3 id="account-title" className="text-[15px] font-bold">Account profile</h3>
          <button onClick={onClose} className="grid size-11 place-items-center rounded-lg hover:bg-blue-50" aria-label="Close"><X className="h-4 w-4" /></button>
        </div>
        <div className="p-4 sm:p-5">
          {isSumitPremiumCustomer && (
            <div className="mb-4 flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 shadow-sm" role="status" aria-label="Premium customer recognition">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-200 text-amber-800"><span aria-hidden="true" className="text-xl">👑</span></div>
              <div className="min-w-0">
                <p className="text-[12px] font-extrabold tracking-wide text-amber-900">Proud to be a Plivex Premium Customer</p>
                <p className="mt-0.5 text-[10px] font-medium text-amber-800">Special recognition from Team Plivex</p>
              </div>
              <span className="ml-auto shrink-0 rounded-full bg-amber-200 px-2 py-1 text-[9px] font-extrabold uppercase tracking-wide text-amber-900">Pro</span>
            </div>
          )}
          <div className="flex items-center gap-4">
            <div className="relative">
              {avatar ? <img src={avatar} alt="avatar" className="h-16 w-16 rounded-full object-cover" /> : <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#1749D8] text-[20px] font-bold text-white">{initial}</div>}
              <label className="absolute -bottom-1 -right-1 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-2 border-white bg-[#1749D8] text-white shadow"><Upload className="h-3.5 w-3.5" /><input type="file" accept="image/*" className="hidden" onChange={onUpload} /></label>
            </div>
            <div className="min-w-0">
              <p className="truncate text-[15px] font-bold text-slate-900">{user?.full_name || "Plivex user"}</p>
              <p className="truncate text-[12px] text-slate-500">{user?.email}</p>
            </div>
          </div>

          <div className="mt-5 space-y-3">
            <label className="block text-[12px] font-semibold text-slate-500">Display name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" className="mt-1 w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-[13px] focus:border-[#1749D8]" /></label>
            <label className="block text-[12px] font-semibold text-slate-500">Mobile number ({phonePrefix})
              <span className="mt-1 flex overflow-hidden rounded-lg border border-[#E5E7EB] focus-within:border-[#1749D8]">
                <span className="flex items-center border-r border-[#E5E7EB] bg-slate-50 px-3 text-[13px] text-slate-500">{phonePrefix}</span>
                <input type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={phoneDigits} value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^0-9]/g, "").slice(0, phoneDigits))} placeholder={phonePrefix === "+91" ? "98765 43210" : "Mobile number"} className="min-w-0 flex-1 px-3 py-2 text-[13px] outline-none" />
              </span>
              <span className="mt-1 block text-[10px] font-normal text-slate-400">Your saved number stays unchanged unless you edit it. No SMS or OTP is sent.</span>
            </label>
            <div>
              <p className="text-[12px] font-semibold text-slate-500">Unique User ID</p>
              <div className="mt-1 flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-slate-50 px-3 py-2">
                <code className="flex-1 truncate font-mono text-[11px] text-slate-600">{user?.id || "—"}</code>
                <button onClick={copyId} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-200" aria-label="Copy user ID">{copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}</button>
              </div>
            </div>
            <div>
              <p className="text-[12px] font-semibold text-slate-500">Workspace</p>
              <div className="mt-1 flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-slate-50 px-3 py-2">
                <code className="flex-1 truncate font-mono text-[11px] text-slate-600">{user?.workspace_id || "Not linked to a workspace"}</code>
                {user?.workspace_id && <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[9px] font-bold uppercase text-emerald-700">Linked</span>}
              </div>
              <p className="mt-1 text-[10px] text-slate-400">{user?.workspace_id ? `You are part of this workspace as ${getRoleLabel(user?.role)}.` : "You are not part of a workspace yet."}</p>
            </div>
            <div>
              <p className="text-[12px] font-semibold text-slate-500">Current Plan</p>
              <div className="mt-1 rounded-lg border border-[#E5E7EB] bg-slate-50 px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[13px] font-bold text-[#1749D8]">{planName}</span>
                  <button onClick={openPaywall} className="shrink-0 rounded-lg bg-[#1749D8] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#123BB0]">{isPremium ? "Manage plan" : "Activate plan"}</button>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <div><p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Activated on</p><p className="mt-0.5 text-[11px] font-bold text-slate-700">{fmtDate(planStartsAt)}</p></div>
                  <div><p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{isPremium ? "Renews on" : "Expires on"}</p><p className="mt-0.5 text-[11px] font-bold text-slate-700">{fmtDate(planEndsAt)}</p></div>
                </div>
              </div>
            </div>
          </div>

          {toast && <p role="status" aria-live="polite" className="mt-3 text-center text-[11px] font-semibold text-[#1749D8]">{toast}</p>}

          <div className="mt-5 flex flex-col gap-2">
            <button onClick={save} aria-busy={saving} disabled={saving} className="w-full rounded-xl bg-[#1749D8] py-2.5 text-[13px] font-bold text-white hover:bg-[#123BB0] disabled:opacity-60">{saving ? "Saving…" : "Save changes"}</button>
            <button onClick={() => logout(true)} className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 py-2.5 text-[13px] font-bold text-red-600 hover:bg-red-50"><LogOut className="h-4 w-4" />Log out</button>
          </div>

          {user?.workspace_id && <WorkspaceProfile key={user.workspace_id} user={user}/>}
          <WorkspaceActions />
        </div>
      </div>
    </div>
    </WorkspaceDialog>
  );
}