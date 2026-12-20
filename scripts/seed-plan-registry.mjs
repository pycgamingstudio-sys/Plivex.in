import {registry} from "../src/lib/billing/registry.mjs";
import fs from "node:fs";
const file = new URL("../supabase/migrations/20261220090200_plan_v2_registry.sql",import.meta.url);
const source = fs.readFileSync(file,"utf8");
const sql = source.replace(/\$catalog\$[\s\S]*?\$catalog\$/,()=>"$catalog$"+JSON.stringify(registry,null,1)+"$catalog$");
if (process.argv.includes("--check")) {
  if (source!==sql) throw new Error("Plan catalogue drift");
} else fs.writeFileSync(file,sql);
