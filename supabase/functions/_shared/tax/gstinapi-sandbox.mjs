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

// A secondary QA workspace accepts no document or workspace identifiers.
export function qaWorkspace(userId, body) {
  if (!userId || !body || Object.keys(body).length !== 2 || body.qa !== true ||
      !["test_lookup","test_einvoice","test_eway"].includes(body.action)) return null;
  return "WS-QA-IN-" + userId.toUpperCase();
}

export function sampleDocument(kind, now = new Date()) {
  const date = now.toISOString().slice(0,10).split("-").reverse().join("/");
  const docNo = "QA" + now.toISOString().slice(0,10).replaceAll("-","");
  const seller = "Sample Seller", buyer = "Sample Buyer", item = "Sample notebook";
  const recipient = "29AAAAA0000A1Z5";
  if(kind==="test_einvoice")return {
    Version:"1.1",TranDtls:{TaxSch:"GST",SupTyp:"B2B",RegRev:"N",IgstOnIntra:"N"},
    DocDtls:{Typ:"INV",No:docNo,Dt:date},
    SellerDtls:{Gstin:sample,LglNm:seller,Addr1:"Sample Road",Loc:"Mumbai",Pin:400001,Stcd:"27"},
    BuyerDtls:{Gstin:recipient,LglNm:buyer,Pos:"29",Addr1:"Example Road",Loc:"Bengaluru",Pin:560001,Stcd:"29"},
    ItemList:[{SlNo:"1",PrdDesc:item,IsServc:"N",HsnCd:"4820",Qty:1,Unit:"NOS",UnitPrice:100,TotAmt:100,AssAmt:100,GstRt:18,IgstAmt:18,CgstAmt:0,SgstAmt:0,TotItemVal:118}],
    ValDtls:{AssVal:100,IgstVal:18,CgstVal:0,SgstVal:0,TotInvVal:118}
  };
  if(kind==="test_eway")return {
    supplyType:"O",subSupplyType:"1",docType:"INV",docNo,docDate:date,transactionType:1,
    fromGstin:sample,fromTrdName:seller,fromAddr1:"Sample Road",fromPlace:"Mumbai",fromPincode:400001,fromStateCode:27,actFromStateCode:27,
    toGstin:recipient,toTrdName:buyer,toAddr1:"Example Road",toPlace:"Bengaluru",toPincode:560001,toStateCode:29,actToStateCode:29,
    totalValue:100,igstValue:18,cgstValue:0,sgstValue:0,cessValue:0,totInvValue:118,
    transMode:"1",transDistance:"980",vehicleNo:"MH01AA0001",vehicleType:"R",
    itemList:[{productName:item,productDesc:item,hsnCode:4820,quantity:1,qtyUnit:"NOS",taxableAmount:100,igstRate:18,sgstRate:0,cgstRate:0,cessRate:0}]
  };
}
