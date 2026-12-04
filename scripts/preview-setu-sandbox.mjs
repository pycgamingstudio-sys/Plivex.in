// Operator-only sandbox workflow. Prints counts and status without persisting transactions.
import { createSetuSandboxClient } from "../src/global/banking/setu-sandbox.mjs";

const [action, identifier, from, to] = process.argv.slice(2);
try {
  const client = createSetuSandboxClient({
    clientId: process.env.PLIVEX_SETU_SANDBOX_CLIENT_ID,
    clientSecret: process.env.PLIVEX_SETU_SANDBOX_CLIENT_SECRET,
    productId: process.env.PLIVEX_SETU_SANDBOX_PRODUCT_ID,
  });
  if (action === "consent") {
    console.log(await client.createConsent({ vua: process.env.PLIVEX_SETU_SANDBOX_VUA, from: identifier, to: from }));
  } else if (action === "session") {
    console.log(await client.createSession({ consentId: identifier, from, to }));
  } else if (action === "preview") {
    const result = await client.previewSession(identifier);
    console.log({ status: result.status, accounts: result.accounts.map(account => ({
      rows: account.rows.length, rejected: account.errors.length,
    })) });
  } else {
    throw new Error("Use consent FROM TO, session CONSENT_ID FROM TO, or preview SESSION_ID.");
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
