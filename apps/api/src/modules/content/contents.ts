import { Router, type Request, type RequestHandler, type Response } from 'express';
import path from 'node:path';
import { stat } from 'node:fs/promises';
import { rootDefault } from './media.js';
import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import { normalizeDocument, plainTextDocument, documentText } from './document.js';

type Authorize = (req: Request, res: Response, write: boolean) => Promise<bigint | null>;
const fail = (res: Response, status: number, code: string, message: string) => res.status(status).json({ error: { code, message, requestId: res.locals.requestId } });
const wrap = (fn: (req: Request, res: Response) => Promise<void>): RequestHandler => (req, res, next) => { void fn(req, res).catch(next); };
const idOf = (raw: unknown): bigint | null => {
  if (typeof raw !== 'string' || !/^[1-9][0-9]{0,19}$/.test(raw)) return null;
  const id = BigInt(raw); return id <= 18446744073709551615n ? id : null;
};
const isDuplicate = (err: unknown) => typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2002';
type Input = { slug: string; categoryId: bigint; title: string; summary: string; bodyDoc: Prisma.InputJsonValue; coverMediaId: bigint | null | undefined };
function parseInput(raw: unknown): Input | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const x = raw as Record<string, unknown>; const categoryId = idOf(x.categoryId);
  const coverMediaId = x.coverMediaId === undefined ? undefined : x.coverMediaId === null ? null : idOf(x.coverMediaId);
  if (x.coverMediaId !== undefined && x.coverMediaId !== null && !coverMediaId) return null;
  const bodyDoc = x.bodyDoc !== undefined ? normalizeDocument(x.bodyDoc) : typeof x.body === 'string' && [...x.body].length <= 20000 ? plainTextDocument(x.body) : null;
  if (!categoryId || typeof x.slug !== 'string' || x.slug.length > 120 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(x.slug) ||
      typeof x.title !== 'string' || !x.title.trim() || [...x.title.trim()].length > 120 ||
      typeof x.summary !== 'string' || [...x.summary].length > 300 ||
      !bodyDoc) return null;
  return { slug: x.slug, categoryId, title: x.title.trim(), summary: x.summary, bodyDoc, coverMediaId };
}

export function createContentsRouter(db: PrismaClient, authorize: Authorize, mediaRoot = rootDefault) {
  const router = Router();
  router.get('/', wrap(async (req, res) => {
    if (await authorize(req, res, false) === null) return;
    const p = req.query.page ?? '1', size = req.query.pageSize ?? '20';
    if (typeof p !== 'string' || typeof size !== 'string' || !/^[1-9][0-9]{0,5}$/.test(p) || !/^[1-9][0-9]{0,2}$/.test(size) || Number(size) > 100) { fail(res, 400, 'INVALID_PAGINATION', 'Invalid pagination'); return; }
    const page = Number(p), pageSize = Number(size);
    const [items, total] = await db.$transaction([
      db.content.findMany({ orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * pageSize, take: pageSize, include: { category: true, versions: { orderBy: { version: 'desc' }, take: 1, select: { title: true, version: true } } } }),
      db.content.count(),
    ]);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ items: items.map(x => ({ id: x.id.toString(), slug: x.slug, categoryName: x.category.name, status: x.status, title: x.versions[0]?.title ?? '', version: x.versions[0]?.version ?? 0, updatedAt: x.updatedAt.toISOString() })), page, pageSize, total });
  }));
  router.get('/:id', wrap(async (req, res) => {
    if (await authorize(req, res, false) === null) return;
    const id = idOf(req.params.id); if (!id) { fail(res, 400, 'INVALID_INPUT', 'Invalid ID'); return; }
    const row = await db.content.findUnique({ where: { id }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } });
    if (!row || !row.versions.length) { fail(res, 404, 'NOT_FOUND', 'Not found'); return; }
    const v = row.versions[0]; res.setHeader('Cache-Control', 'no-store');
    res.json({ id: row.id.toString(), slug: row.slug, categoryId: row.categoryId.toString(), status: row.status, title: v.title, summary: v.summary ?? '', body: documentText(v.bodyJson), bodyDoc: normalizeDocument(v.bodyJson), coverMediaId: v.coverMediaId?.toString() ?? null, version: v.version });
  }));
  router.post('/', wrap(async (req, res) => {
    const actorId = await authorize(req, res, true); if (actorId === null) return;
    const input = parseInput(req.body); if (!input) { fail(res, 400, 'INVALID_INPUT', 'Invalid content'); return; }
    try {
      const result = await db.$transaction(async tx => {
        const cat = await tx.contentCategory.findFirst({ where: { id: input.categoryId, status: 'ACTIVE' } });
        if (!cat) return null;
        if (input.coverMediaId && !await tx.media.findUnique({ where: { id: input.coverMediaId } })) return 'invalid_media' as const;
        const row = await tx.content.create({ data: { slug: input.slug, categoryId: input.categoryId, createdBy: actorId, versions: { create: { version: 1, title: input.title, summary: input.summary, bodyJson: input.bodyDoc, coverMediaId: input.coverMediaId ?? null, createdBy: actorId } } }, include: { versions: true } });
        if (input.coverMediaId) await tx.mediaReference.create({ data: { mediaId: input.coverMediaId, entityType: 'content', entityId: row.id, versionId: row.versions[0].id } });
        await tx.auditLog.create({ data: { actorId, action: 'CONTENT_CREATE', targetType: 'content', targetId: row.id.toString() } });
        return row;
      });
      if (!result) { fail(res, 400, 'INVALID_CATEGORY', 'Category is unavailable'); return; }
      if (result === 'invalid_media') { fail(res, 400, 'INVALID_MEDIA', 'Media is unavailable'); return; }
      res.status(201).json({ id: result.id.toString(), version: 1, status: result.status });
    } catch (err) { if (isDuplicate(err)) { fail(res, 409, 'SLUG_EXISTS', 'Content slug already exists'); return; } throw err; }
  }));
  router.put('/:id', wrap(async (req, res) => {
    const actorId = await authorize(req, res, true); if (actorId === null) return;
    const id = idOf(req.params.id), input = parseInput(req.body), expectedVersion = req.body?.expectedVersion;
    if (!id || !input || typeof expectedVersion !== 'number' || !Number.isInteger(expectedVersion) || expectedVersion < 1 || expectedVersion >= 2147483647) { fail(res, 400, 'INVALID_INPUT', 'Invalid content'); return; }
    try {
      const outcome = await db.$transaction(async tx => {
        const locked = await tx.$queryRaw<Array<{ id: bigint }>>`SELECT id FROM contents WHERE id = ${id} FOR UPDATE`;
        if (!locked.length) return { kind: 'missing' as const };
        const current = await tx.content.findUniqueOrThrow({ where: { id } });
        const latest = await tx.contentVersion.findFirst({ where: { contentId: id }, orderBy: { version: 'desc' } });
        if (!latest || latest.version !== expectedVersion) return { kind: 'conflict' as const };
        if (current.status === 'PUBLISHED' && (current.slug !== input.slug || current.categoryId !== input.categoryId)) return { kind: 'locked' as const };
        if (!await tx.contentCategory.findFirst({ where: { id: input.categoryId, status: 'ACTIVE' } })) return { kind: 'category' as const };
        const coverMediaId = input.coverMediaId === undefined ? latest.coverMediaId : input.coverMediaId;
        if (coverMediaId && !await tx.media.findUnique({ where: { id: coverMediaId } })) return { kind: 'media' as const };
        await tx.content.update({ where: { id }, data: { slug: input.slug, categoryId: input.categoryId } });
        const version = await tx.contentVersion.create({ data: { contentId: id, version: latest.version + 1, title: input.title, summary: input.summary, bodyJson: input.bodyDoc, coverMediaId, createdBy: actorId } });
        if (coverMediaId) await tx.mediaReference.create({ data: { mediaId: coverMediaId, entityType: 'content', entityId: id, versionId: version.id } });
        await tx.auditLog.create({ data: { actorId, action: 'CONTENT_UPDATE', targetType: 'content', targetId: id.toString() } });
        return { kind: 'ok' as const, version: version.version };
      });
      if (outcome.kind === 'missing') { fail(res, 404, 'NOT_FOUND', 'Not found'); return; }
      if (outcome.kind === 'conflict') { fail(res, 409, 'VERSION_CONFLICT', 'Content has changed'); return; }
      if (outcome.kind === 'locked') { fail(res, 409, 'PUBLISHED_FIELDS_LOCKED', 'Published slug and category are locked'); return; }
      if (outcome.kind === 'media') { fail(res, 400, 'INVALID_MEDIA', 'Media is unavailable'); return; }
      if (outcome.kind === 'category') { fail(res, 400, 'INVALID_CATEGORY', 'Category is unavailable'); return; }
      res.json({ id: id.toString(), version: outcome.version });
    } catch (err) { if (isDuplicate(err)) { fail(res, 409, 'SLUG_EXISTS', 'Content slug already exists'); return; } throw err; }
  }));
  router.post('/:id/publish', wrap(async (req, res) => {
    const actorId = await authorize(req, res, true); if (actorId === null) return;
    const id = idOf(req.params.id), expectedVersion = req.body?.expectedVersion;
    if (!id || typeof expectedVersion !== 'number' || !Number.isInteger(expectedVersion) || expectedVersion < 1) { fail(res, 400, 'INVALID_INPUT', 'Invalid content'); return; }
    const outcome = await db.$transaction(async tx => {
      const locked = await tx.$queryRaw<Array<{ id: bigint }>>`SELECT id FROM contents WHERE id = ${id} FOR UPDATE`;
      if (!locked.length) return 'missing' as const;
      const item = await tx.content.findUniqueOrThrow({ where: { id }, include: { category: true, versions: { orderBy: { version: 'desc' }, take: 1, include: { coverMedia: true } } } });
      const version = item.versions[0];
      if (!version || version.version !== expectedVersion) return 'conflict' as const;
      if (item.category.status !== 'ACTIVE' || !version.title.trim() || !documentText(version.bodyJson).trim() || !version.coverMedia || !/^[a-f0-9]{64}\.webp$/.test(version.coverMedia.storageKey)) return 'invalid' as const;
      try { const file = await stat(path.join(mediaRoot, version.coverMedia.storageKey)); if (!file.isFile()) return 'invalid' as const; } catch { return 'invalid' as const; }
      await tx.content.update({ where: { id }, data: { status: 'PUBLISHED', publishedVersionId: version.id, publishedAt: new Date() } });
      await tx.auditLog.create({ data: { actorId, action: 'CONTENT_PUBLISH', targetType: 'content', targetId: id.toString(), metadata: { version: version.version } } });
      return 'ok' as const;
    });
    if (outcome === 'missing') { fail(res, 404, 'NOT_FOUND', 'Not found'); return; }
    if (outcome === 'conflict') { fail(res, 409, 'VERSION_CONFLICT', 'Content has changed'); return; }
    if (outcome === 'invalid') { fail(res, 400, 'PUBLISH_INVALID', 'Active category, title, body and valid cover required'); return; }
    res.json({ id: id.toString(), status: 'PUBLISHED', version: expectedVersion });
  }));
  router.post('/:id/unpublish', wrap(async (req, res) => {
    const actorId = await authorize(req, res, true); if (actorId === null) return;
    const id = idOf(req.params.id); if (!id) { fail(res, 400, 'INVALID_INPUT', 'Invalid ID'); return; }
    const result = await db.$transaction(async tx => {
      const locked = await tx.$queryRaw<Array<{ id: bigint }>>`SELECT id FROM contents WHERE id = ${id} FOR UPDATE`;
      if (!locked.length) return 'missing' as const;
      const row = await tx.content.findUniqueOrThrow({ where: { id } });
      if (row.status !== 'PUBLISHED') return 'invalid' as const;
      await tx.content.update({ where: { id }, data: { status: 'OFFLINE' } });
      await tx.auditLog.create({ data: { actorId, action: 'CONTENT_UNPUBLISH', targetType: 'content', targetId: id.toString() } });
      return 'ok' as const;
    });
    if (result === 'missing') { fail(res, 404, 'NOT_FOUND', 'Not found'); return; }
    if (result === 'invalid') { fail(res, 409, 'INVALID_STATUS', 'Content is not published'); return; }
    res.json({ id: id.toString(), status: 'OFFLINE' });
  }));
  return router;
}
