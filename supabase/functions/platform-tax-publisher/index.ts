import { authenticateGlobal, globalCorsHeaders, globalJson, isGlobalOriginAllowed } from "../_shared/global.ts";

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (!isGlobalOriginAllowed(origin)) return globalJson({ error: "Origin not allowed" }, 403, origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: globalCorsHeaders(origin) });
  if (req.method !== "POST") return globalJson({ error: "Method not allowed" }, 405, origin);

  const auth = await authenticateGlobal(req);
  if ("error" in auth) return globalJson({ error: auth.error }, auth.status, origin);
  if (!auth.user.email || !auth.user.email_confirmed_at) {
    return globalJson({ error: "A verified account email is required." }, 403, origin);
  }
  const { data: role, error: roleError } = await auth.admin
    .schema("global").from("platform_roles")
    .select("role").eq("user_id", auth.user.id)
    .eq("role", "tax_rule_publisher").eq("is_active", true).maybeSingle();
  if (roleError) return globalJson({ error: "Platform authorization could not be checked." }, 503, origin);
  if (!role) return globalJson({ error: "Platform tax publisher permission required." }, 403, origin);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return globalJson({ error: "Invalid JSON request." }, 400, origin); }
  if (body?.action === "check_access") return globalJson({ ok: true, authorized: true }, 200, origin);
  if (!body || body.action !== "publish_all_drafts" || body.confirm !== true) {
    return globalJson({ error: "Explicit publish_all_drafts confirmation is required." }, 400, origin);
  }

  const { data: drafts, error: listError } = await auth.admin.schema("global")
    .from("tax_rule_versions").select("id").eq("status", "draft").limit(200);
  if (listError) return globalJson({ error: "Draft tax rules could not be loaded." }, 503, origin);
  const reviewer = String(auth.user.email).trim().slice(0, 120);

  const results: Array<{ id: string; ok: boolean; code?: string }> = [];
  for (const draft of drafts || []) {
    const { data, error } = await auth.admin.rpc("global_publish_tax_rule_version", {
      p_rule_id: draft.id, p_reviewer: reviewer,
    });
    results.push({ id: draft.id, ok: !error && data?.ok === true, ...(!error && data?.ok ? {} : { code: error?.code || data?.code || "PUBLISH_FAILED" }) });
  }
  const published = results.filter((item) => item.ok).length;
  return globalJson({ ok: results.length > 0 && published === results.length, attempted: results.length, published, rejected: results.length - published, results }, 200, origin);
});
