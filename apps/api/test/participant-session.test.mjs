import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createApp } from '../dist/app.js';
import { createAuthRouter } from '../dist/modules/auth/router.js';
test('visitor session requires trusted origin and validates CSRF', async () => {
  const entries = new Map();
  const db = { participantSession: {
    create: async ({ data }) => { const row = { id: 1n, ...data, revokedAt: null }; entries.set(data.tokenHash, row); return row; },
    findUnique: async ({ where }) => entries.get(where.tokenHash) ?? null,
  } };
  const origin='http://127.0.0.1:5173';
  const app=createApp(createAuthRouter(db,{allowedOrigins:[],secureCookie:false,participant:{origins:[origin],secureCookie:false,encryptionKey:randomBytes(32),hmacKey:randomBytes(32)}}));
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const base=`http://127.0.0.1:${server.address().port}/api/v1`;
  try {
    assert.equal((await fetch(base+'/participant/session',{method:'POST',headers:{origin:'http://bad.invalid'}})).status,403);
    const response=await fetch(base+'/participant/session',{method:'POST',headers:{origin}});
    assert.equal(response.status,200);const cookie=response.headers.get('set-cookie').split(';')[0];const data=await response.json();
    assert.match(response.headers.get('set-cookie'),/HttpOnly/);
    const again=await fetch(base+'/participant/session',{method:'POST',headers:{origin,cookie}});
    assert.equal((await again.json()).csrfToken,data.csrfToken);assert.equal(entries.size,1);
    const bad=await fetch(base+'/competitions/1/attempts',{method:'POST',headers:{origin,cookie,'x-csrf-token':'bad','content-type':'application/json'},body:'{}'});
    assert.equal(bad.status,403);
    const validated=await fetch(base+'/competitions/1/attempts',{method:'POST',headers:{origin,cookie,'x-csrf-token':data.csrfToken,'content-type':'application/json'},body:'{}'});
    assert.equal(validated.status,400);
    let limited;
    for(let i=0;i<60;i++) limited=await fetch(base+'/participant/session',{method:'POST',headers:{origin,cookie}});
    assert.equal(limited.status,429);assert.ok(Number(limited.headers.get('retry-after'))>0);

  } finally { await new Promise(resolve=>server.close(resolve)); }
});
