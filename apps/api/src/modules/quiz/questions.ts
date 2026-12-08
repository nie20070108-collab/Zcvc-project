import { Router, type Request, type RequestHandler, type Response } from 'express';
import type { PrismaClient } from '../../generated/prisma/client.js';
type Authorize = (req: Request, res: Response, write: boolean) => Promise<bigint | null>;
const fail = (res: Response, status: number, code: string, message: string) => res.status(status).json({ error: { code, message, requestId: res.locals.requestId } });
const wrap = (fn: (req: Request, res: Response) => Promise<void>): RequestHandler => (req, res, next) => { void fn(req, res).catch(next); };
const idOf = (raw: unknown): bigint | null => { if (typeof raw !== 'string' || !/^[1-9][0-9]{0,19}$/.test(raw)) return null; const id = BigInt(raw); return id <= 18446744073709551615n ? id : null; };
type Kind = 'SINGLE' | 'MULTIPLE' | 'TRUE_FALSE';
type QuestionInput = { categoryId: bigint; type: Kind; title: string; analysis: string; status: 'ACTIVE' | 'DISABLED'; options: Array<{ content: string; isCorrect: boolean; sortOrder: number }> };
export function questionInput(raw: unknown): QuestionInput | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const x = raw as Record<string, unknown>, categoryId = idOf(x.categoryId);
  if (!categoryId || !['SINGLE', 'MULTIPLE', 'TRUE_FALSE'].includes(String(x.type)) || typeof x.title !== 'string' || !x.title.trim() || [...x.title.trim()].length > 2000 || typeof x.analysis !== 'string' || [...x.analysis].length > 5000 || !['ACTIVE', 'DISABLED'].includes(String(x.status)) || !Array.isArray(x.options) || x.options.length < 2 || x.options.length > 10) return null;
  const options: QuestionInput['options'] = [];
  for (const [index, value] of x.options.entries()) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const o = value as Record<string, unknown>;
    if (typeof o.content !== 'string' || !o.content.trim() || [...o.content.trim()].length > 500 || typeof o.isCorrect !== 'boolean') return null;
    options.push({ content: o.content.trim(), isCorrect: o.isCorrect, sortOrder: index });
  }
  if (new Set(options.map(o => o.content)).size !== options.length) return null;
  const count = options.filter(o => o.isCorrect).length;
  if ((x.type === 'SINGLE' || x.type === 'TRUE_FALSE') && count !== 1) return null;
  if (x.type === 'MULTIPLE' && count < 2) return null;
  if (x.type === 'TRUE_FALSE' && (options.length !== 2 || options[0].content !== '正确' || options[1].content !== '错误')) return null;
  return { categoryId, type: x.type as Kind, title: x.title.trim(), analysis: x.analysis, status: x.status as 'ACTIVE' | 'DISABLED', options };
}
export function createQuestionCategoriesRouter(db: PrismaClient, authorize: Authorize) {
  const router = Router();
  router.get('/', wrap(async (req, res) => {
    if (await authorize(req, res, false) === null) return;
    const items = await db.questionCategory.findMany({ orderBy: { id: 'asc' }, take: 500, include: { _count: { select: { questions: true } } } });
    res.setHeader('Cache-Control', 'no-store'); res.json({ items: items.map(x => ({ id: x.id.toString(), name: x.name, status: x.status, questionCount: x._count.questions })) });
  }));
  router.post('/', wrap(async (req, res) => {
    const actorId = await authorize(req, res, true); if (actorId === null) return;
    const name = req.body?.name;
    if (typeof name !== 'string' || !name.trim() || [...name.trim()].length > 100) { fail(res, 400, 'INVALID_INPUT', 'Invalid category'); return; }
    const row = await db.$transaction(async tx => {
      const item = await tx.questionCategory.create({ data: { name: name.trim() } });
      await tx.auditLog.create({ data: { actorId, action: 'QUESTION_CATEGORY_CREATE', targetType: 'question_category', targetId: item.id.toString() } }); return item;
    });
    res.status(201).json({ ...row, id: row.id.toString() });
  }));
  router.put('/:id', wrap(async (req, res) => {
    const actorId = await authorize(req, res, true); if (actorId === null) return;
    const id = idOf(req.params.id), { name, status } = req.body ?? {};
    if (!id || typeof name !== 'string' || !name.trim() || [...name.trim()].length > 100 || !['ACTIVE', 'DISABLED'].includes(status)) { fail(res, 400, 'INVALID_INPUT', 'Invalid category'); return; }
    const item = await db.$transaction(async tx => {
      const result = await tx.questionCategory.updateMany({ where: { id }, data: { name: name.trim(), status } }); if (!result.count) return null;
      await tx.auditLog.create({ data: { actorId, action: 'QUESTION_CATEGORY_UPDATE', targetType: 'question_category', targetId: id.toString() } });
      return tx.questionCategory.findUniqueOrThrow({ where: { id } });
    });
    if (!item) { fail(res, 404, 'NOT_FOUND', 'Not found'); return; }
    res.json({ ...item, id: item.id.toString() });
  }));
  router.delete('/:id', wrap(async (req, res) => {
    const actorId = await authorize(req, res, true); if (actorId === null) return;
    const id = idOf(req.params.id); if (!id) { fail(res, 400, 'INVALID_INPUT', 'Invalid ID'); return; }
    const result = await db.$transaction(async tx => {
      const rows = await tx.$queryRaw<Array<{ id: bigint }>>`SELECT id FROM question_categories WHERE id = ${id} FOR UPDATE`;
      if (!rows.length) return 'missing' as const;
      const questions = await tx.$queryRaw<Array<{ id: bigint }>>`SELECT id FROM questions WHERE category_id = ${id} ORDER BY id FOR UPDATE`;
      const ids = questions.map(q => q.id);
      if (ids.length && await tx.competitionQuestion.count({ where: { sourceQuestionId: { in: ids } } })) return 'in_use' as const;
      await tx.question.deleteMany({ where: { categoryId: id } });
      await tx.questionCategory.delete({ where: { id } });
      await tx.auditLog.create({ data: { actorId, action: 'QUESTION_CATEGORY_DELETE', targetType: 'question_category', targetId: id.toString(), metadata: { questionCount: ids.length } } });
      return 'ok' as const;
    });
    if (result === 'missing') { fail(res, 404, 'NOT_FOUND', 'Not found'); return; }
    if (result === 'in_use') { fail(res, 409, 'QUESTION_IN_USE', 'A question is used by a competition'); return; }
    res.json({ ok: true });
  }));
  return router;
}
export function createQuestionsRouter(db: PrismaClient, authorize: Authorize) {
  const router = Router();
  router.get('/', wrap(async (req, res) => {
    if (await authorize(req, res, false) === null) return;
    const p = req.query.page ?? '1', size = req.query.pageSize ?? '20';
    if (typeof p !== 'string' || typeof size !== 'string' || !/^[1-9][0-9]{0,5}$/.test(p) || !/^[1-9][0-9]{0,2}$/.test(size) || Number(size) > 100) { fail(res, 400, 'INVALID_PAGINATION', 'Invalid pagination'); return; }
    const page = Number(p), pageSize = Number(size);
    const categoryId = req.query.categoryId === undefined || req.query.categoryId === '' ? undefined : idOf(req.query.categoryId);
    if (categoryId === null) { fail(res, 400, 'INVALID_INPUT', 'Invalid category ID'); return; }
    const where = categoryId ? { categoryId } : {};
    const [items, total] = await db.$transaction([db.question.findMany({ where, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * pageSize, take: pageSize, include: { category: true } }), db.question.count({ where })]);
    res.setHeader('Cache-Control', 'no-store'); res.json({ items: items.map(q => ({ id: q.id.toString(), title: q.title, type: q.type, status: q.status, categoryName: q.category.name, version: q.version })), page, pageSize, total });
  }));
  router.get('/:id', wrap(async (req, res) => {
    if (await authorize(req, res, false) === null) return;
    const id = idOf(req.params.id); if (!id) { fail(res, 400, 'INVALID_INPUT', 'Invalid ID'); return; }
    const q = await db.question.findUnique({ where: { id }, include: { options: { orderBy: { sortOrder: 'asc' } } } });
    if (!q) { fail(res, 404, 'NOT_FOUND', 'Not found'); return; }
    res.setHeader('Cache-Control', 'no-store'); res.json({ id: q.id.toString(), categoryId: q.categoryId.toString(), type: q.type, title: q.title, analysis: q.analysis ?? '', status: q.status, version: q.version, options: q.options.map(o => ({ content: o.content, isCorrect: o.isCorrect })) });
  }));
  router.post('/', wrap(async (req, res) => {
    const actorId = await authorize(req, res, true); if (actorId === null) return;
    const data = questionInput(req.body); if (!data) { fail(res, 400, 'INVALID_QUESTION', 'Invalid question or answers'); return; }
    const result = await db.$transaction(async tx => {
      const cats = await tx.$queryRaw<Array<{ status: string }>>`SELECT status FROM question_categories WHERE id = ${data.categoryId} FOR UPDATE`;
      if (!cats.length || cats[0].status !== 'ACTIVE') return null;
      const row = await tx.question.create({ data: { categoryId: data.categoryId, type: data.type, title: data.title, analysis: data.analysis, status: data.status, createdBy: actorId, options: { create: data.options } } });
      await tx.auditLog.create({ data: { actorId, action: 'QUESTION_CREATE', targetType: 'question', targetId: row.id.toString() } }); return row;
    });
    if (!result) { fail(res, 400, 'INVALID_CATEGORY', 'Category is unavailable'); return; }
    res.status(201).json({ id: result.id.toString(), version: result.version });
  }));
  router.delete('/:id', wrap(async (req, res) => {
    const actorId = await authorize(req, res, true); if (actorId === null) return;
    const id = idOf(req.params.id); if (!id) { fail(res, 400, 'INVALID_INPUT', 'Invalid ID'); return; }
    const result = await db.$transaction(async tx => {
      const rows = await tx.$queryRaw<Array<{ id: bigint }>>`SELECT id FROM questions WHERE id = ${id} FOR UPDATE`;
      if (!rows.length) return 'missing' as const;
      if (await tx.competitionQuestion.count({ where: { sourceQuestionId: id } })) return 'in_use' as const;
      await tx.question.delete({ where: { id } });
      await tx.auditLog.create({ data: { actorId, action: 'QUESTION_DELETE', targetType: 'question', targetId: id.toString() } });
      return 'ok' as const;
    });
    if (result === 'missing') { fail(res, 404, 'NOT_FOUND', 'Not found'); return; }
    if (result === 'in_use') { fail(res, 409, 'QUESTION_IN_USE', 'Question is used by a competition'); return; }
    res.json({ ok: true });
  }));
  router.put('/:id', wrap(async (req, res) => {
    const actorId = await authorize(req, res, true); if (actorId === null) return;
    const id = idOf(req.params.id), data = questionInput(req.body), expected = req.body?.expectedVersion;
    if (!id || !data || typeof expected !== 'number' || !Number.isInteger(expected) || expected < 1 || expected >= 4294967295) { fail(res, 400, 'INVALID_QUESTION', 'Invalid question or version'); return; }
    const result = await db.$transaction(async tx => {
      const rows = await tx.$queryRaw<Array<{ version: number }>>`SELECT version FROM questions WHERE id = ${id} FOR UPDATE`;
      if (!rows.length) return 'missing' as const;
      if (Number(rows[0].version) !== expected) return 'conflict' as const;
      const cats = await tx.$queryRaw<Array<{ status: string }>>`SELECT status FROM question_categories WHERE id = ${data.categoryId} FOR UPDATE`;
      if (!cats.length || cats[0].status !== 'ACTIVE') return 'category' as const;
      await tx.questionOption.deleteMany({ where: { questionId: id } });
      await tx.question.update({ where: { id }, data: { categoryId: data.categoryId, type: data.type, title: data.title, analysis: data.analysis, status: data.status, version: { increment: 1 }, options: { create: data.options } } });
      await tx.auditLog.create({ data: { actorId, action: 'QUESTION_UPDATE', targetType: 'question', targetId: id.toString() } }); return 'ok' as const;
    });
    if (result === 'missing') { fail(res, 404, 'NOT_FOUND', 'Not found'); return; }
    if (result === 'conflict') { fail(res, 409, 'VERSION_CONFLICT', 'Question has changed'); return; }
    if (result === 'category') { fail(res, 400, 'INVALID_CATEGORY', 'Category is unavailable'); return; }
    res.json({ id: id.toString(), version: expected + 1 });
  }));
  return router;
}

