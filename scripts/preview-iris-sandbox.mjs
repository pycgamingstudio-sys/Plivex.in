// Operator-only smoke runner for the IRIS IRP core sandbox.
import { readFile } from "node:fs/promises";
import { createIrisSandboxClient, irisSandboxCodec } from "./iris-sandbox-client.mjs";

const [action, argument, date] = process.argv.slice(2);
try {
  const env = process.env;
  if (!env.PLIVEX_IRIS_SANDBOX_PUBLIC_KEY_FILE) throw new Error("Set the path to the IRIS core sandbox encryption public key.");
  const client = createIrisSandboxClient({
    clientId:env.PLIVEX_IRIS_SANDBOX_CLIENT_ID,clientSecret:env.PLIVEX_IRIS_SANDBOX_CLIENT_SECRET,
    gstin:env.PLIVEX_IRIS_SANDBOX_GSTIN,username:env.PLIVEX_IRIS_SANDBOX_USERNAME,password:env.PLIVEX_IRIS_SANDBOX_PASSWORD,
    codec:irisSandboxCodec(await readFile(env.PLIVEX_IRIS_SANDBOX_PUBLIC_KEY_FILE)),
  });
  if (action === "invoice" || action === "invoice-eway") {
    console.log(await client.generateInvoice(JSON.parse(await readFile(argument,"utf8")),action === "invoice-eway"));
  } else if (action === "lookup") {
    console.log(await client.lookupInvoice({number:argument,date}));
  } else {
    throw new Error("Use invoice FILE, invoice-eway FILE or lookup DOC_NUMBER DD/MM/YYYY.");
  }
} catch (error) {
  console.error(error instanceof SyntaxError ? "Invalid sandbox request or response JSON." : error.message);
  process.exitCode = 1;
}
