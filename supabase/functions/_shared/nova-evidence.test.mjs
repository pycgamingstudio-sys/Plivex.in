import test from 'node:test';
import assert from 'node:assert/strict';
import { stockEvidence, stockRecovery } from './nova-stock-evidence.mjs';
import { buildNovaResponseBlocks } from './assistant-nova-response-blocks.mjs';
import { whatsappQuickHelp, parseWhatsAppBusinessDraft } from './nova-whatsapp.mjs';

const context = {
  business_analytics: { ok: true, verified: true },
  stock_levels: [48,12,0,10,34,8,25,16,20,48,42].map((quantity,i) =>
    ({ product_id: String(i), quantity, reorder_level: i === 2 ? 5 : 50 })),
  receivables_analytics: [{ currency: 'INR', overdue_invoice_count: 2 }],
};
test('verified rows survive missing aggregate and match dashboard KPIs', () => {
  const {blocks} = buildNovaResponseBlocks({userText:'low stock',globalBusinessContext:context});
  assert.deepEqual(blocks[0].items.map(i=>i.value), ['11','242']);
  assert.equal(blocks[1].rows.length, 11);
  assert.match(stockRecovery('low stock aur overdue batao',context), /242.*\nINR overdue invoices: 2\n.*verify nahi/);
});
test('preserve aggregate scope, decline conflicts and incomplete rows', () => {
  const read = count => stockEvidence({...context,inventory_analytics:{low_stock_count:count}}).summary;
  assert.equal(read(120).workspaceCount,120);
  assert.equal(read(0).conflict,true);
  assert.equal(stockEvidence({...context,stock_levels:[{product_id:'a',quantity:null,reorder_level:50}]}).summary.visibleGap,null);
  assert.equal(stockRecovery('low stock',{...context,business_analytics:{}}),'');
  assert.equal(stockRecovery('create low stock order',context),'');
});
test('WhatsApp greeting, acknowledgement and valid expense template', () => {
  assert.match(whatsappQuickHelp('Hey!'), /Hi!/);
  assert.equal(whatsappQuickHelp('Ok'),'👍');
  assert.match(whatsappQuickHelp('Tum क्या-क्या kar sakte ho'),/mere tasks/);
  assert.match(whatsappQuickHelp('Can you create an expense?'), /amount and vendor/);
  const sample = 'expense: 500 | Acme';
  assert.equal(whatsappQuickHelp(sample),'');
  assert.equal(parseWhatsAppBusinessDraft(sample).details.amount,500);
  assert.equal(whatsappQuickHelp('delete expense'),'');
});
