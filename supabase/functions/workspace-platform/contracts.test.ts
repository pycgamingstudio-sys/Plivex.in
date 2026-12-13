import { contractSigning } from "./contracts.ts";

Deno.test("a storage retry verifies and archives the exact signed PDF once", async () => {
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY","isolated-contract-test");
  const stored=new Map<string,Uint8Array>();
  const r={id:"fixture",workspace:"workspace-A",title:"Delivery agreement",body:"Deliver six units by Friday.",
    document_hash:"a".repeat(64),signer_name:"Mira Shah",signer_email:"mira@example.test",revision:1,signature_name:"Mira Shah",
    signed_at:"2026-01-01T00:00:00Z",strokes:[[[10,20],[80,50]]],agent:"fixture",ip_hash:"b".repeat(64),status:"pending"};
  let failFirst=true, archives=0;
  const client={
    async rpc(name:string,args:any) {
      if (name==="main_workspace_contract_signing_record") return {data:r};
      if (name!=="main_workspace_archive_signed_contract" || args.p_size<1000) throw Error("Invalid archive");
      archives++;r.status="signed";return {data:{ok:true,document_id:"document"}};
    },
    storage:{
      listBuckets(){return {data:[{name:"plivex-workspace-vault",public:false}]};},
      from(){ return {
        upload(path:string,bytes:Uint8Array) {
          if(stored.has(path)) return {error:{statusCode:"409"}};
          stored.set(path,bytes);return {};
        },
        download(path:string) {
          if (failFirst) {failFirst=false;return {error:"simulated download interruption"};}
          const bytes=stored.get(path);
          if (!bytes || new TextDecoder().decode(bytes.slice(0,5))!=="%PDF-") throw Error("Missing PDF");
          return {data:new Blob([new Uint8Array(bytes)])};
        },
      };}
    }
  };
  const req=new Request("https://example.test"), body={action:"contract.complete",token:"a".repeat(64),name:"Mira Shah",consent:true};
  let message="";
  try { await contractSigning(client,req,body); } catch(e){message=String(e);}
  if(!message.includes("CERTIFICATE_VERIFY_RETRY") || archives) throw Error("Expected verification failure: "+message);
  await contractSigning(client,req,body);
  await contractSigning(client,req,body);
  if(stored.size!==1 || Number(archives)!==1) throw Error("Retry duplicated the document");
});
