import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from './generated/prisma/client.js';
import { createApp } from './app.js';
import { createAuthRouter } from './modules/auth/router.js';
import { settleExpiredAttempts } from './modules/quiz/participant.js';

config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)), quiet: true });
const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const production = process.env.NODE_ENV === 'production';
const origins = process.env.ADMIN_ORIGINS?.split(',').map(s => s.trim()).filter(Boolean) ?? (production ? [] : ['http://localhost:5174', 'http://127.0.0.1:5174']);
if (!origins.length || (production && origins.some(origin => !origin.startsWith('https://')))) throw new Error('ADMIN_ORIGINS must list HTTPS origins in production');
const participantOrigins = process.env.QUIZ_ORIGINS?.split(',').map(s => s.trim()).filter(Boolean) ?? (production ? [] : ['http://localhost:5173', 'http://127.0.0.1:5173']);
const encryption = process.env.QUIZ_ENCRYPTION_KEY ?? '', hmac = process.env.QUIZ_HMAC_KEY ?? '';
if (!/^[a-f0-9]{64}$/i.test(encryption) || !/^[a-f0-9]{64}$/i.test(hmac) || encryption === hmac) throw new Error('QUIZ_ENCRYPTION_KEY and QUIZ_HMAC_KEY must be different 32-byte hex values');
if (!participantOrigins.length || (production && participantOrigins.some(origin => !origin.startsWith('https://')))) throw new Error('QUIZ_ORIGINS must list HTTPS origins in production');
const prisma = new PrismaClient({ adapter: new PrismaMariaDb(url) });
const app = createApp(createAuthRouter(prisma, { allowedOrigins: origins, secureCookie: production, participant: { origins: participantOrigins, secureCookie: production, encryptionKey: Buffer.from(encryption, 'hex'), hmacKey: Buffer.from(hmac, 'hex') } }));
let settling = false;
const settlementTimer = setInterval(() => {
  if (settling) return;
  settling = true;
  void settleExpiredAttempts(prisma).catch(() => console.error('Expired attempt settlement failed')).finally(() => { settling = false; });
}, 30000);
settlementTimer.unref();
const server = app.listen(port, '127.0.0.1', () => console.log(`API listening on http://127.0.0.1:${port}`));
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => { clearInterval(settlementTimer); server.close(() => { void prisma.$disconnect().finally(() => process.exit(0)); }); });
}
