import { Router, type Request, type Response, type RequestHandler } from 'express';
import type { PrismaClient } from '../../generated/prisma/client.js';

type Authorize = (req: Request, res: Response, write: boolean) => Promise<bigint | null>;
const sendError = (res: Response, status: number, code: string, message: string) => res.status(status).json({ error: { code, message, requestId: res.locals.requestId } });
const wrap = (fn: (req: Request, res: Response) => Promise<void>): RequestHandler => (req, res, next) => { void fn(req, res).catch(next); };
const asId = (raw: string): bigint | null => {
  if (!/^[1-9][0-9]{0,19}$/.test(raw)) return null;
  const id = BigInt(raw);
  return id <= 18446744073709551615n ? id : null;
};
const dto = (row: { id: bigint; name: string; slug: string; status: string; sortOrder: number }) => ({ ...row, id: row.id.toString() });
const duplicate = (error: unknown) => typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';

function parseBody(input: unknown): { name: string; slug: string; sortOrder: number; status: 'ACTIVE' | 'DISABLED' } | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const b = input as Record<string, unknown>;
  if (typeof b.name !== 'string' || !b.name.trim() || [...b.name.trim()].length > 100 ||
      typeof b.slug !== 'string' || b.slug.length > 120 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(b.slug) ||
      typeof b.sortOrder !== 'number' || !Number.isInteger(b.sortOrder) || b.sortOrder < 0 || b.sortOrder > 1000000 ||
      (b.status !== 'ACTIVE' && b.status !== 'DISABLED')) return null;
  return { name: b.name.trim(), slug: b.slug, sortOrder: b.sortOrder, status: b.status };
}

export function createCategoriesRouter(db: PrismaClient, authorize: Authorize) {
  const router = Router();
  router.get('/', wrap(async (req, res) => {
    if (await authorize(req, res, false) === null) return;
    const pageRaw = req.query.page ?? '1'; const sizeRaw = req.query.pageSize ?? '20';
    if (typeof pageRaw !== 'string' || typeof sizeRaw !== 'string' || !/^[1-9][0-9]{0,5}$/.test(pageRaw) || !/^[1-9][0-9]{0,2}$/.test(sizeRaw)) { sendError(res, 400, 'INVALID_PAGINATION', 'Invalid pagination'); return; }
    const page = Number(pageRaw), pageSize = Number(sizeRaw);
    if (pageSize > 100) { sendError(res, 400, 'INVALID_PAGINATION', 'Invalid pagination'); return; }
    const [items, total] = await db.$transaction([
      db.contentCategory.findMany({ orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], skip: (page - 1) * pageSize, take: pageSize }),
      db.contentCategory.count(),
    ]);
    res.setHeader('Cache-Control', 'no-store'); res.json({ items: items.map(dto), page, pageSize, total });
  }));
  router.post('/', wrap(async (req, res) => {
    const actorId = await authorize(req, res, true); if (actorId === null) return;
    const data = parseBody(req.body); if (!data) { sendError(res, 400, 'INVALID_INPUT', 'Invalid category'); return; }
    try {
      const category = await db.$transaction(async tx => {
        const row = await tx.contentCategory.create({ data });
        await tx.auditLog.create({ data: { actorId, action: 'CATEGORY_CREATE', targetType: 'content_category', targetId: row.id.toString() } });
        return row;
      });
      res.status(201).json(dto(category));
    } catch (error) { if (duplicate(error)) { sendError(res, 409, 'SLUG_EXISTS', 'Category slug already exists'); return; } throw error; }
  }));
  router.put('/:id', wrap(async (req, res) => {
    const actorId = await authorize(req, res, true); if (actorId === null) return;
    const id = asId(req.params.id); const data = parseBody(req.body);
    if (!id || !data) { sendError(res, 400, 'INVALID_INPUT', 'Invalid category'); return; }
    try {
      const result = await db.$transaction(async tx => {
        const updated = await tx.contentCategory.updateMany({ where: { id }, data });
        if (!updated.count) return null;
        const row = await tx.contentCategory.findUniqueOrThrow({ where: { id } });
        await tx.auditLog.create({ data: { actorId, action: 'CATEGORY_UPDATE', targetType: 'content_category', targetId: id.toString() } });
        return row;
      });
      if (!result) { sendError(res, 404, 'NOT_FOUND', 'Not found'); return; }
      res.json(dto(result));
    } catch (error) { if (duplicate(error)) { sendError(res, 409, 'SLUG_EXISTS', 'Category slug already exists'); return; } throw error; }
  }));
  return router;
}
