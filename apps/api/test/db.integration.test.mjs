import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';
config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)), quiet: true });
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../dist/generated/prisma/client.js';
import { randomBytes } from 'node:crypto';
import express from 'express';
import { createHomeRouter } from '../dist/modules/content/home.js';
import { createPublicContentsRouter } from '../dist/modules/content/public.js';

const url = new URL(process.env.DATABASE_URL ?? 'mysql://invalid/invalid');
if (url.hostname !== '127.0.0.1' || url.pathname !== '/zcvc_quiz_dev' || decodeURIComponent(url.username) !== 'zcvc_quiz_dev') {
  throw new Error('Integration test requires the dedicated local development database');
}
const prisma = new PrismaClient({ adapter: new PrismaMariaDb(process.env.DATABASE_URL) });
after(() => prisma.$disconnect());

test('attempt idempotency tuple is unique and test records are rolled back', async () => {
  const nonce = randomBytes(32).toString('hex');
  const rollback = new Error('ROLLBACK_TEST_ONLY');
  try {
    await prisma.$transaction(async tx => {
      const session = await tx.participantSession.create({ data: { tokenHash: nonce, expiresAt: new Date(Date.now() + 60000) } });
      const competition = await tx.competition.create({ data: { title: 'test-only', description: '', startAt: new Date(), endAt: new Date(Date.now() + 60000), durationSeconds: 60 } });
      const attempt = await tx.attempt.create({ data: { competitionId: competition.id, participantSessionId: session.id, participantName: 'test', phoneCiphertext: 'test-only', phoneLookupHmac: nonce, startedAt: new Date(), expiresAt: new Date(Date.now() + 60000) } });
      const data = { participantSessionId: session.id, competitionId: competition.id, attemptId: attempt.id, keyHash: nonce, requestHash: nonce, expiresAt: new Date(Date.now() + 60000) };
      await tx.startIdempotency.create({ data });
      await assert.rejects(tx.startIdempotency.create({ data }), error => error.code === 'P2002');
      throw rollback;
    });
    assert.fail('Transaction must roll back');
  } catch (error) {
    assert.equal(error, rollback);
  }
  assert.equal(await prisma.participantSession.count({ where: { tokenHash: nonce } }), 0);
});


test('home draft and publication persist transactionally without exposing the draft', async t => {
  if (await prisma.siteConfig.count() || await prisma.siteConfigVersion.count()) { t.skip('Existing home data preserved'); return; }
  const username = `homedb_${randomBytes(8).toString('hex')}`;
  const rollback = new Error('ROLLBACK_HOME_TEST');
  try {
    await prisma.$transaction(async tx => {
      const user = await tx.adminUser.create({ data: { username, nickname: 'test', passwordHash: 'not-a-login-hash' } });
      const db = new Proxy(tx, { get(target, property, receiver) {
        if (property === '$transaction') return action => Array.isArray(action) ? Promise.all(action) : action(db);
        return Reflect.get(target, property, receiver);
      } });
      const app = express(); app.use(express.json());
      app.use('/admin/home', createHomeRouter(db, async () => user.id));
      app.use('/public', createPublicContentsRouter(db));
      const server = app.listen(0, '127.0.0.1');
      await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
      const base = `http://127.0.0.1:${server.address().port}`;
      const send = (path, method, body) => fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      try {
        const config = { heroTitle: '测试标题', heroSubtitle: '测试副标题', description: '测试', heroMediaId: null, showFeatured: true, showQuiz: false };
        const saved = await send('/admin/home', 'PUT', { config, expectedDraftId: null }); assert.equal(saved.status, 200);
        const { draftId } = await saved.json();
        assert.notEqual((await (await fetch(base + '/public/home')).json()).heroTitle, config.heroTitle);
        assert.equal((await send('/admin/home/publish', 'POST', { expectedDraftId: draftId })).status, 200);
        assert.equal((await (await fetch(base + '/public/home')).json()).heroTitle, config.heroTitle);
      } finally { await new Promise((resolve, reject) => server.close(e => e ? reject(e) : resolve())); }
      throw rollback;
    }, { timeout: 15000 });
    assert.fail('Transaction must roll back');
  } catch (error) { assert.equal(error, rollback); }
  assert.equal(await prisma.adminUser.count({ where: { username } }), 0);
});
