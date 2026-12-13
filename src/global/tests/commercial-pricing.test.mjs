import assert from 'node:assert/strict';
import test from 'node:test';
import { CASHFREE_CURRENCIES, formatPlanPrice, resolveWorkspaceBillingContext } from '../billing/pricing.js';

const countries = [
  ['IN', 'INR', 'INR', 19900, 24900],
  ['US', 'USD', 'USD', 599, 999],
  ['GB', 'GBP', 'GBP', 499, 899],
  ['AE', 'AED', 'USD', 517, 953],
  ['CA', 'CAD', 'CAD', 799, 1299],
  ['AU', 'AUD', 'AUD', 799, 1499],
  ['SG', 'SGD', 'SGD', 699, 1299],
];

for (const [country, workspaceCurrency, billingCurrency, basic, pro] of countries) {
  test(`${country} preserves its workspace currency, checkout currency and advertised price`, () => {
    const context = resolveWorkspaceBillingContext(` ${country.toLowerCase()} `, workspaceCurrency);
    assert.equal(context.ok, true);
    assert.equal(context.workspaceCurrencyCode, workspaceCurrency);
    assert.equal(context.currencyCode, billingCurrency);
    assert.equal(context.config.paymentEnabled, true);
    assert.deepEqual(context.config.monthly, { basic, pro });
    assert.equal(CASHFREE_CURRENCIES.includes(context.currencyCode), country === 'IN');
    assert.equal(resolveWorkspaceBillingContext(country, 'EUR').reason, 'workspace_currency_mismatch');
  });
}

test('India yearly pricing and minor-unit display retain the existing catalogue', () => {
  assert.deepEqual(resolveWorkspaceBillingContext('IN', 'INR').config.yearly, { basic: 99900, pro: 159900 });
  assert.equal(formatPlanPrice(599, 'USD', 'en-US'), '$5.99');
  assert.throws(() => formatPlanPrice(5.99, 'USD', 'en-US'), /minor-unit/);
  assert.equal(resolveWorkspaceBillingContext('NZ', 'NZD').reason, 'country_not_configured');
  assert.equal(resolveWorkspaceBillingContext('AE', 'USD').reason, 'workspace_currency_mismatch');
});
