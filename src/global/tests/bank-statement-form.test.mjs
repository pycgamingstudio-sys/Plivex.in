import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../../components/workspace/WorkspaceBankAccounting.jsx", import.meta.url), "utf8");
const form = source.split("<form onSubmit={importStatement}")[1].split("</form>")[0];

test("bank statement controls have persistent labels and fit one mobile column", () => {
  assert.match(form, /grid-cols-1/);
  for (const [key, label] of Object.entries({account:"Statement account", start:"Statement start date", end:"Statement end date", opening:"Opening balance", closing:"Closing balance"})) {
    const control = form.split("</label>").find(row => row.includes("value={statement." + key + "}"));
    assert.ok(control?.includes(">" + label + "<"), label);
  }
});

test("discarded uploads clear the native picker and failed uploads remain retryable", () => {
  assert.match(source, /if\(selected\?\.size>5\*1024\*1024\)\{\s*e.target.value=""/);
  assert.match(form, /ref=\{statementInput\} type="file"/);
  assert.ok(source.includes('if(!file){\n   if(statementInput.current)statementInput.current.value="";'));
});

test("confirmed matches retain the target without the suggestion wording",()=>{
  for(const target of ["invoice","expense","refund","supplier bill"]){
    assert.ok(source.includes('t.status==="suggested"?" · '+target+' suggested":" · '+target+'"'))
  }
})
