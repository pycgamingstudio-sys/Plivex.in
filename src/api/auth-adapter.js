import { ApiError } from "./transport.js";

/**
 * Compatibility auth adapter for the existing Plivex API facade.
 * Regional identity is always read from canonical workspace_settings; the
 * supplied profile's legacy country fields are never treated as authoritative.
 */
export function createAuthAdapter({ supabase, getAppEdition = () => "india" }) {
  if (!supabase?.auth) throw new TypeError("createAuthAdapter requires a Supabase client.");

  const authError = (error, fallback) => {
  const msg = String(error?.message || '');
  if (/email not confirmed/i.test(msg)) return new ApiError('Please confirm your email first. Check your inbox for the confirmation link.', 400);
  if (/invalid login/i.test(msg)) return new ApiError('Invalid email or password', 400);
  return new ApiError(msg || fallback, error?.status || 400);
};

return {
  async me() {
    if (getAppEdition() === "global") {
      const { data: globalData, error: globalError } = await supabase.functions.invoke("global-auth-context", { body: {} });
      if (globalError) {
        let message = globalError.message || "Could not load your Global account.";
        try {
          const body = await globalError.context?.clone?.().json();
          if (typeof body?.error === "string") message = body.error;
        } catch { /* retain SDK message */ }
        throw new ApiError(message, globalError.status || 400, { operation: "global-auth-context" });
      }
      if (!globalData?.user?.id) throw new ApiError("Your Global account could not be loaded.", 401);
      return globalData.user;
    }
    const { data } = await supabase.auth.getSession();
    const session = data?.session;
    if (!session) throw new ApiError('Not signed in', 401);
    const uid = session.user.id;
    const { data: profile } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle();
    // For India workspaces the business profile is the authoritative regional
    // setting; user profile country fields may be stale after an approved reset.
    let workspaceSettings = null;
    if (profile?.workspace_id) {
      const { data: settingsData, error: settingsError } = await supabase.from('workspace_settings')
        .select('country_code,locale_code,currency_code,workspace_type,optional_features,phone_country_code,phone_number,onboarding_version,migration_status,legacy_review_required')
        .eq('workspace_id', profile.workspace_id).maybeSingle();
      if (settingsError) throw settingsError;
      workspaceSettings = settingsData;
    }
    // The canonical workspace settings row is the only authority for regional identity.
    // Do not fall back to user-editable metadata or legacy business/profile country fields.
    const countryCode = workspaceSettings?.country_code || undefined;
    const localeCode = workspaceSettings?.locale_code || undefined;
    return {
      id: uid,
      email: session.user.email,
      full_name: profile?.full_name || session.user.user_metadata?.full_name || '',
      role: profile?.role,
      workspace_id: profile?.workspace_id || undefined,
      country_code: countryCode,
      locale_code: localeCode,
      currency_code: workspaceSettings?.currency_code || undefined,
      workspace_type: workspaceSettings?.workspace_type || undefined,
      optional_features: workspaceSettings?.optional_features || undefined,
      onboarding_version: Number(workspaceSettings?.onboarding_version || 0),
      migration_status: workspaceSettings?.migration_status || "legacy_pending",
      legacy_review_required: Boolean(workspaceSettings?.legacy_review_required),
      user_ref: profile?.user_ref,
      trial_start_at: profile?.trial_start_at,
      trial_expires_at: profile?.trial_expires_at,
      created_date: profile?.created_at || session.user.created_at,
      profilePicture: profile?.profile_picture || '',
      phone: workspaceSettings?.phone_number || '',
    };
  },
  async loginViaEmailPassword(email, password) {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw authError(error, 'Invalid email or password');
    return data;
  },
  async register({ email, password, countryCode = "", localeCode = "", businessName = "" }) {
    const signupMetadata = {};
    if (countryCode) signupMetadata.signup_country_code = countryCode;
    if (localeCode) signupMetadata.signup_locale_code = localeCode;
    if (businessName) signupMetadata.full_name = String(businessName).trim().slice(0, 160);
    const { data, error } = await supabase.auth.signUp({
      email, password,
      options: { emailRedirectTo: `${window.location.origin}/`, data: signupMetadata },
    });
    if (error) throw authError(error, 'Registration failed');
    // Supabase hides "already registered" by returning a user with no identities.
    if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      throw new ApiError('This email is already registered. Please log in instead.', 409);
    }
    return data;
  },
  async resendConfirmation(email) {
    const { error } = await supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo: `${window.location.origin}/` } });
    if (error) throw authError(error, 'Failed to resend email');
  },
  async resetPasswordRequest(email) {
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` });
    if (error) throw authError(error, 'Could not send reset email');
  },
  async updatePassword(newPassword) {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw authError(error, 'Failed to reset password');
  },
  // Users may only change their own name and picture; role, workspace and trial dates are server-controlled.
  async updateMe(values = {}) {
    const { data } = await supabase.auth.getSession();
    const uid = data?.session?.user?.id;
    if (!uid) throw new ApiError('Not signed in', 401);
    const patch = {};
    if (values.full_name !== undefined) patch.full_name = values.full_name;
    if (values.profilePicture !== undefined) patch.profile_picture = values.profilePicture;
    if (getAppEdition() === "global") {
      const body = {};
      if (values.full_name !== undefined) body.full_name = values.full_name;
      if (values.profilePicture !== undefined) body.avatar_url = values.profilePicture;
      if (values.phone !== undefined) body.phone = values.phone;
      if (Object.keys(body).length === 0) return null;
      const { error } = await supabase.functions.invoke("global-update-profile", { body });
      if (error) throw new ApiError(error.message || "Global profile update failed", error.status || 400);
      return null;
    }
    if (Object.keys(patch).length === 0 && values.phone === undefined) return null;
    if (Object.keys(patch).length > 0) {
      const { error } = await supabase.from('profiles').update(patch).eq('id', uid);
      if (error) throw new ApiError(error.message || 'Update failed', 400);
    }
    if (values.phone !== undefined) {
      const { data: current, error: userError } = await supabase.auth.getUser();
      if (userError || !current?.user) throw new ApiError(userError?.message || 'Could not load account', 400);
      const { error: metadataError } = await supabase.auth.updateUser({
        data: { ...(current.user.user_metadata || {}), phone: values.phone || null },
      });
      if (metadataError) throw authError(metadataError, 'Could not save mobile number');
    }
    return null;
  },
  async logout(redirectUrl) {
    try { await supabase.auth.signOut(); } catch { /* ignore */ }
    window.location.href = redirectUrl || `${window.location.origin}/`;
  },
  setToken() { /* Supabase manages its own session */ },
};
}
