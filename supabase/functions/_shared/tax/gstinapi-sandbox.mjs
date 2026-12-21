// A sandbox call never accepts a URL, credentials or a live-mode switch from the client.
const sample = "00AAAAA0000A1ZT";
export async function sandboxCheck(kind, key, payload, send = fetch) {
  const lookup = kind === "lookup";
  if (!key || !["lookup", "einvoice", "eway"].includes(kind)) throw Error("Configuration unavailable");
  const invoice = kind === "einvoice";
  const request = {
    method: lookup ? "GET" : "POST", redirect: "error", signal: AbortSignal.timeout(8000),
    headers: { "x-api-key": key, "Content-Type": "application/json" },
  };
  if (!lookup) {
    const items = invoice ? payload?.ItemList : payload?.itemList;
    const number = invoice ? payload?.DocDtls?.No : payload?.docNo;
    const seller = invoice ? payload?.SellerDtls?.Gstin : payload?.fromGstin;
    if (seller !== sample || typeof number !== "string" || !number.trim() ||
        !Array.isArray(items) || !items.length ||
        /"(password|api_key|x-api-key|test_mode|gstin_username|einv_username)"\s*:/i.test(JSON.stringify(payload))) {
      throw Error("Invalid sample");
    }
    // Non-secret test values only. Never forward government login credentials here.
    request.body = JSON.stringify({
      gstin: sample, [invoice ? "einv_username" : "gstin_username"]: "sandbox",
      password: "sandbox", test_mode: true, payload,
    });
  }
  const path = lookup ? "gstin/" + sample : invoice ? "einvoice" : "ewaybill";
  const response = await send("https://www.gstinapi.in/v1/" + path, request);
  if (!response.ok) throw Error("Provider refused test");
  const result = await response.json();
  if (result?.success !== true) throw Error("Provider error");
  if (lookup && result.test === true) return { test: true, sample };
  const reference = invoice ? result.irn : result.ewaybill_no;
  if (lookup || result.test_mode !== true || typeof reference !== "string" ||
      !/^TEST-[A-Za-z0-9_-]{1,128}$/.test(reference)) throw Error("Unexpected response");
  return { test: true, reference };
}
