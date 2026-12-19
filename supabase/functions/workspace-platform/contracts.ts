import { ensureVaultBucket } from "../_shared/workspace-vault-bucket.ts";

const consent = "I have reviewed this contract version and agree to sign it electronically.";
const utf8 = new TextEncoder();
const hex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), n => n.toString(16).padStart(2, "0")).join("");
const hash = async (bytes: Uint8Array) => hex(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes).buffer));
async function mac(message: string) {
  const key = await crypto.subtle.importKey("raw", utf8.encode(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!), {name:"HMAC",hash:"SHA-256"},false,["sign"]);
  return hex(await crypto.subtle.sign("HMAC",key,utf8.encode(message)));
}
export async function releaseContract(ctx: any, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("INVALID_REQUEST");
  const secret = await mac(JSON.stringify(["contract-signature-v1",ctx.workspaceId,ctx.user.id,id]));
  const {data,error} = await ctx.admin.rpc("main_workspace_release_contract_signature",{p_workspace:ctx.workspaceId,p_actor:ctx.user.id,p_id:id,p_hash:await hash(utf8.encode(secret))});
  if (error || data?.id !== id) throw new Error("APPROVED_CONTRACT_REQUIRED");
  return {ok:true,signUrl:(Deno.env.get("PLIVEX_APP_URL") || "https://plivex.in").replace(/\/$/,"")+"/sign-contract/"+secret};
}
function validStrokes(value: unknown): boolean {
  if (value == null) return true;
  return Array.isArray(value) && value.length>0 && value.length<=32 && value.every(stroke =>
    Array.isArray(stroke) && stroke.length>=2 && stroke.length<=250 && stroke.every(p => Array.isArray(p) && p.length===2 &&
      p.every(n => Number.isInteger(n) && n>=0 && n<=1000)));
}
async function certificate(record: any) {
  const { jsPDF } = await import("npm:jspdf@4.2.1");
  const pdf = new jsPDF({compress:true});
  pdf.setFileId(record.document_hash.slice(0,32));
  pdf.setCreationDate(new Date(record.signed_at));
  let y=22;
  const paragraph = (text: string,size=11) => {
    pdf.setFontSize(size);
    for (const line of pdf.splitTextToSize(text,174)) {
      if (y>273) { pdf.addPage(); y=22; }
      pdf.text(line,18,y); y+=size*0.48;
    }
    y+=4;
  };
  paragraph(record.title,17); paragraph(record.body);
  pdf.addPage(); y=22;
  paragraph("Electronic signature certificate",16);
  paragraph(consent); paragraph("Service limitation: this is an electronic consent and audit-trail record, not a qualified eIDAS, Aadhaar eSign, DSC or government-certified signing service. Verify local legal requirements before relying on it."); paragraph("Signed by "+record.signature_name+" ("+record.signer_email+")");
  paragraph("UTC time: "+record.signed_at); paragraph("Revision: "+record.revision);
  paragraph("Document SHA-256: "+record.document_hash);
  paragraph("Request: "+record.id); paragraph("IP audit hash: "+record.ip_hash);
  paragraph("Browser: "+record.agent);
  if (record.strokes) {
    if (y>220) { pdf.addPage(); y=22; }
    for (const stroke of record.strokes) for (let n=1;n<stroke.length;n++) {
      const [x1,y1]=stroke[n-1], [x2,y2]=stroke[n];
      pdf.line(18+x1*0.15,y+y1*0.045,18+x2*0.15,y+y2*0.045);
    }
  }
  return new Uint8Array(pdf.output("arraybuffer"));
}
export async function contractSigning(admin: any,req: Request,body: any) {
  if (!/^[0-9a-f]{64}$/.test(body.token || "")) throw new Error("LINK_UNAVAILABLE");
  const tokenHash=await hash(utf8.encode(body.token));
  const complete=body.action==="contract.complete";
  if (complete && (body.consent!==true || typeof body.name!=="string" || body.name.length<2 || body.name.length>160 || !validStrokes(body.strokes))) throw new Error("INVALID_SIGNATURE");
  const args: Record<string,unknown>={p_token_hash:tokenHash};
  if (complete) Object.assign(args,{p_name:body.name,p_strokes:body.strokes || null,
    p_ip_hash:await mac("contract-ip:"+((req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown")),p_agent:(req.headers.get("user-agent") || "unknown").slice(0,500)});
  const {data:r,error}=await admin.rpc("main_workspace_contract_signing_record",args);
  if (error || !r) {
    if (String(error?.message || "").includes("embedded PDF font")) return {ok:false,code:"SIGNATURE_FONT_UNAVAILABLE"};
    throw new Error("LINK_UNAVAILABLE");
  }
  if (!complete) return {
    ok:true,title:r.title,body:r.body,revision:r.revision,documentHash:r.document_hash,
    signerName:r.signer_name,signerEmail:r.signer_email,expiresAt:r.expires_at,status:r.status,consent,
    signingNotice:"This records electronic consent and an audit trail; it is not a qualified eIDAS, Aadhaar eSign, DSC or government-certified signing service. This signing flow currently supports ASCII text only. Verify the legal requirements for your country and document type before relying on it.",
  };
  if (r.status!=="signed") {
    const bytes=await certificate(r), digest=await hash(bytes);
    const bucket=admin.storage.from(await ensureVaultBucket(admin));
    const path=r.workspace+"/signed-contracts/"+r.id+"/"+digest+".pdf";
    const saved=await bucket.upload(path,bytes,{contentType:"application/pdf",upsert:false});
    if (saved.error && !["409","Duplicate"].includes(String(saved.error.statusCode || saved.error.error)) && !/already exists/i.test(saved.error.message)) throw new Error("CERTIFICATE_STORAGE_RETRY");
    const check=await bucket.download(path);
    if (check.error || !check.data || await hash(new Uint8Array(await check.data.arrayBuffer()))!==digest) throw new Error("CERTIFICATE_VERIFY_RETRY");
    const archived=await admin.rpc("main_workspace_archive_signed_contract",{p_token_hash:tokenHash,p_hash:digest,p_size:bytes.length});
    if (archived.error || !archived.data?.document_id) throw new Error("CERTIFICATE_ARCHIVE_RETRY");
  }
  return {ok:true,signedAt:r.signed_at,documentHash:r.document_hash};
}
