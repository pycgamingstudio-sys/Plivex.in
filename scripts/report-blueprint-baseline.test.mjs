import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { buildBlueprintBaseline } from './report-blueprint-baseline.mjs';

const baseline = buildBlueprintBaseline();

test('baseline is deterministic and maps active routes to source components', () => {
  assert.deepEqual(buildBlueprintBaseline(), baseline);
  assert.equal(baseline.routeEntry, 'src/App.jsx');
  assert.ok(baseline.routes.find(route => route.path === '/invoice-builder')?.modules.includes('./pages/Home'));
  const crm = baseline.routes.find(route => route.path === '/crm');
  assert.ok(crm?.modules.includes('@/components/workspace/WorkspaceCRMPanel'));
  assert.deepEqual(crm.gates.find(gate => gate.component === 'WorkspaceFeatureGate')?.anyOf, ['crm', 'leads']);
  assert.ok(baseline.workspaceFeatures.ids.includes('crm'));
});

test('configured Edge Functions have entrypoints and the recorded candidate SQL exists', () => {
  for (const slug of baseline.edgeFunctions.configuredSlugs) {
    assert.ok(baseline.edgeFunctions.entrypoints.includes(slug), `Missing entrypoint for ${slug}`);
  }
  const manifest = JSON.parse(readFileSync(new URL(`../${baseline.migrations.recoveredManifest}`, import.meta.url), 'utf8'));
  for (const migration of manifest.local_only_files) {
    assert.ok(baseline.migrations.candidate.includes(migration), `Missing candidate migration ${migration}`);
  }
  assert.equal(baseline.checkout.owner, 'src/lib/paywall.jsx');
  assert.equal(new Set(baseline.checkout.paddlePriceSettingNames).size, 12);
  assert.ok(baseline.checkout.paddlePriceSettingNames.every(name => /^PADDLE_PRICE_ID_[A-Z]{2}_(BASIC|PRO)_MONTHLY$/.test(name)));
});
