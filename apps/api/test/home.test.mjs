import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHomeRouter } from '../dist/modules/content/home.js';
import { createPublicContentsRouter } from '../dist/modules/content/public.js';

let current = null; const versions = []; const audit = [];
const mediaRoot = await mkdtemp(path.join(tmpdir(), 'zcvc-home-test-'));
const mediaKey = 'a'.repeat(64) + '.webp';
await writeFile(path.join(mediaRoot, mediaKey), Buffer.from('fixture'));
const mediaRecord = { id: 42n, storageKey: mediaKey };
const db = {
  siteConfig: {
    findUnique: async () => current ? { ...current, publishedVersion: versions.find(x => x.id === current.publishedVersionId) ?? null } : null,
    upsert: async () => { current ??= { id: 1, publishedVersionId: null }; return current; },
    update: async ({ data }) => { Object.assign(current, data); return current; },
  },
  siteConfigVersion: {
    findFirst: async () => versions.at(-1) ?? null,
    create: async ({ data }) => { const row = { id: BigInt(versions.length + 1), ...data, publishedAt: null }; versions.push(row); return row; },
    update: async ({ where, data }) => { const row = versions.find(x => x.id === where.id); Object.assign(row, data); return row; },
  },
  auditLog: { create: async ({ data }) => { audit.push(data); return data; } },
  media: { findUnique: async ({ where }) => where.id === 42n ? mediaRecord : null },
  content: { findFirst: async () => null },
  mediaReference: { create: async () => ({}) },
  $queryRaw: async () => current ? [{ id: 1 }] : [],
  $transaction: async action => Array.isArray(action) ? Promise.all(action) : action(db),
};
const app = express(); app.use(express.json());
app.use('/admin/home', createHomeRouter(db, async () => 1n, mediaRoot));
app.use('/public', createPublicContentsRouter(db, mediaRoot));
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
after(async () => { await new Promise((resolve, reject) => server.close(e => e ? reject(e) : resolve())); await unlink(path.join(mediaRoot, mediaKey)); await rmdir(mediaRoot); });
const base = `http://127.0.0.1:${server.address().port}`;
const request = (path, method, body) => fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('home drafts remain private until version-checked publication', async () => {
  const defaults = await (await fetch(base + '/public/home')).json();
  assert.equal(defaults.heroTitle, '山海有情');
  const one = { heroTitle: '第一版', heroSubtitle: '欢迎', description: '内容一', heroMediaId: null, showFeatured: true, showQuiz: false };
  const save1 = await request('/admin/home', 'PUT', { config: one, expectedDraftId: null });
  assert.equal(save1.status, 200); const { draftId: id1 } = await save1.json();
  assert.equal((await (await fetch(base + '/public/home')).json()).heroTitle, '山海有情');
  assert.equal((await request('/admin/home/publish', 'POST', { expectedDraftId: id1 })).status, 200);
  assert.equal((await (await fetch(base + '/public/home')).json()).heroTitle, '第一版');
  const two = { ...one, heroTitle: '第二版' };
  assert.equal((await request('/admin/home', 'PUT', { config: two, expectedDraftId: null })).status, 409);
  const save2 = await request('/admin/home', 'PUT', { config: two, expectedDraftId: id1 });
  assert.equal(save2.status, 200); const { draftId: id2 } = await save2.json();
  assert.equal((await (await fetch(base + '/public/home')).json()).heroTitle, '第一版');
  assert.equal((await request('/admin/home/publish', 'POST', { expectedDraftId: id1 })).status, 409);
  assert.equal((await request('/admin/home/publish', 'POST', { expectedDraftId: id2 })).status, 200);
  const result = await (await fetch(base + '/public/home')).json();
  assert.equal(result.heroTitle, '第二版'); assert.equal(result.showQuiz, false);
  const three = { ...two, heroMediaId: '42' };
  const save3 = await request('/admin/home', 'PUT', { config: three, expectedDraftId: id2 });
  const { draftId: id3 } = await save3.json();
  assert.equal((await fetch(base + '/public/media/42')).status, 404);
  assert.equal((await request('/admin/home/publish', 'POST', { expectedDraftId: id3 })).status, 200);
  assert.equal((await fetch(base + '/public/media/42')).status, 200);
  const save4 = await request('/admin/home', 'PUT', { config: two, expectedDraftId: id3 });
  const { draftId: id4 } = await save4.json();
  assert.equal((await request('/admin/home/publish', 'POST', { expectedDraftId: id4 })).status, 200);
  assert.equal((await fetch(base + '/public/media/42')).status, 404);
  assert.equal(audit.length, 8);
});
