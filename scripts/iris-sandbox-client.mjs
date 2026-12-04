import { constants, createCipheriv, createDecipheriv, publicEncrypt, randomBytes } from "node:crypto";

const sandbox = "https://api.sandbox.core.irisirp.com";
const documentPath = "/eicore/v1.03/Invoice";

function aes(key, input, decrypt = false) {
  const cipher = decrypt ? createDecipheriv("aes-256-ecb", key, null) : createCipheriv("aes-256-ecb", key, null);
  return Buffer.concat([cipher.update(input), cipher.final()]);
}

export function irisSandboxCodec(publicKey) {
  return {
    sealAuth(credentials) {
      return publicEncrypt({key:publicKey,padding:constants.RSA_PKCS1_PADDING},
        Buffer.from(Buffer.from(JSON.stringify(credentials)).toString("base64"))).toString("base64");
    },
    sessionKey(data, appKey) {
      const key = aes(appKey, Buffer.from(data, "base64"), true);
      if (key.length !== 32) throw new Error("IRIS sandbox returned an invalid session key.");
      return key;
    },
    seal(payload, key) {
      return aes(key, Buffer.from(JSON.stringify(payload))).toString("base64");
    },
    open(payload, key) {
      const decoded = aes(key, Buffer.from(payload, "base64"), true).toString("utf8");
      return JSON.parse(decoded.trimStart().startsWith("{") ? decoded : Buffer.from(decoded, "base64").toString("utf8"));
    },
  };
}

export function irisAcknowledgement(data, requireEway = false) {
  const irn = String(data?.Irn ?? "");
  const acknowledgement = String(data?.AckNo ?? "");
  const eway = String(data?.EwbNo ?? "");
  if (!/^[a-f0-9]{64}$/i.test(irn) || !/^\d{12,16}$/.test(acknowledgement) || !data.AckDt ||
      (requireEway && (!/^\d{12}$/.test(eway) || !data.EwbDt))) {
    throw new Error("IRIS sandbox did not return a complete acknowledgement.");
  }
  return { irn, acknowledgement, acknowledgedAt: data.AckDt, ewayBill: eway || null };
}

export function createIrisSandboxClient({clientId,clientSecret,gstin,username,password,codec,fetcher=fetch}) {
  if (!clientId || !clientSecret || !/^[0-9A-Z]{15}$/.test(gstin ?? "") || !username || !password || !codec) {
    throw new Error("IRIS sandbox API integrator and sandbox taxpayer credentials are required.");
  }
  const headers = { "content-type":"application/json", client_id:clientId, client_secret:clientSecret, gstin };

  async function send(path, body, token) {
    const response = await fetcher(sandbox + path, {
      method:body ? "POST" : "GET",
      headers:token ? {...headers,user_name:username,AuthToken:token} : headers,
      redirect:"error",signal:AbortSignal.timeout(20_000),
      body:body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) throw new Error("IRIS sandbox request failed (HTTP " + response.status + ").");
    const result = await response.json();
    if (String(result.Status) !== "1") {
      const codes = Array.isArray(result.ErrorDetails)
        ? result.ErrorDetails.map(detail => String(detail.ErrorCode)).filter(code => /^\d{1,8}$/.test(code)).join(", ")
        : "";
      throw new Error("IRIS sandbox rejected the request" + (codes ? " (" + codes + ")" : "") + ".");
    }
    return result.Data ?? result.data;
  }

  async function call(path, payload) {
    const appKey = randomBytes(32);
    const auth = await send("/eivital/v1.04/auth", {Data:codec.sealAuth({
      UserName:username,Password:password,AppKey:appKey.toString("base64"),ForceRefreshAccessToken:true,
    })});
    if (!auth?.AuthToken || !auth?.Sek) throw new Error("IRIS sandbox authentication response was incomplete.");
    const key = codec.sessionKey(auth.Sek, appKey);
    const result = await send(path, payload ? {Data:codec.seal(payload,key)} : undefined, auth.AuthToken);
    if (typeof result !== "string") throw new Error("IRIS sandbox response was missing encrypted data.");
    return codec.open(result,key);
  }

  return {
    async generateInvoice(invoice, withEway = false) {
      if (invoice?.SellerDtls?.Gstin !== gstin || invoice?.DocDtls?.Typ !== "INV" || !invoice?.DocDtls?.No ||
          (withEway && !invoice?.EwbDtls)) {
        throw new Error("Use an IRIS schema test invoice for the configured sandbox GSTIN and include transport details for e-way bill.");
      }
      return irisAcknowledgement(await call(documentPath + (withEway ? "/ewb" : ""), invoice), withEway);
    },
    async lookupInvoice({number,date}) {
      if (!number || !/^\d{2}\/\d{2}\/\d{4}$/.test(date ?? "")) throw new Error("Provide the sandbox invoice number and DD/MM/YYYY date.");
      const query = new URLSearchParams({doctype:"INV",docnum:number,docdate:date});
      return irisAcknowledgement(await call(documentPath + "/irnbydocdetails?" + query));
    },
  };
}
