import { Router, type Request, type RequestHandler, type Response } from 'express';
import path from 'node:path';
import type { PrismaClient } from '../../generated/prisma/client.js';
import { rootDefault } from './media.js';
import { defaultHome, parseHome } from './home.js';
import { normalizeDocument, documentText } from './document.js';
const fail = (res: Response, status: number, code: string, message: string) => res.status(status).json({ error: { code, message, requestId: res.locals.requestId } });
const wrap = (fn: (req: Request, res: Response) => Promise<void>): RequestHandler => (req, res, next) => { void fn(req, res).catch(next); };
const idOf = (raw: string): bigint | null => { if (!/^[1-9][0-9]{0,19}$/.test(raw)) return null; const id = BigInt(raw); return id <= 18446744073709551615n ? id : null; };

export function createPublicContentsRouter(db: PrismaClient, mediaRoot = rootDefault) {
  const router = Router();
  router.get('/home', wrap(async (_req, res) => {
    const site = await db.siteConfig.findUnique({ where: { id: 1 }, include: { publishedVersion: true } });
    const config = parseHome(site?.publishedVersion?.configJson) ?? defaultHome;
    res.json({ heroTitle: config.heroTitle, heroSubtitle: config.heroSubtitle, description: config.description, heroImageUrl: config.heroMediaId ? `/api/v1/public/media/${config.heroMediaId}` : null, showFeatured: config.showFeatured, showQuiz: config.showQuiz });
  }));
  router.get('/contents', wrap(async (req, res) => {
    const p = req.query.page ?? '1', size = req.query.pageSize ?? '20';
    if (typeof p !== 'string' || typeof size !== 'string' || !/^[1-9][0-9]{0,5}$/.test(p) || !/^[1-9][0-9]{0,2}$/.test(size) || Number(size) > 100) { fail(res, 400, 'INVALID_PAGINATION', 'Invalid pagination'); return; }
    const page = Number(p), pageSize = Number(size);
    const where = { status: 'PUBLISHED' as const, publishedVersionId: { not: null } };
    const [items, total] = await db.$transaction([
      db.content.findMany({ where, orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * pageSize, take: pageSize, include: { category: true, publishedVersion: true } }),
      db.content.count({ where }),
    ]);
    res.json({ items: items.filter(x => x.publishedVersion).map(x => ({ slug: x.slug, title: x.publishedVersion!.title, summary: x.publishedVersion!.summary ?? '', category: x.category.name, coverUrl: x.publishedVersion!.coverMediaId ? `/api/v1/public/media/${x.publishedVersion!.coverMediaId}` : null, publishedAt: x.publishedAt?.toISOString() ?? null })), page, pageSize, total });
  }));
  router.get('/contents/:slug', wrap(async (req, res) => {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(req.params.slug) || req.params.slug.length > 120) { fail(res, 404, 'NOT_FOUND', 'Not found'); return; }
    const item = await db.content.findFirst({ where: { slug: req.params.slug, status: 'PUBLISHED', publishedVersionId: { not: null } }, include: { category: true, publishedVersion: true } });
    if (!item?.publishedVersion) { fail(res, 404, 'NOT_FOUND', 'Not found'); return; }
    const v = item.publishedVersion;
    res.json({ slug: item.slug, title: v.title, summary: v.summary ?? '', body: documentText(v.bodyJson), bodyDoc: normalizeDocument(v.bodyJson), category: item.category.name, coverUrl: v.coverMediaId ? `/api/v1/public/media/${v.coverMediaId}` : null, publishedAt: item.publishedAt?.toISOString() ?? null });
  }));
  router.get('/media/:id', wrap(async (req, res) => {
    const id = idOf(req.params.id); if (!id) { fail(res, 404, 'NOT_FOUND', 'Not found'); return; }
    const [visible, site] = await Promise.all([
      db.content.findFirst({ where: { status: 'PUBLISHED', publishedVersion: { is: { coverMediaId: id } } }, select: { id: true } }),
      db.siteConfig.findUnique({ where: { id: 1 }, include: { publishedVersion: true } }),
    ]);
    const home = parseHome(site?.publishedVersion?.configJson);
    if (!visible && home?.heroMediaId !== id.toString()) { fail(res, 404, 'NOT_FOUND', 'Not found'); return; }
    const media = await db.media.findUnique({ where: { id } });
    if (!media || !/^[a-f0-9]{64}\.webp$/.test(media.storageKey)) { fail(res, 404, 'NOT_FOUND', 'Not found'); return; }
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Cache-Control', 'no-store'); res.type('image/webp');
    res.sendFile(path.join(mediaRoot, media.storageKey), error => { if (error && !res.headersSent) fail(res, 404, 'NOT_FOUND', 'Not found'); });
  }));
  return router;
}
