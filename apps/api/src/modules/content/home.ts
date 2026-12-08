import { Router, type Request, type RequestHandler, type Response } from 'express';
import path from 'node:path';
import { stat } from 'node:fs/promises';
import type { PrismaClient } from '../../generated/prisma/client.js';
import { rootDefault } from './media.js';
type Authorize = (req: Request, res: Response, write: boolean) => Promise<bigint | null>;
type HomeConfig = { heroTitle: string; heroSubtitle: string; description: string; heroMediaId: string | null; showFeatured: boolean; showQuiz: boolean };
export const defaultHome: HomeConfig = { heroTitle: '山海有情', heroSubtitle: '福见人文', description: '从山海风光到千年文脉，一起发现福建的文化故事与独特风景。', heroMediaId: null, showFeatured: true, showQuiz: true };
const fail = (res: Response, status: number, code: string, message: string) => res.status(status).json({ error: { code, message, requestId: res.locals.requestId } });
const wrap = (fn: (req: Request, res: Response) => Promise<void>): RequestHandler => (req, res, next) => { void fn(req, res).catch(next); };
const idOf = (raw: unknown): bigint | null => { if (typeof raw !== 'string' || !/^[1-9][0-9]{0,19}$/.test(raw)) return null; const id = BigInt(raw); return id <= 18446744073709551615n ? id : null; };
export function parseHome(raw: unknown): HomeConfig | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const x = raw as Record<string, unknown>;
  if (typeof x.heroTitle !== 'string' || !x.heroTitle.trim() || [...x.heroTitle].length > 20 || typeof x.heroSubtitle !== 'string' || !x.heroSubtitle.trim() || [...x.heroSubtitle].length > 20 || typeof x.description !== 'string' || [...x.description].length > 300 || typeof x.showFeatured !== 'boolean' || typeof x.showQuiz !== 'boolean' || (x.heroMediaId !== null && !idOf(x.heroMediaId))) return null;
  return { heroTitle: x.heroTitle.trim(), heroSubtitle: x.heroSubtitle.trim(), description: x.description, heroMediaId: x.heroMediaId as string | null, showFeatured: x.showFeatured, showQuiz: x.showQuiz };
}
export function createHomeRouter(db: PrismaClient, authorize: Authorize, mediaRoot = rootDefault) {
  const router = Router();
  router.get('/', wrap(async (req, res) => {
    if (await authorize(req, res, false) === null) return;
    const [draft, site] = await db.$transaction([db.siteConfigVersion.findFirst({ orderBy: { id: 'desc' } }), db.siteConfig.findUnique({ where: { id: 1 } })]);
    res.setHeader('Cache-Control', 'no-store'); res.json({ config: parseHome(draft?.configJson) ?? defaultHome, draftId: draft?.id.toString() ?? null, publishedId: site?.publishedVersionId?.toString() ?? null });
  }));
  router.put('/', wrap(async (req, res) => {
    const actorId = await authorize(req, res, true); if (actorId === null) return;
    const config = parseHome(req.body?.config); const expected = req.body?.expectedDraftId;
    if (!config || (expected !== null && !idOf(expected))) { fail(res, 400, 'INVALID_INPUT', 'Invalid home configuration'); return; }
    const outcome = await db.$transaction(async tx => {
      await tx.siteConfig.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
      await tx.$queryRaw`SELECT id FROM site_config WHERE id = 1 FOR UPDATE`;
      const latest = await tx.siteConfigVersion.findFirst({ orderBy: { id: 'desc' } });
      if ((latest?.id.toString() ?? null) !== expected) return { kind: 'conflict' as const };
      if (config.heroMediaId && !await tx.media.findUnique({ where: { id: BigInt(config.heroMediaId) } })) return { kind: 'media' as const };
      const version = await tx.siteConfigVersion.create({ data: { configJson: config, createdBy: actorId } });
      if (config.heroMediaId) await tx.mediaReference.create({ data: { mediaId: BigInt(config.heroMediaId), entityType: 'home', entityId: 1n, versionId: version.id } });
      await tx.auditLog.create({ data: { actorId, action: 'HOME_SAVE', targetType: 'site_config', targetId: '1' } });
      return { kind: 'ok' as const, id: version.id.toString() };
    });
    if (outcome.kind === 'conflict') { fail(res, 409, 'VERSION_CONFLICT', 'Home configuration changed'); return; }
    if (outcome.kind === 'media') { fail(res, 400, 'INVALID_MEDIA', 'Media is unavailable'); return; }
    res.json({ draftId: outcome.id });
  }));
  router.post('/publish', wrap(async (req, res) => {
    const actorId = await authorize(req, res, true); if (actorId === null) return;
    const expected = idOf(req.body?.expectedDraftId); if (!expected) { fail(res, 400, 'INVALID_INPUT', 'Invalid draft'); return; }
    const result = await db.$transaction(async tx => {
      const locked = await tx.$queryRaw<Array<{ id: number }>>`SELECT id FROM site_config WHERE id = 1 FOR UPDATE`;
      if (!locked.length) return 'missing' as const;
      const draft = await tx.siteConfigVersion.findFirst({ orderBy: { id: 'desc' } });
      if (!draft || draft.id !== expected) return 'conflict' as const;
      const config = parseHome(draft.configJson); if (!config) return 'invalid' as const;
      if (config.heroMediaId) {
        const media = await tx.media.findUnique({ where: { id: BigInt(config.heroMediaId) } });
        if (!media || !/^[a-f0-9]{64}\.webp$/.test(media.storageKey)) return 'invalid' as const;
        try { if (!(await stat(path.join(mediaRoot, media.storageKey))).isFile()) return 'invalid' as const; } catch { return 'invalid' as const; }
      }
      await tx.siteConfig.update({ where: { id: 1 }, data: { publishedVersionId: draft.id } });
      await tx.siteConfigVersion.update({ where: { id: draft.id }, data: { publishedAt: new Date() } });
      await tx.auditLog.create({ data: { actorId, action: 'HOME_PUBLISH', targetType: 'site_config', targetId: '1', metadata: { versionId: draft.id.toString() } } });
      return 'ok' as const;
    });
    if (result === 'missing') { fail(res, 404, 'NOT_FOUND', 'Draft not found'); return; }
    if (result === 'conflict') { fail(res, 409, 'VERSION_CONFLICT', 'Home configuration changed'); return; }
    if (result === 'invalid') { fail(res, 400, 'INVALID_INPUT', 'Invalid home configuration'); return; }
    res.json({ publishedId: expected.toString() });
  }));
  return router;
}
