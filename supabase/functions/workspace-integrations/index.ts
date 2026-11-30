import { authenticateGlobal, globalCorsHeaders, globalJson, isGlobalOriginAllowed } from "../_shared/global.ts";
import { testIntegrationProvider, validateIntegrationCredentials, TESTABLE_INTEGRATION_PROVIDERS } from "../_shared/integration-provider-checks.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LABELS: Record<string,string> = {
  brevo:"Brevo", resend:"Resend", shopify:"Shopify", stripe:"Stripe", paddle:"Paddle",
};
const MAX_BODY_BYTES = 24 * 1024;
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);

type WorkspaceContext = { workspaceId: string; role: string } | { error: string; status: number };
type CredentialValidation = { ok: true; credentials: Record<string,string> } | { ok: false; code: string };
type ProviderTestResult = { ok: true; accountLabel: string; safeMetadata: Record<string,unknown> } | { ok: false; errorCode: string };

async function resolveWorkspace(auth: { user:any; admin:any }): Promise<WorkspaceContext> {
  const { data, error } = await auth.admin.rpc("global_get_auth_context", { p_user_id: auth.user.id });
  if (error || !data?.membership?.workspace_id || !UUID.test(String(data.membership.workspace_id))) {
    return { error: "An active Main Workspace membership is required.", status: 403 };
  }
  if (data.membership.status !== "active") return { error: "Your Main Workspace membership is not active.", status: 403 };
  return { workspaceId: data.membership.workspace_id, role: data.membership.role };
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (!isGlobalOriginAllowed(origin)) return globalJson({ ok:false, error:"Origin not allowed" },403,origin);
  if (req.method === "OPTIONS") return new Response("ok",{headers:globalCorsHeaders(origin)});
  if (req.method !== "POST") return globalJson({ok:false,error:"Method not allowed"},405,origin);

  const auth = await authenticateGlobal(req);
  if ("error" in auth) return globalJson({ok:false,error:auth.error},auth.status,origin);

  try {
    const declaredLength = Number(req.headers.get("content-length") || 0);
    if (declaredLength > MAX_BODY_BYTES) return globalJson({ok:false,error:"Request is too large."},413,origin);
    const raw = await req.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return globalJson({ok:false,error:"Request is too large."},413,origin);
    let body: Record<string,unknown>;
    try { body = JSON.parse(raw); } catch { return globalJson({ok:false,error:"Invalid JSON request."},400,origin); }
    if (!isObject(body) || typeof body.action !== "string") return globalJson({ok:false,error:"Invalid request body."},400,origin);

    const context = await resolveWorkspace(auth);
    if ("error" in context) return globalJson({ok:false,error:context.error},context.status,origin);
    const workspaceId = context.workspaceId;
    const requireOwner = () => context.role === "owner";

    if (body.action === "list") {
      const { data, error } = await auth.admin.rpc("global_list_integration_connections", {
        p_user_id: auth.user.id, p_workspace_id: workspaceId,
      });
      if (error) {
        console.error("Integration list failed:",error.code || "RPC_ERROR");
        return globalJson({ok:false,error:"Integration status could not be loaded."},503,origin);
      }
      return globalJson({ok:true,integrations:Array.isArray(data)?data:[]},200,origin);
    }

    if (!requireOwner()) return globalJson({ok:false,error:"Only the Main Workspace owner can change integrations."},403,origin);

    if (body.action === "save_credentials") {
      const providerKey = String(body.providerKey || "");
      const checked = validateIntegrationCredentials(providerKey,body.credentials) as CredentialValidation;
      if (!checked.ok) return globalJson({ok:false,error:checked.code},400,origin);
      const accountLabel = providerKey === "shopify"
        ? checked.credentials.shop_domain
        : LABELS[providerKey] + " account";
      const safeMetadata = providerKey === "shopify" ? { shop_domain: checked.credentials.shop_domain } : {};
      const { data, error } = await auth.admin.rpc("global_save_integration_credentials",{
        p_user_id:auth.user.id,
        p_workspace_id:workspaceId,
        p_provider_key:providerKey,
        p_credentials:JSON.stringify(checked.credentials),
        p_account_label:accountLabel,
        p_safe_metadata:safeMetadata,
      });
      if (error || !data?.ok) {
        console.error("Integration credential save failed:",error?.code || "RPC_ERROR");
        return globalJson({ok:false,error:"Credentials could not be stored securely. No connection was activated."},503,origin);
      }
      return globalJson({ok:true,status:"pending",providerKey},200,origin);
    }

    if (body.action === "test_connection") {
      const providerKey = String(body.providerKey || "");
      if (!Object.hasOwn(TESTABLE_INTEGRATION_PROVIDERS,providerKey)) return globalJson({ok:false,error:"PROVIDER_TEST_NOT_AVAILABLE"},400,origin);
      const { data: stored, error: secretError } = await auth.admin.rpc("global_get_integration_credentials",{
        p_workspace_id:workspaceId,p_provider_key:providerKey,
      });
      if (secretError || typeof stored !== "string") return globalJson({ok:false,error:"INTEGRATION_CREDENTIALS_NOT_FOUND"},404,origin);
      let credentials: unknown;
      try { credentials = JSON.parse(stored); } catch { return globalJson({ok:false,error:"STORED_CREDENTIALS_INVALID"},500,origin); }
      const checked = await testIntegrationProvider(providerKey,credentials as Record<string,string>) as ProviderTestResult;
      const { error: recordError } = await auth.admin.rpc("global_record_integration_test",{
        p_workspace_id:workspaceId,
        p_provider_key:providerKey,
        p_ok:checked.ok,
        p_account_label:checked.ok ? checked.accountLabel : null,
        p_error_code:checked.ok ? null : checked.errorCode,
        p_safe_metadata:checked.ok ? checked.safeMetadata : {},
      });
      if (recordError) {
        console.error("Integration health update failed:",recordError.code || "RPC_ERROR");
        return globalJson({ok:false,error:"Provider test finished but its status could not be saved. Refresh and retry."},503,origin);
      }
      if (!checked.ok) return globalJson({ok:false,error:checked.errorCode,status:"error"},200,origin);
      return globalJson({ok:true,status:"connected",accountLabel:checked.accountLabel},200,origin);
    }

    if (body.action === "disconnect") {
      const providerKey = String(body.providerKey || "");
      if (!Object.hasOwn(TESTABLE_INTEGRATION_PROVIDERS,providerKey)) return globalJson({ok:false,error:"PROVIDER_NOT_SUPPORTED"},400,origin);
      const { data, error } = await auth.admin.rpc("global_disconnect_integration",{
        p_user_id:auth.user.id,p_workspace_id:workspaceId,p_provider_key:providerKey,
      });
      if (error || data !== true) return globalJson({ok:false,error:"INTEGRATION_DISCONNECT_FAILED"},503,origin);
      return globalJson({ok:true,status:"disabled"},200,origin);
    }

    return globalJson({ok:false,error:"Unsupported integration action."},400,origin);
  } catch (error) {
    console.error("Workspace integrations request failed:",error instanceof Error?error.message:"UNKNOWN");
    return globalJson({ok:false,error:"The integration request could not be completed."},500,origin);
  }
});
