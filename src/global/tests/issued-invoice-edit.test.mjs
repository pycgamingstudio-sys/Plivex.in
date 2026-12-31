import {test} from "node:test";
import assert from "node:assert/strict";
import {trackIssuedEdit,freshInvoiceCopy} from "../../lib/issuedInvoiceEdit.mjs";
const original = { id:"saved",number:"INV-1",documentStatus:"issued",globalDraftRequestId:"a",
  items:[{rate:500}],globalTax:{noTaxConfirmed:true} };
test("changes to issued amounts require a new draft, preserving the original",()=>{
  const changed=trackIssuedEdit(original,{...original,items:[{rate:501}]});
  assert.equal(changed.issuedEdits,true);
  const draft=freshInvoiceCopy(changed,"b");
  assert.equal(draft.id,undefined);
  assert.equal(draft.number,"");
  assert.equal(draft.globalDraftRequestId,"b");
  assert.equal(draft.globalTax.noTaxConfirmed,false);
  assert.equal(draft.items[0].rate,501);
  assert.equal(original.items[0].rate,500);
  assert.equal(original.globalTax.noTaxConfirmed,true);
});
test("unchanged data, layout changes and normal draft edits stay in place",()=>{
  assert.ok(!trackIssuedEdit(original,{...original,items:[{rate:500}],design:"classic"}).issuedEdits);
  assert.ok(!trackIssuedEdit({...original,documentStatus:"draft"},{...original,notes:"note"}).issuedEdits);
});
