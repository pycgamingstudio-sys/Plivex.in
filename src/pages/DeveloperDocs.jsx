import { Link } from "react-router-dom";

const scopes = [
  ["workspace.read", "Workspace country, currency and totals"],
  ["invoices.read", "Invoice list"],
  ["clients.read", "Customer list"],
  ["expenses.read", "Expense list"],
  ["leads.read", "Lead list"],
  ["leads.write", "Create a lead with an idempotency key"],
  ["inventory.read", "Low-stock items"],
  ["mcp.read", "Read-only MCP tools. Also needs workspace.read."],
];

const request = `POST /functions/v1/workspace-platform
apikey: <Supabase publishable key>
x-plivex-key: <Plivex API key>
x-plivex-api-version: v1
Content-Type: application/json

{"action":"invoices.list","limit":50}`;

const card = "space-y-3 rounded-2xl border border-blue-100 bg-white p-4 shadow-sm sm:p-6";
const code = "overflow-x-auto rounded-xl border border-blue-100 bg-white p-3 text-xs leading-relaxed";

export default function DeveloperDocs() {
  return <div className="mx-auto max-w-4xl space-y-4 text-sm leading-relaxed">
    <section className={card}>
      <h2 className="text-xl font-bold text-[#123BB0]">Public API v1</h2>
      <p>Send JSON requests from your server to the workspace-platform function on your Supabase project. The API key selects the workspace and limits what the caller can do.</p>
      <pre className={code}>{request}</pre>
      <p>Replace both placeholders on your server. Keep the Plivex API key in a server-side secret store.</p>
      <p>Lists return up to 100 records. When <code>has_more</code> is true, pass <code>next_cursor</code> as <code>cursor</code> in the next request. If you receive HTTP 429, wait before retrying. Each key allows up to 60 requests per minute.</p>
    </section>
    <section className={card}>
      <h2 className="text-lg font-semibold">Permissions</h2>
      <dl className="grid gap-2 sm:grid-cols-2">{scopes.map(([scope, label]) =>
        <div className="rounded-xl bg-white/80 p-3" key={scope}><dt className="font-mono text-[#123BB0]">{scope}</dt><dd>{label}</dd></div>)}</dl>
      <p>For <code>leads.create</code>, send the lead name and contact details with an <code>Idempotency-Key</code> header. Use the same key when retrying the same submission.</p>
    </section>
    <section className={card}>
      <h2 className="text-lg font-semibold">Rotate an API key</h2>
      <ol className="list-decimal space-y-1 pl-5">
        <li>Select Rotate next to an active key. The replacement keeps the same permissions.</li>
        <li>Copy the secret into your server configuration and verify a request.</li>
        <li>Revoke the original key after the replacement works. It expires within 24 hours of rotation.</li>
      </ol>
      <Link className="font-semibold text-[#123BB0] underline" to="/platform/integrations/public-api">Manage API keys</Link>
    </section>
    <section className={card}>
      <h2 className="text-lg font-semibold">Inbound webhooks</h2>
      <p>Register a Shopify or custom webhook in the Integration registry. Custom senders sign the exact request body using HMAC-SHA256 over <code>timestamp.eventId.rawBody</code>.</p>
      <pre className={code}>{`x-plivex-timestamp: <unix seconds>
x-plivex-event-id: <stable event ID>
x-plivex-event-type: <subscribed event type>
x-plivex-signature: sha256=<hex digest>`}</pre>
      <p>Use a stable event ID across retries and generate a fresh timestamp and signature. The registry shows delivery attempts and failed events.</p>
      <Link className="font-semibold text-[#123BB0] underline" to="/platform/integrations/integration-registry">Open Integration registry</Link>
    </section>
  </div>;
}
