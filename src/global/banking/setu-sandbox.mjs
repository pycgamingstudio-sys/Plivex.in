import { parseBankStatementImport } from "./statement-import.js";
import { isValidIsoDate } from "../date-validation.js";

const SETU_SANDBOX = "https://fiu-sandbox.setu.co";
const resourceId = (value) => {
  if (!/^[a-f0-9-]{36}$/i.test(value ?? "")) throw new Error("Use a Setu sandbox consent or session ID.");
  return value;
};
const csvCell = (value) => '"' + String(value ?? "").replaceAll('"', '""') + '"';

function parseAccount(account) {
  const data = account.data?.account;
  if (!data || data.type !== "deposit" || (data.summary?.currency && data.summary.currency !== "INR")) {
    throw new Error("Expected a sandbox INR deposit account.");
  }
  const transactions = data.transactions?.transaction ?? [];
  if (!Array.isArray(transactions) || transactions.length > 5000) {
    throw new Error("Setu sandbox transaction list is invalid or too large.");
  }
  const rows = transactions.map(tx => [
    String(tx?.transactionTimestamp ?? "").slice(0, 10),
    tx?.narration || tx?.mode || "Bank transaction",
    tx?.amount,
    ["DEBIT", "CREDIT"].includes(tx?.type) ? tx.type : "unsupported",
    tx?.reference || tx?.txnId,
  ].map(csvCell).join(","));
  return rows.length
    ? parseBankStatementImport(["Date,Description,Amount,Direction,Reference", ...rows].join("\n"))
    : { rows: [], errors: [], totalRows: 0, summary: { accepted: 0, duplicate: 0, rejected: 0, reviewRequired: 0 } };
}

export function previewSetuSandboxSession(session) {
  if (session?.status !== "COMPLETED") return { status: session?.status ?? "UNKNOWN", accounts: [] };
  if (!Array.isArray(session.fips) || session.fips.length === 0) {
    throw new Error("Setu sandbox returned a completed session without accounts.");
  }
  const accounts = session.fips.flatMap(fip => {
    if (!Array.isArray(fip.accounts)) throw new Error("Setu sandbox returned invalid account details.");
    return fip.accounts.map(parseAccount);
  });
  if (!accounts.length) throw new Error("Setu sandbox returned a completed session without accounts.");
  return { status: session.status, accounts };
}

export function createSetuSandboxClient({ clientId, clientSecret, productId, fetcher = fetch }) {
  if (!clientId || !clientSecret || !productId) throw new Error("Setu sandbox developer credentials are required.");
  const headers = { "content-type": "application/json", "x-client-id": clientId, "x-client-secret": clientSecret, "x-product-instance-id": productId };

  async function request(path, body) {
    const response = await fetcher(SETU_SANDBOX + "/v2" + path, {
      method: body ? "POST" : "GET", headers, redirect: "error", signal: AbortSignal.timeout(15_000),
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) throw new Error("Setu sandbox request failed (HTTP " + response.status + ").");
    return response.json();
  }
  function dataRange(from, to) {
    if (!isValidIsoDate(from) || !isValidIsoDate(to) || from > to) throw new Error("Select a valid sandbox date range.");
    return { from: from + "T00:00:00.000Z", to: to + "T23:59:59.999Z" };
  }

  return {
    async createConsent({ vua, from, to }) {
      if (!/^\d{10}@[a-z0-9-]+$/i.test(vua ?? "")) throw new Error("Use the VUA supplied for your Setu sandbox test account.");
      const consent = await request("/consents", { vua, dataRange: dataRange(from, to) });
      const url = new URL(consent.url);
      if (url.origin !== SETU_SANDBOX) throw new Error("Setu returned a non-sandbox consent URL.");
      return { id: resourceId(consent.id), status: consent.status, url: url.href };
    },
    async createSession({ consentId, from, to }) {
      const id = resourceId(consentId);
      const consent = await request("/consents/" + id);
      if (consent.status !== "ACTIVE") return { status: consent.status, id: null };
      const session = await request("/sessions", { consentId: id, dataRange: dataRange(from, to), format: "json" });
      return { status: session.status, id: resourceId(session.id) };
    },
    async previewSession(sessionId) {
      return previewSetuSandboxSession(await request("/sessions/" + resourceId(sessionId)));
    },
  };
}
