import { performance } from 'node:perf_hooks';
import { mkdir, writeFile } from 'node:fs/promises';

const origin = 'https://plivex.in';
const paths = ['/', '/pricing', '/features', '/about', '/login', '/register', '/privacy-policy', '/terms-of-service', '/contact-us'];
const results = await Promise.all(paths.map(async path => {
  const start = performance.now();
  try {
    const response = await fetch(new URL(path, origin), { signal: AbortSignal.timeout(15000), redirect: 'manual' });
    const type = response.headers.get('content-type') || '';
    const ok = response.ok && type.includes('text/html');
    return { path, status: ok ? 'passed' : 'failed', httpStatus: response.status, durationMs: Math.round(performance.now()-start) };
  } catch {
    return { path, status: 'failed', reason: 'network_or_timeout', durationMs: Math.round(performance.now()-start) };
  }
}));
const report = { checkedAt: new Date().toISOString(), scope: 'public HTTP availability only', results, unverified: ['browser rendering', 'buttons', 'authenticated workflows', 'invoice correctness', 'payments', 'tenant isolation'] };
await mkdir('health-reports', { recursive: true });
await writeFile('health-reports/public.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
if (results.some(result => result.status === 'failed')) process.exitCode = 1;
