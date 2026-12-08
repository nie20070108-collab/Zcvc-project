import { randomBytes } from 'node:crypto';
import { link, mkdir, open, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import multer from 'multer';
import sharp from 'sharp';
import type { PrismaClient } from '../../generated/prisma/client.js';

type Authorize = (req: Request, res: Response, write: boolean) => Promise<bigint | null>;
const fail = (res: Response, status: number, code: string, message: string) => res.status(status).json({ error: { code, message, requestId: res.locals.requestId } });
const wrap = (fn: (req: Request, res: Response) => Promise<void>): RequestHandler => (req, res, next) => { void fn(req, res).catch(next); };
export const rootDefault = fileURLToPath(new URL('../../../../../storage/uploads/', import.meta.url));
const uploader = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0, parts: 1 } }).single('file');
const allowedMime = new Map([['jpeg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp']]);
const idOf = (raw: string): bigint | null => { if (!/^[1-9][0-9]{0,19}$/.test(raw)) return null; const id = BigInt(raw); return id <= 18446744073709551615n ? id : null; };
const dto = (x: { id: bigint; mimeType: string; sizeBytes: number; width: number; height: number; createdAt: Date }) => ({ id: x.id.toString(), mimeType: x.mimeType, sizeBytes: x.sizeBytes, width: x.width, height: x.height, createdAt: x.createdAt.toISOString(), previewUrl: `/api/v1/admin/media/${x.id}/file` });

export function createMediaRouter(db: PrismaClient, authorize: Authorize, mediaRoot = rootDefault) {
  const router = Router();
  router.get('/', wrap(async (req, res) => {
    if (await authorize(req, res, false) === null) return;
    const p = req.query.page ?? '1', size = req.query.pageSize ?? '20';
    if (typeof p !== 'string' || typeof size !== 'string' || !/^[1-9][0-9]{0,5}$/.test(p) || !/^[1-9][0-9]{0,2}$/.test(size) || Number(size) > 100) { fail(res, 400, 'INVALID_PAGINATION', 'Invalid pagination'); return; }
    const page = Number(p), pageSize = Number(size);
    const [items, total] = await db.$transaction([db.media.findMany({ orderBy: { id: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }), db.media.count()]);
    res.setHeader('Cache-Control', 'no-store'); res.json({ items: items.map(dto), page, pageSize, total });
  }));
  router.get('/:id/file', wrap(async (req, res) => {
    if (await authorize(req, res, false) === null) return;
    const id = idOf(req.params.id); if (!id) { fail(res, 400, 'INVALID_INPUT', 'Invalid media ID'); return; }
    const record = await db.media.findUnique({ where: { id } });
    if (!record || !/^[a-f0-9]{64}\.webp$/.test(record.storageKey)) { fail(res, 404, 'NOT_FOUND', 'Not found'); return; }
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Cache-Control', 'private, no-store');
    res.type('image/webp');
    res.sendFile(path.join(mediaRoot, record.storageKey), error => { if (error && !res.headersSent) fail(res, 404, 'NOT_FOUND', 'Not found'); });
  }));
  router.post('/', wrap(async (req, res) => {
    const actorId = await authorize(req, res, true); if (actorId === null) return;
    await new Promise<void>((resolve, reject) => uploader(req, res, error => error ? reject(error) : resolve())).catch(error => {
      if (error instanceof multer.MulterError) { fail(res, error.code === 'LIMIT_FILE_SIZE' ? 413 : 400, 'INVALID_UPLOAD', 'Invalid upload'); return; }
      throw error;
    });
    if (res.headersSent) return;
    if (!req.file) { fail(res, 400, 'INVALID_UPLOAD', 'One image is required'); return; }
    const input = req.file.buffer;
    const jpeg = input.length >= 3 && input[0] === 0xff && input[1] === 0xd8 && input[2] === 0xff;
    const png = input.length >= 8 && input.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const webp = input.length >= 12 && input.toString('ascii', 0, 4) === 'RIFF' && input.toString('ascii', 8, 12) === 'WEBP';
    if (!(jpeg || png || webp)) { fail(res, 400, 'INVALID_IMAGE', 'Unsupported or damaged image'); return; }
    let bytes: Buffer; let width: number; let height: number;
    try {
      const image = sharp(req.file.buffer, { failOn: 'warning', limitInputPixels: 40_000_000, pages: 1 });
      const meta = await image.metadata();
      if (!meta.format || !allowedMime.has(meta.format) || allowedMime.get(meta.format) !== req.file.mimetype || !meta.width || !meta.height || (meta.pages ?? 1) !== 1) throw new Error('Invalid image');
      const result = await image.rotate().webp({ quality: 85 }).toBuffer({ resolveWithObject: true });
      bytes = result.data; width = result.info.width; height = result.info.height;
      if (bytes.length > 10 * 1024 * 1024) throw new Error('Processed image too large');
    } catch { fail(res, 400, 'INVALID_IMAGE', 'Unsupported or damaged image'); return; }
    await mkdir(mediaRoot, { recursive: true });
    const storageKey = `${randomBytes(32).toString('hex')}.webp`;
    const destination = path.join(mediaRoot, storageKey); const temporary = `${destination}.tmp`;
    let wroteTemporary = false; let renamed = false;
    try {
      const handle = await open(temporary, 'wx', 0o600);
      wroteTemporary = true;
      try { await handle.writeFile(bytes); } finally { await handle.close(); }
      await link(temporary, destination);
      renamed = true;
      await unlink(temporary);
      wroteTemporary = false;
      const record = await db.$transaction(async tx => {
        const row = await tx.media.create({ data: { storageKey, mimeType: 'image/webp', sizeBytes: bytes.length, width, height, createdBy: actorId } });
        await tx.auditLog.create({ data: { actorId, action: 'MEDIA_UPLOAD', targetType: 'media', targetId: row.id.toString() } });
        return row;
      });
      res.status(201).json(dto(record));
    } catch (error) {
      if (wroteTemporary) await unlink(temporary).catch(() => {});
      if (renamed) await unlink(destination).catch(() => {});
      throw error;
    }
  }));
  return router;
}
