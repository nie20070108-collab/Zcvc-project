import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import type { PrismaClient } from '../../generated/prisma/client.js';
import { verifyPassword } from './password.js';
import { createCategoriesRouter } from '../content/categories.js';
import { createContentsRouter } from '../content/contents.js';
import { createMediaRouter } from '../content/media.js';
import { createPublicContentsRouter } from '../content/public.js';
import { createHomeRouter } from '../content/home.js';
import { createQuestionCategoriesRouter, createQuestionsRouter } from '../quiz/questions.js';
import { createCompetitionsRouter } from '../quiz/competitions.js';
import { createParticipantRouter } from '../quiz/participant.js';
import { createResultsRouter } from '../quiz/results.js';
import { createExcelRouter } from '../quiz/excel.js';

const COOKIE = 'ADMIN_SESSION';
const SESSION_MS = 8 * 60 * 60 * 1000;
const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60 * 1000;
const MAX_BUCKETS = 10000;
const dummyHash = `scrypt$${'00'.repeat(16)}$${'00'.repeat(64)}`;
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const secret = () => randomBytes(32).toString('hex');
const safeEqual = (a: string, b: string) => /^[a-f0-9]{64}$/.test(a) && /^[a-f0-9]{64}$/.test(b) && timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
const fail = (res: Response, status: number, code: string, message: string) => res.status(status).json({ error: { code, message, requestId: res.locals.requestId } });
const wrap = (handler: (req: Request, res: Response) => Promise<void>): RequestHandler => (req, res, next) => { void handler(req, res).catch(next); };

function cookieValue(req: Request): string | undefined {
  const matches = (req.headers.cookie ?? '').split(';').map(v => v.trim()).filter(v => v.startsWith(`${COOKIE}=`));
  if (matches.length !== 1) return undefined;
  const value = matches[0].slice(COOKIE.length + 1);
  return /^[a-f0-9]{64}$/.test(value) ? value : undefined;
}

export function createAuthRouter(db: PrismaClient, options: { allowedOrigins: string[]; secureCookie: boolean; mediaRoot?: string; participant?: { origins: string[]; secureCookie: boolean; encryptionKey: Buffer; hmacKey: Buffer } }) {
  const router = Router();
  if (options.participant) router.use(createParticipantRouter(db, options.participant));
  const failures = new Map<string, { count: number; until: number }>();
  const originOk = (req: Request) => typeof req.headers.origin === 'string' && options.allowedOrigins.includes(req.headers.origin);
  const cookieOptions = { httpOnly: true, secure: options.secureCookie, sameSite: 'lax' as const, path: '/api/v1', maxAge: SESSION_MS };

  async function session(req: Request) {
    const token = cookieValue(req);
    if (!token) return null;
    const record = await db.adminSession.findUnique({ where: { idHash: sha(token) }, include: { user: { include: { roles: { include: { role: true } } } } } });
    if (!record || record.expiresAt <= new Date() || record.user.status !== 'ACTIVE') return null;
    const data = record.data;
    if (!data || typeof data !== 'object' || Array.isArray(data) || typeof data.csrf !== 'string') return null;
    return { record, csrf: data.csrf };
  }

  router.post('/auth/login', wrap(async (req, res) => {
    if (!originOk(req)) { fail(res, 403, 'INVALID_ORIGIN', 'Invalid origin'); return; }
    const { username, password } = req.body ?? {};
    if (typeof username !== 'string' || typeof password !== 'string' || username.trim().length < 1 || username.length > 64 || password.length < 1 || password.length > 128) {
      fail(res, 400, 'INVALID_INPUT', 'Invalid credentials format'); return;
    }
    const now = Date.now();
    const keys = [`ip:${req.ip ?? 'unknown'}`, `user:${username.trim().toLowerCase()}`];
    if (keys.some(key => { const entry = failures.get(key); return entry && entry.until > now && entry.count >= MAX_FAILURES; })) {
      fail(res, 429, 'RATE_LIMITED', 'Try again later'); return;
    }
    const user = await db.adminUser.findUnique({ where: { username: username.trim() }, include: { roles: { include: { role: true } } } });
    const valid = await verifyPassword(password, user?.passwordHash ?? dummyHash);
    if (!valid || !user || user.status !== 'ACTIVE') {
      if (failures.size >= MAX_BUCKETS) {
        for (const [k, v] of failures) if (v.until <= now) failures.delete(k);
        if (failures.size + keys.filter(key => !failures.has(key)).length > MAX_BUCKETS) { fail(res, 429, 'RATE_LIMITED', 'Try again later'); return; }
      }
      for (const key of keys) {
        const current = failures.get(key);
        failures.set(key, { count: current && current.until > now ? current.count + 1 : 1, until: current && current.until > now ? current.until : now + WINDOW_MS });
      }
      fail(res, 401, 'INVALID_CREDENTIALS', 'Invalid username or password'); return;
    }
    for (const key of keys) failures.delete(key);
    const token = secret(); const csrf = secret(); const old = cookieValue(req);
    await db.$transaction(async tx => {
      if (old) await tx.adminSession.deleteMany({ where: { idHash: sha(old) } });
      await tx.adminSession.create({ data: { idHash: sha(token), userId: user.id, data: { csrf }, expiresAt: new Date(now + SESSION_MS) } });
      await tx.auditLog.create({ data: { actorId: user.id, action: 'ADMIN_LOGIN', targetType: 'admin_user', targetId: user.id.toString() } });
    });
    res.setHeader('Cache-Control', 'no-store');
    res.cookie(COOKIE, token, cookieOptions);
    res.json({ id: user.id.toString(), nickname: user.nickname, roles: user.roles.map(r => r.role.code), csrfToken: csrf });
  }));

  router.get('/auth/me', wrap(async (req, res) => {
    const current = await session(req);
    if (!current) { fail(res, 401, 'UNAUTHENTICATED', 'Authentication required'); return; }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ id: current.record.user.id.toString(), nickname: current.record.user.nickname, roles: current.record.user.roles.map(r => r.role.code), csrfToken: current.csrf });
  }));

  router.post('/auth/logout', wrap(async (req, res) => {
    if (!originOk(req)) { fail(res, 403, 'INVALID_ORIGIN', 'Invalid origin'); return; }
    const current = await session(req);
    if (!current) { fail(res, 401, 'UNAUTHENTICATED', 'Authentication required'); return; }
    const token = req.get('x-csrf-token') ?? '';
    if (!safeEqual(token, current.csrf)) { fail(res, 403, 'INVALID_CSRF', 'Invalid CSRF token'); return; }
    await db.$transaction(async tx => {
      await tx.adminSession.deleteMany({ where: { idHash: current.record.idHash } });
      await tx.auditLog.create({ data: { actorId: current.record.user.id, action: 'ADMIN_LOGOUT', targetType: 'admin_user', targetId: current.record.user.id.toString() } });
    });
    res.clearCookie(COOKIE, { httpOnly: true, secure: options.secureCookie, sameSite: 'lax', path: '/api/v1' });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true });
  }));
  const authorizeContent = async (req: Request, res: Response, write: boolean): Promise<bigint | null> => {
    const current = await session(req);
    if (!current) { fail(res, 401, 'UNAUTHENTICATED', 'Authentication required'); return null; }
    const roles = current.record.user.roles.map(item => item.role.code);
    if (!roles.includes('SUPER_ADMIN') && !roles.includes('CONTENT_ADMIN')) { fail(res, 403, 'FORBIDDEN', 'Permission denied'); return null; }
    if (write && !originOk(req)) { fail(res, 403, 'INVALID_ORIGIN', 'Invalid origin'); return null; }
    if (write && !safeEqual(req.get('x-csrf-token') ?? '', current.csrf)) { fail(res, 403, 'INVALID_CSRF', 'Invalid CSRF token'); return null; }
    return current.record.user.id;
  };
  router.use('/public', createPublicContentsRouter(db, options.mediaRoot));
  const authorizeQuiz = async (req: Request, res: Response, write: boolean): Promise<bigint | null> => {
    const current = await session(req);
    if (!current) { fail(res, 401, 'UNAUTHENTICATED', 'Authentication required'); return null; }
    const roles = current.record.user.roles.map(item => item.role.code);
    if (!roles.includes('SUPER_ADMIN') && !roles.includes('QUIZ_ADMIN')) { fail(res, 403, 'FORBIDDEN', 'Permission denied'); return null; }
    if (write && !originOk(req)) { fail(res, 403, 'INVALID_ORIGIN', 'Invalid origin'); return null; }
    if (write && !safeEqual(req.get('x-csrf-token') ?? '', current.csrf)) { fail(res, 403, 'INVALID_CSRF', 'Invalid CSRF token'); return null; }
    return current.record.user.id;
  };
  router.use('/admin/question-categories', createQuestionCategoriesRouter(db, authorizeQuiz));
  router.use('/admin/questions', createQuestionsRouter(db, authorizeQuiz));
  router.use('/admin/competitions', createCompetitionsRouter(db, authorizeQuiz));
  if (options.participant) router.use('/admin/results', createResultsRouter(db, authorizeQuiz, options.participant.encryptionKey));
  if (options.participant) router.use('/admin/excel', createExcelRouter(db, authorizeQuiz, options.participant));
  router.use('/admin/categories', createCategoriesRouter(db, authorizeContent));
  router.use('/admin/contents', createContentsRouter(db, authorizeContent, options.mediaRoot));
  router.use('/admin/media', createMediaRouter(db, authorizeContent, options.mediaRoot));
  router.use('/admin/home', createHomeRouter(db, authorizeContent, options.mediaRoot));
  router.get('/admin/dashboard', wrap(async (req, res) => {
    const current = await session(req);
    if (!current) { fail(res, 401, 'UNAUTHENTICATED', 'Authentication required'); return; }
    const roles = current.record.user.roles.map(item => item.role.code);
    const isSuper = roles.includes('SUPER_ADMIN');
    const canContent = isSuper || roles.includes('CONTENT_ADMIN');
    const canQuiz = isSuper || roles.includes('QUIZ_ADMIN');
    if (!canContent && !canQuiz) { fail(res, 403, 'FORBIDDEN', 'Permission denied'); return; }
    const data: { contentCount?: number; competitionCount?: number; attemptCount?: number } = {};
    if (canContent) data.contentCount = await db.content.count({ where: { status: 'PUBLISHED' } });
    if (canQuiz) {
      const [competitionCount, attemptCount] = await Promise.all([db.competition.count(), db.attempt.count()]);
      data.competitionCount = competitionCount;
      data.attemptCount = attemptCount;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(data);
  }));
  return router;
}
