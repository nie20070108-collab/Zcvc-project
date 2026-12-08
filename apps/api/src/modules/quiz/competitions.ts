import { Router, type Request, type Response, type RequestHandler } from 'express';
import type { PrismaClient } from '../../generated/prisma/client.js';
type Authorize = (req: Request, res: Response, write: boolean) => Promise<bigint | null>;
const wrap = (fn: (req: Request, res: Response) => Promise<void>): RequestHandler => (req, res, next) => { void fn(req, res).catch(next); };
const fail = (res: Response, status: number, code: string) => res.status(status).json({ error: { code, requestId: res.locals.requestId } });
const idOf = (v: unknown): bigint | null => typeof v === 'string' && /^[1-9][0-9]{0,19}$/.test(v) && BigInt(v) <= 18446744073709551615n ? BigInt(v) : null;
type Input = { title: string; description: string; startAt: Date; endAt: Date; durationSeconds: number; resultPolicy: 'NEVER' | 'AFTER_SUBMIT' | 'AFTER_END'; rankingEnabled: boolean; questions: { id: bigint; score: number }[] };
function parse(v: unknown): Input | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const x = v as Record<string, unknown>;
  if (typeof x.title !== 'string' || !x.title.trim() || [...x.title.trim()].length > 120 || typeof x.description !== 'string' || [...x.description].length > 10000 || typeof x.startAt !== 'string' || typeof x.endAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(x.startAt) || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(x.endAt) || typeof x.durationSeconds !== 'number' || !Number.isInteger(x.durationSeconds) || x.durationSeconds < 60 || x.durationSeconds > 86400 || !['NEVER', 'AFTER_SUBMIT', 'AFTER_END'].includes(String(x.resultPolicy)) || typeof x.rankingEnabled !== 'boolean' || !Array.isArray(x.questions) || x.questions.length < 1 || x.questions.length > 200) return null;
  const startAt = new Date(x.startAt), endAt = new Date(x.endAt);
  if (!Number.isFinite(startAt.getTime()) || !Number.isFinite(endAt.getTime()) || startAt >= endAt) return null;
  const questions: Input['questions'] = [];
  for (const item of x.questions) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const q = item as Record<string, unknown>, id = idOf(q.id);
    if (!id || typeof q.score !== 'number' || !Number.isInteger(q.score) || q.score < 1 || q.score > 10000) return null;
    questions.push({ id, score: q.score });
  }
  if (new Set(questions.map(q => q.id.toString())).size !== questions.length || questions.reduce((a, q) => a + q.score, 0) > 1000000) return null;
  return { title: x.title.trim(), description: x.description, startAt, endAt, durationSeconds: x.durationSeconds, resultPolicy: x.resultPolicy as Input['resultPolicy'], rankingEnabled: x.rankingEnabled, questions };
}
const output = (c: { id: bigint; title: string; description: string; status: string; startAt: Date; endAt: Date; durationSeconds: number; resultPolicy: string; rankingEnabled: boolean }) => ({ ...c, id: c.id.toString() });
export function createCompetitionsRouter(db: PrismaClient, authorize: Authorize) {
  const router = Router();
  router.get('/', wrap(async (req, res) => {
    if (await authorize(req, res, false) === null) return;
    const page = req.query.page ?? '1', size = req.query.pageSize ?? '20';
    if (typeof page !== 'string' || typeof size !== 'string' || !/^[1-9][0-9]{0,5}$/.test(page) || !/^[1-9][0-9]{0,2}$/.test(size) || Number(size) > 100) { fail(res, 400, 'INVALID_PAGINATION'); return; }
    const [items, total] = await db.$transaction([db.competition.findMany({ orderBy: { id: 'desc' }, skip: (Number(page)-1)*Number(size), take: Number(size) }), db.competition.count()]);
    res.setHeader('Cache-Control', 'no-store'); res.json({ items: items.map(output), total, page: Number(page), pageSize: Number(size) });
  }));
  router.get('/:id', wrap(async (req, res) => {
    if (await authorize(req, res, false) === null) return;
    const id = idOf(req.params.id); if (!id) { fail(res, 400, 'INVALID_INPUT'); return; }
    const c = await db.competition.findUnique({ where: { id }, include: { questions: { orderBy: { ordinal: 'asc' } } } });
    if (!c) { fail(res, 404, 'NOT_FOUND'); return; }
    res.setHeader('Cache-Control', 'no-store'); res.json({ ...output(c), questions: c.questions.map(q => ({ id: q.sourceQuestionId?.toString(), score: q.score, question: q.questionJson })) });
  }));
  async function save(req: Request, res: Response, edit: boolean) {
    const actorId = await authorize(req, res, true); if (actorId === null) return;
    const input = parse(req.body), id = edit ? idOf(req.params.id) : null;
    if (!input || (edit && !id)) { fail(res, 400, 'INVALID_INPUT'); return; }
    const result = await db.$transaction(async tx => {
      if (id) {
        const rows = await tx.$queryRaw<Array<{ status: string }>>`SELECT status FROM competitions WHERE id = ${id} FOR UPDATE`;
        if (!rows.length) return { error: 'NOT_FOUND' as const };
        if (rows[0].status !== 'DRAFT') return { error: 'NOT_DRAFT' as const };
      }
      const ids = input.questions.map(q => q.id).sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
      for (const qid of ids) await tx.$queryRaw`SELECT id FROM questions WHERE id = ${qid} FOR UPDATE`;
      const questions = await tx.question.findMany({ where: { id: { in: ids }, status: 'ACTIVE', category: { status: 'ACTIVE' } }, include: { options: { orderBy: { sortOrder: 'asc' } } } });
      if (questions.length !== ids.length) return { error: 'INVALID_QUESTION' as const };
      const { questions: selected, ...values } = input;
      const competition = id ? await tx.competition.update({ where: { id }, data: values }) : await tx.competition.create({ data: values });
      if (id) await tx.competitionQuestion.deleteMany({ where: { competitionId: id } });
      const byId = new Map(questions.map(q => [q.id.toString(), q]));
      for (const [ordinal, entry] of selected.entries()) {
        const q = byId.get(entry.id.toString())!;
        await tx.competitionQuestion.create({ data: { competitionId: competition.id, sourceQuestionId: q.id, ordinal: ordinal + 1, score: entry.score, questionJson: { type: q.type, title: q.title, options: q.options.map(o => ({ id: o.id.toString(), content: o.content })) }, answerKeyJson: q.options.filter(o => o.isCorrect).map(o => o.id.toString()), analysisJson: { text: q.analysis ?? '' } } });
      }
      await tx.auditLog.create({ data: { actorId, action: id ? 'COMPETITION_UPDATE' : 'COMPETITION_CREATE', targetType: 'competition', targetId: competition.id.toString() } });
      return { id: competition.id.toString() };
    });
    if ('error' in result) { fail(res, result.error === 'NOT_FOUND' ? 404 : result.error === 'NOT_DRAFT' ? 409 : 400, result.error!); return; }
    res.status(id ? 200 : 201).json(result);
  }
  router.post('/', wrap((req, res) => save(req, res, false)));
  router.put('/:id', wrap((req, res) => save(req, res, true)));
  router.post('/:id/publish', wrap(async (req, res) => {
    const actorId = await authorize(req, res, true); if (actorId === null) return;
    const id = idOf(req.params.id); if (!id) { fail(res, 400, 'INVALID_INPUT'); return; }
    const result = await db.$transaction(async tx => {
      const rows = await tx.$queryRaw<Array<{ status: string }>>`SELECT status FROM competitions WHERE id = ${id} FOR UPDATE`;
      if (!rows.length) return 'NOT_FOUND';
      if (rows[0].status !== 'DRAFT') return 'NOT_DRAFT';
      const c = await tx.competition.findUniqueOrThrow({ where: { id }, include: { questions: { orderBy: { ordinal: 'asc' } } } });
      if (c.endAt <= new Date() || !c.questions.length) return 'INVALID_INPUT';
      const ids = c.questions.map(q => q.sourceQuestionId).filter((x): x is bigint => x !== null).sort((a,b) => a < b ? -1 : a > b ? 1 : 0);
      if (ids.length !== c.questions.length) return 'INVALID_QUESTION';
      for (const qid of ids) await tx.$queryRaw`SELECT id FROM questions WHERE id = ${qid} FOR UPDATE`;
      const questions = await tx.question.findMany({ where: { id: { in: ids }, status: 'ACTIVE', category: { status: 'ACTIVE' } }, include: { options: { orderBy: { sortOrder: 'asc' } } } });
      if (questions.length !== ids.length) return 'INVALID_QUESTION';
      const byId = new Map(questions.map(q => [q.id.toString(), q]));
      for (const entry of c.questions) {
        const q = byId.get(entry.sourceQuestionId!.toString())!;
        await tx.competitionQuestion.update({ where: { id: entry.id }, data: { questionJson: { type: q.type, title: q.title, options: q.options.map(o => ({ id: o.id.toString(), content: o.content })) }, answerKeyJson: q.options.filter(o => o.isCorrect).map(o => o.id.toString()), analysisJson: { text: q.analysis ?? '' } } });
      }
      await tx.competition.update({ where: { id }, data: { status: 'PUBLISHED', publishedAt: new Date() } });
      await tx.auditLog.create({ data: { actorId, action: 'COMPETITION_PUBLISH', targetType: 'competition', targetId: id.toString() } }); return 'OK';
    });
    if (result !== 'OK') { fail(res, result === 'NOT_FOUND' ? 404 : result === 'NOT_DRAFT' ? 409 : 400, result); return; }
    res.json({ id: id.toString(), status: 'PUBLISHED' });
  }));

  router.post('/:id/end',wrap(async(req,res)=>{
    const actorId=await authorize(req,res,true);if(actorId===null)return;
    const id=idOf(req.params.id);if(!id){fail(res,400,'INVALID_INPUT');return;}
    const result=await db.$transaction(async tx=>{
      const rows=await tx.$queryRaw<Array<{ status:string }>>`SELECT status FROM competitions WHERE id = ${id} FOR UPDATE`;
      if(!rows.length)return 'NOT_FOUND';
      if(rows[0].status!=='PUBLISHED')return 'NOT_PUBLISHED';
      const c=await tx.competition.findUniqueOrThrow({where:{id}});
      const now=new Date(), effective=c.endAt<now ? c.endAt : now;
      await tx.attempt.updateMany({where:{competitionId:id,status:'IN_PROGRESS',expiresAt:{gt:effective}},data:{expiresAt:effective}});
      await tx.competition.update({where:{id},data:{status:'ENDED',effectiveEndAt:effective}});
      await tx.auditLog.create({data:{actorId,action:'COMPETITION_END',targetType:'competition',targetId:id.toString()}});
      return 'OK';
    });
    if(result!=='OK'){fail(res,result==='NOT_FOUND'?404:409,result);return;}
    res.json({id:id.toString(),status:'ENDED'});
  }));
  return router;
}
