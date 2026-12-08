import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../dist/app.js';
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
const base = `http://127.0.0.1:${server.address().port}`;
test('health does not claim database connectivity', async () => {
  const res = await fetch(`${base}/api/v1/health`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'ok', database: 'not_configured' });
  assert.match(res.headers.get('x-request-id'), /^[0-9a-f-]{36}$/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
});
test('unknown path returns correlated JSON error', async () => {
  const res = await fetch(`${base}/api/v1/missing`); const body = await res.json();
  assert.equal(res.status, 404); assert.equal(body.error.code, 'NOT_FOUND');
  assert.equal(body.error.requestId, res.headers.get('x-request-id'));
});
test('invalid JSON returns correlated error', async () => {
  const res = await fetch(`${base}/api/v1/missing`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' }); const body = await res.json();
  assert.equal(res.status, 400); assert.equal(body.error.code, 'INVALID_JSON');
  assert.equal(body.error.requestId, res.headers.get('x-request-id'));
});
test('oversized JSON returns correlated error', async () => {
  const res = await fetch(`${base}/api/v1/missing`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ data: 'a'.repeat(1024 * 1024) }) }); const body = await res.json();
  assert.equal(res.status, 413); assert.equal(body.error.code, 'PAYLOAD_TOO_LARGE');
  assert.equal(body.error.requestId, res.headers.get('x-request-id'));
});
