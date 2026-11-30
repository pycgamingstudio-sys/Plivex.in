import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const ALLOWED_ORIGINS = new Set(["https://plivex.in", "https://www.plivex.in", "https://plivex.netlify.app"]);
const isAllowedOrigin = (origin: string | null) => !origin || ALLOWED_ORIGINS.has(origin)
  || /^https:\/\/(?:[a-z0-9-]+\.)?[a-z0-9-]+\.workers\.dev$/.test(origin)
  || /^https:\/\/(?:[a-z0-9-]+\.)?[a-z0-9-]+\.pages\.dev$/.test(origin);
const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && isAllowedOrigin(origin) ? origin : "https://plivex.in",
  "Vary": "Origin",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
});
const json = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json" } });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (!isAllowedOrigin(origin)) return json({ error: "Origin not allowed" }, 403, origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, origin);

  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "Please sign in to view workspace members." }, 401, origin);
  const supabaseUrl = Deno.env.get("SUPABASE_URL"), anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !anonKey) return json({ error: "Team service is not configured." }, 503, origin);

  try {
    const body = await req.json().catch(() => ({}));
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "Invalid team page request." }, 400, origin);
    }

    const pageSize = body.limit === undefined ? 100 : body.limit;
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 200) {
      return json({ error: "Page size must be an integer between 1 and 200." }, 400, origin);
    }

    let cursorCreatedAt: string | null = null;
    let cursorId: string | null = null;
    if (body.cursor !== undefined && body.cursor !== null) {
      const cursor = body.cursor;
      if (!cursor || typeof cursor !== "object" || Array.isArray(cursor)
        || typeof cursor.createdAt !== "string" || !TIMESTAMP_RE.test(cursor.createdAt)
        || !Number.isFinite(Date.parse(cursor.createdAt))
        || typeof cursor.id !== "string" || !UUID_RE.test(cursor.id)) {
        return json({ error: "Invalid team page cursor." }, 400, origin);
      }
      // Preserve timestamp precision for the (created_at, id) keyset comparison.
      cursorCreatedAt = cursor.createdAt;
      cursorId = cursor.id;
    }

    const supabase = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return json({ error: "Your session expired. Please sign in again." }, 401, origin);

    // The database function derives workspace/owner scope from auth.uid() and
    // enforces admin membership before returning any team data.
    const { data, error } = await supabase.rpc("main_workspace_team_page", {
      p_limit: pageSize,
      p_cursor_created_at: cursorCreatedAt,
      p_cursor_id: cursorId,
    });
    if (error) {
      console.error("get-workspace-team query failed", { code: error.code, userId: user.id });
      const status = error.code === "42501" ? 403 : error.code === "22023" ? 400 : 500;
      return json({ error: status === 403 ? "Admin only" : "Could not load workspace members." }, status, origin);
    }
    if (!data || data.schemaVersion !== 2 || !Array.isArray(data.members)) {
      return json({ error: "Team service returned an invalid response." }, 502, origin);
    }
    return json(data, 200, origin);
  } catch (error) {
    console.error("get-workspace-team failed", error);
    return json({ error: "Something went wrong while loading workspace members." }, 500, origin);
  }
});
