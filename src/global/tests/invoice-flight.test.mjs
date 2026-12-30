import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {invoiceSaveSignature} from '../tax/invoice-save-signature.js';

const source = readFileSync(new URL('../../lib/stores.js', import.meta.url),'utf8');
const save = source.slice(source.indexOf('export async function saveInvoiceToServer'),source.indexOf('// Stock is now reduced'));
const inv = {workspaceCountryCode:'IN',workspaceCurrencyCode:'INR',currency:'INR',globalDraftRequestId:'first',items:[]};
function setup(invoke){
  const pending = new Map(), history = {history:[]};
  const fn = Function('api','invoiceSignature','_pendingInvoices','_savedSignatures','invoiceToUi','cache','refreshKey','str','num','dateOrNull',save.replace('export async','async')+';return saveInvoiceToServer');
  return {pending,history,submit:fn({functions:{invoke}},invoiceSaveSignature,pending,new Map(),x=>x,history,()=>{},String,Number,x=>x)};
}
const response = id => ({data:{invoice:{id,number:id,is_draft:false}}});
test('concurrent exports share one save, new drafts remain separate',async()=>{
  let calls=0;
  const {submit,pending}=setup(async()=>response(++calls));
  const results=await Promise.all([submit(inv),submit(inv),submit(inv)]);
  assert.deepEqual(results.map(x=>x.id),[1,1,1]);
  assert.equal(pending.size,0);
  assert.equal((await submit(inv)).id,1);
  assert.equal((await submit({...inv,globalDraftRequestId:'second'})).id,2);
});
test('failed saves release the pending entry for a retry',async()=>{
  let n=0;
  const {submit}=setup(async()=>{if(!n++) throw Error('offline');return response(2)});
  await assert.rejects(submit(inv),/offline/);
  assert.equal((await submit(inv)).id,2);
});
test('cleared workspace cannot receive a late saved invoice',async()=>{
  const {submit,pending,history}=setup(async()=>response(1));
  const result=submit(inv);
  pending.clear();
  await assert.rejects(result,/Workspace changed/);
  assert.equal(history.history.length,0);
});
