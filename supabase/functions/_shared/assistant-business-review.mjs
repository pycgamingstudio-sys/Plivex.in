const steps = Object.freeze({
  tasks: { label: "My open tasks", hindi: "Mere open tasks", table: "workspace_tasks" },
  support: { label: "Open support tickets", hindi: "Open support tickets", table: "workspace_support_tickets" },
  contracts: { label: "Upcoming contract renewals", hindi: "Aane wale contract renewals", table: "workspace_contracts" },
  imports: { label: "Import batches waiting for review", hindi: "Review ke liye import batches", table: "workspace_import_batches" },
});

export function businessReviewIntent(message) {
  const phrase = typeof message === "string" ? message.trim().replace(/[.!?]$/, "").toLowerCase() : "";
  const preview = ["preview business review","business review dikhao"].includes(phrase);
  const execute = ["run business review","business review chalao"].includes(phrase);
  if (!preview && !execute) return null;
  return { preview, hindi: phrase.endsWith("dikhao") || phrase.endsWith("chalao") };
}

export async function businessReview(client,workspace,user,intent,now=new Date()) {
  if (!workspace || !user) return intent.hindi ? "Workspace nahi mila." : "Workspace unavailable.";
  const label = step => intent.hindi ? step.hindi : step.label;
  if (intent.preview) return (intent.hindi ? "Review plan\n" : "Business review plan\n")
    + Object.values(steps).map((step,i)=>(i+1)+". "+label(step)).join("\n")
    + (intent.hindi ? '\nChalane ke liye “Business review chalao” likho.' : '\nType “Run business review” to read the current totals.');
  const date = now.toISOString().slice(0,10);
  const horizon = new Date(now);horizon.setUTCDate(horizon.getUTCDate()+30);
  const query = step => client.from(step.table).select("id",{count:"exact",head:true}).eq("workspace_id",workspace);
  const reads = await Promise.allSettled([
    query(steps.tasks).eq("assignee",user).neq("status","done"),
    query(steps.support).neq("status","resolved"),
    query(steps.contracts).gte("renewal_on",date).lte("renewal_on",horizon.toISOString().slice(0,10)),
    query(steps.imports).eq("status","preview"),
  ]);
  return Object.values(steps).map((step,i)=>{
    const read=reads[i];
    const valid=read.status==="fulfilled" && !read.value.error && Number.isInteger(read.value.count);
    return label(step)+" · "+(valid?read.value.count:intent.hindi?"data nahi mila":"unavailable");
  }).join("\n");
}
