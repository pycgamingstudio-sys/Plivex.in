import test from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "./transport.js";
import { createAuthAdapter } from "./auth-adapter.js";

function makeClient({ session = { user: { id: "user-1", email: "owner@example.com", user_metadata: {} } }, profile = {}, settings = {}, functionResult = { data: {}, error: null } } = {}) {
  const calls = { updates: [], invokes: [], signIns: [], signUps: [] };
  const client = {
    auth: {
      async getSession() { return { data: { session } }; },
      async signInWithPassword(input) { calls.signIns.push(input); return { data: { session }, error: null }; },
      async signUp(input) { calls.signUps.push(input); return { data: { user: { identities: [{ id: "identity-1" }] } }, error: null }; },
      async resend() { return { error: null }; },
      async resetPasswordForEmail() { return { error: null }; },
      async updateUser(input) { calls.updates.push({ auth: input }); return { error: null }; },
      async signOut() { return { error: null }; },
      async getUser() { return { data: { user: { user_metadata: {} } }, error: null }; },
    },
    functions: {
      async invoke(name, options) { calls.invokes.push({ name, options }); return functionResult; },
    },
    from(table) {
      const query = {
        selected: null,
        patch: null,
        select(columns) { this.selected = columns; return this; },
        eq() { return this; },
        async maybeSingle() {
          return { data: table === "profiles" ? profile : settings, error: null };
        },
        update(patch) {
          calls.updates.push({ table, patch });
          return { async eq() { return { error: null }; } };
        },
      };
      return query;
    },
  };
  return { client, calls };
}

test("regional me() trusts workspace_settings, not stale profile country fields", async () => {
  const { client } = makeClient({
    profile: {
      id: "user-1",
      workspace_id: "workspace-1",
      role: "admin",
      country_code: "US",
      full_name: "Workspace Owner",
    },
    settings: {
      country_code: "IN",
      locale_code: "hi-IN",
      currency_code: "INR",
      workspace_type: "business",
      onboarding_version: 2,
      phone_number: "9999999999",
    },
  });
  const auth = createAuthAdapter({ supabase: client, getAppEdition: () => "india" });
  const user = await auth.me();
  assert.equal(user.country_code, "IN");
  assert.equal(user.locale_code, "hi-IN");
  assert.equal(user.currency_code, "INR");
  assert.equal(user.workspace_id, "workspace-1");
  assert.equal(user.role, "admin");
});

test("me() rejects a missing authenticated session", async () => {
  const { client } = makeClient({ session: null });
  const auth = createAuthAdapter({ supabase: client });
  await assert.rejects(auth.me(), (error) => error instanceof ApiError && error.status === 401);
});

test("Global me() delegates to the trusted global-auth-context endpoint", async () => {
  const { client, calls } = makeClient({ functionResult: { data: { user: { id: "user-1", workspace_id: "global-1" } }, error: null } });
  const auth = createAuthAdapter({ supabase: client, getAppEdition: () => "global" });
  const user = await auth.me();
  assert.equal(user.workspace_id, "global-1");
  assert.deepEqual(calls.invokes, [{ name: "global-auth-context", options: { body: {} } }]);
});

test("updateMe ignores client attempts to change server-controlled profile fields", async () => {
  const { client, calls } = makeClient({ profile: { workspace_id: "workspace-1" } });
  const auth = createAuthAdapter({ supabase: client, getAppEdition: () => "india" });
  await auth.updateMe({ full_name: "Updated Name", role: "owner", workspace_id: "other-workspace", trial_expires_at: "2099-01-01" });
  assert.deepEqual(calls.updates, [{ table: "profiles", patch: { full_name: "Updated Name" } }]);
});

test("Global updateMe routes profile changes through the server endpoint", async () => {
  const { client, calls } = makeClient();
  const auth = createAuthAdapter({ supabase: client, getAppEdition: () => "global" });
  await auth.updateMe({ full_name: "Global Owner", phone: "1234567890", role: "owner" });
  assert.equal(calls.invokes[0].name, "global-update-profile");
  assert.deepEqual(calls.invokes[0].options.body, { full_name: "Global Owner", phone: "1234567890" });
  assert.equal(calls.updates.length, 0);
});
