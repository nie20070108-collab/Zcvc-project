import { Router, type Request, type Response, type RequestHandler } from 'express';
import { createHash, createHmac, createCipheriv, randomBytes, timingSafeEqual } from 'node:crypto';
import type { PrismaClient, Prisma } from '../../generated/prisma/client.js';
import { gradeSelection } from './grade.js';

type Config = { origins: string[]; secureCookie: boolean; encryptionKey: Buffer; hmacKey: Buffer };
const cookieName = 'QUIZ_SESSION';
const lifetime = 30 * 24 * 3600 * 1000;
const wrap = (fn: (req: Request, res: Response) => Promise<void>): RequestHandler => (req, res, next) => { void fn(req, res).catch(next); };
const fail = (res: Response, status: number, code: string) => res.status(status).json({ error: { code, requestId: res.locals.requestId } });
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const idOf = (v: unknown): bigint | null => typeof v === 'string' && /^[1-9][0-9]{0,19}$/.test(v) && BigInt(v) <= 18446744073709551615n ? BigInt(v) : null;
const equal = (a: string, b: string) => /^[a-f0-9]{64}$/.test(a) && /^[a-f0-9]{64}$/.test(b) && timingSafeEqual(Buffer.from(a,'hex'), Buffer.from(b,'hex'));
type Snapshot = { type: string; title: string; options: { id: string; content: string }[] };
type Transaction = Prisma.TransactionClient;
async function finalize(tx: Transaction, id: bigint, expired: boolean) {
  const questions=await tx.attemptQuestion.findMany({where:{attemptId:id},include:{answer:true}});
  let total=0;
  for (const q of questions) {
    const score=gradeSelection(q.answerKeyJson,q.answer?.selectedOptionIds ?? [],q.maxScore); total+=score;
    if (q.answer) await tx.attemptAnswer.update({where:{attemptQuestionId:q.id},data:{awardedScore:score}});
  }
  const now=new Date();
  const a=await tx.attempt.findUniqueOrThrow({where:{id}});
  await tx.attempt.update({where:{id},data:{status:expired?'EXPIRED':'SUBMITTED',submittedAt:expired?null:now,finalizedAt:now,effectiveFinishAt:expired?a.expiresAt:now,totalScore:total}});
}


export async function settleExpiredAttempts(db: PrismaClient, onlyId?: bigint): Promise<number> {
  const candidates = await db.attempt.findMany({where:{status:'IN_PROGRESS',expiresAt:{lte:new Date()},...(onlyId ? {id:onlyId} : {})},select:{id:true},orderBy:{expiresAt:'asc'},take:50});
  let count = 0;
  for (const candidate of candidates) {
    const settled = await db.$transaction(async tx => {
      const rows = await tx.$queryRaw<Array<{ id: bigint }>>`SELECT id FROM attempts WHERE id = ${candidate.id} FOR UPDATE`;
      if (!rows.length) return false;
      const a = await tx.attempt.findUnique({where:{id:candidate.id},select:{status:true,expiresAt:true}});
      if (!a || a.status !== 'IN_PROGRESS' || a.expiresAt > new Date()) return false;
      await finalize(tx,candidate.id,true); return true;
    });
    if (settled) count++;
  }
  return count;
}

export function createParticipantRouter(db: PrismaClient, config: Config) {
  const router = Router();
  const buckets = new Map<string,{ count:number; until:number }>();
  router.use((req,res,next) => {
    if (req.method !== 'POST' && req.method !== 'PUT') return next();
    const kind = req.path === '/participant/session' ? 'session' : /^\/competitions\/[0-9]+\/attempts$/.test(req.path) ? 'start' : req.path.startsWith('/attempts/') ? 'answer' : null;
    if (!kind) return next();
    const now=Date.now(), key=kind+':'+(req.ip ?? 'unknown'), limit=kind==='session'?60:kind==='start'?30:240;
    if (buckets.size>=10000) { for(const [k,v] of buckets) if(v.until<=now) buckets.delete(k); if(buckets.size>=10000 && !buckets.has(key)) {fail(res,429,'RATE_LIMITED');return;} }
    const old=buckets.get(key), bucket=old && old.until>now ? old : {count:0,until:now+60000};
    bucket.count++; buckets.set(key,bucket);
    if(bucket.count>limit){res.setHeader('Retry-After',String(Math.max(1,Math.ceil((bucket.until-now)/1000))));fail(res,429,'RATE_LIMITED');return;}
    next();
  });
  const originOk = (req: Request) => typeof req.headers.origin === 'string' && config.origins.includes(req.headers.origin);
  const csrf = (token: string) => createHmac('sha256', config.hmacKey).update('quiz-csrf:').update(token).digest('hex');
  const phoneHash = (phone: string) => createHmac('sha256', config.hmacKey).update('phone:').update(phone).digest('hex');
  const encrypt = (phone: string) => { const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', config.encryptionKey, iv); const value = Buffer.concat([c.update(phone, 'utf8'), c.final()]); return ['v1',iv.toString('hex'),c.getAuthTag().toString('hex'),value.toString('hex')].join(':'); };
  const tokenOf = (req: Request) => { const matches = (req.headers.cookie ?? '').split(';').map(v => v.trim()).filter(v => v.startsWith(cookieName + '=')); const value = matches.length === 1 ? matches[0].slice(cookieName.length + 1) : ''; return /^[a-f0-9]{64}$/.test(value) ? value : null; };
  async function session(req: Request) {
    const token = tokenOf(req); if (!token) return null;
    const value = await db.participantSession.findUnique({ where: { tokenHash: sha(token) } });
    return value && !value.revokedAt && value.expiresAt > new Date() ? { token, value } : null;
  }
  async function authorize(req: Request, res: Response, write: boolean) {
    if (write && !originOk(req)) { fail(res,403,'INVALID_ORIGIN'); return null; }
    const s = await session(req); if (!s) { fail(res,401,'UNAUTHENTICATED'); return null; }
    if (write && !equal(req.get('x-csrf-token') ?? '',csrf(s.token))) { fail(res,403,'INVALID_CSRF'); return null; }
    return s;
  }
  router.post('/participant/session', wrap(async (req,res) => {
    if (!originOk(req)) { fail(res,403,'INVALID_ORIGIN'); return; }
    const old = await session(req);
    const token = old?.token ?? randomBytes(32).toString('hex');
    if (!old) await db.participantSession.create({ data: { tokenHash: sha(token), expiresAt: new Date(Date.now()+lifetime) } });
    res.cookie(cookieName,token,{ httpOnly:true, secure:config.secureCookie, sameSite:'lax', path:'/api/v1', maxAge: old ? Math.max(0,old.value.expiresAt.getTime()-Date.now()) : lifetime });
    res.setHeader('Cache-Control','no-store'); res.json({ csrfToken: csrf(token) });
  }));
  router.get('/public/competitions',wrap(async (_req,res) => {
    const rows = await db.competition.findMany({ where:{ status:'PUBLISHED', endAt:{ gt:new Date() } }, orderBy:{ startAt:'asc' }, take:100 });
    res.json({ items:rows.map(c => ({ id:c.id.toString(), title:c.title, description:c.description, startAt:c.startAt, endAt:c.endAt, durationSeconds:c.durationSeconds })) });
  }));


  router.get('/public/rankings',wrap(async (_req,res)=>{
    const now=new Date();
    const items=await db.competition.findMany({where:{status:{in:['PUBLISHED','ENDED']},rankingEnabled:true,resultPolicy:{not:'NEVER'},OR:[{effectiveEndAt:{lte:now}},{effectiveEndAt:null,endAt:{lte:now}}]},orderBy:{endAt:'desc'},take:50,select:{id:true,title:true}});
    res.json({items:items.map(item=>({id:item.id.toString(),title:item.title}))});
  }));
  router.get('/public/competitions/:id/ranking',wrap(async (req,res) => {
    const id=idOf(req.params.id); if(!id){fail(res,400,'INVALID_INPUT');return;}
    const c=await db.competition.findUnique({where:{id}});
    if(!c || c.status==='DRAFT' || !c.rankingEnabled || c.resultPolicy==='NEVER' || (c.effectiveEndAt ?? c.endAt)>new Date()) {fail(res,404,'NOT_FOUND');return;}
    const rows=await db.attempt.findMany({where:{competitionId:id,status:{in:['SUBMITTED','EXPIRED']},totalScore:{not:null}},orderBy:[{totalScore:'desc'},{effectiveFinishAt:'asc'},{id:'asc'}],take:50,select:{participantName:true,totalScore:true,effectiveFinishAt:true}});
    res.setHeader('Cache-Control','no-store');
    res.json({items:rows.map((a,i)=>({rank:i+1,name:[...a.participantName][0]+'**',score:a.totalScore,finishedAt:a.effectiveFinishAt}))});
  }));
  router.post('/competitions/:id/attempts',wrap(async (req,res) => {
    const s=await authorize(req,res,true); if (!s) return;
    const id=idOf(req.params.id), { name, phone, idempotencyKey }=req.body ?? {};
    if (!id || typeof name !== 'string' || !name.trim() || [...name.trim()].length > 50 || typeof phone !== 'string' || !/^1[3-9][0-9]{9}$/.test(phone) || typeof idempotencyKey !== 'string' || !/^[a-zA-Z0-9_-]{16,128}$/.test(idempotencyKey)) { fail(res,400,'INVALID_INPUT'); return; }
    const keyHash=sha(idempotencyKey), requestHash=createHmac('sha256',config.hmacKey).update('start:').update(JSON.stringify([name.trim(),phone])).digest('hex');
    const result=await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM participant_sessions WHERE id = ${s.value.id} FOR UPDATE`;
      const existing=await tx.startIdempotency.findUnique({ where:{ participantSessionId_competitionId_keyHash:{ participantSessionId:s.value.id,competitionId:id,keyHash } } });
      if (existing) return existing.requestHash === requestHash ? { id:existing.attemptId.toString() } : { error:'IDEMPOTENCY_CONFLICT' };
      const rows=await tx.$queryRaw<Array<{ id:bigint }>>`SELECT id FROM competitions WHERE id = ${id} FOR UPDATE`;
      if (!rows.length) return { error:'NOT_FOUND' };
      const c=await tx.competition.findUniqueOrThrow({where:{id},include:{questions:{orderBy:{ordinal:'asc'}}}});
      const now=new Date(); const end=c.effectiveEndAt && c.effectiveEndAt < c.endAt ? c.effectiveEndAt : c.endAt;
      if (c.status !== 'PUBLISHED' || c.startAt > now || end <= now || !c.questions.length) return {error:'NOT_AVAILABLE'};
      const attempt=await tx.attempt.create({data:{ competitionId:id, participantSessionId:s.value.id, participantName:name.trim(), phoneCiphertext:encrypt(phone), phoneLookupHmac:phoneHash(phone), startedAt:now, expiresAt:new Date(Math.min(end.getTime(),now.getTime()+c.durationSeconds*1000)) }});
      for (const q of c.questions) await tx.attemptQuestion.create({data:{ attemptId:attempt.id,competitionQuestionId:q.id,ordinal:q.ordinal,questionJson:q.questionJson!,answerKeyJson:q.answerKeyJson!,analysisJson:q.analysisJson === null ? undefined : q.analysisJson,maxScore:q.score }});
      await tx.startIdempotency.create({data:{participantSessionId:s.value.id,competitionId:id,keyHash,requestHash,attemptId:attempt.id,expiresAt:new Date(now.getTime()+lifetime)}});
      return {id:attempt.id.toString()};
    });
    if ('error' in result) { fail(res,result.error === 'NOT_FOUND' ? 404 : result.error === 'IDEMPOTENCY_CONFLICT' ? 409 : 400,result.error!); return; }
    res.status(201).json(result);
  }));
  async function readAttempt(tx: Transaction,id: bigint,sessionId: bigint) {
    const rows=await tx.$queryRaw<Array<{ id:bigint }>>`SELECT id FROM attempts WHERE id = ${id} AND participant_session_id = ${sessionId} FOR UPDATE`;
    if (!rows.length) return null;
    let a=await tx.attempt.findUniqueOrThrow({where:{id},include:{competition:true,questions:{orderBy:{ordinal:'asc'},include:{answer:true}}}});
    if (a.status === 'IN_PROGRESS' && a.expiresAt <= new Date()) { await finalize(tx,id,true); a=await tx.attempt.findUniqueOrThrow({where:{id},include:{competition:true,questions:{orderBy:{ordinal:'asc'},include:{answer:true}}}}); }
    return a;
  }
  router.get('/attempts/:id',wrap(async (req,res) => {
    const s=await authorize(req,res,false); if (!s) return;
    const id=idOf(req.params.id); if (!id) {fail(res,400,'INVALID_INPUT');return;}
    const a=await db.$transaction(tx => readAttempt(tx,id,s.value.id));
    if (!a) {fail(res,404,'NOT_FOUND');return;}
    const visible=a.status !== 'IN_PROGRESS' && (a.competition.resultPolicy === 'AFTER_SUBMIT' || (a.competition.resultPolicy === 'AFTER_END' && (a.competition.effectiveEndAt ?? a.competition.endAt) <= new Date()));
    res.setHeader('Cache-Control','no-store');
    res.json({ id:a.id.toString(),competitionId:a.competitionId.toString(),competitionTitle:a.competition.title,status:a.status,expiresAt:a.expiresAt,serverTime:new Date(),score:visible?a.totalScore:null,maxScore:visible?a.questions.reduce((n,q)=>n+q.maxScore,0):null,questions:a.questions.map(q=>({ id:q.id.toString(),ordinal:q.ordinal,question:q.questionJson,selectedOptionIds:q.answer?.selectedOptionIds ?? [],revision:q.answer?.revision ?? 0 })) });
  }));
  router.put('/attempts/:id/questions/:questionId',wrap(async (req,res) => {
    const s=await authorize(req,res,true);if(!s)return;
    const id=idOf(req.params.id), qid=idOf(req.params.questionId), {selectedOptionIds,expectedRevision}=req.body ?? {};
    if(!id || !qid || !Array.isArray(selectedOptionIds) || selectedOptionIds.length>10 || selectedOptionIds.some((v:unknown)=>!idOf(v)) || new Set(selectedOptionIds).size!==selectedOptionIds.length || !Number.isInteger(expectedRevision) || expectedRevision<0 || expectedRevision>=4294967295) {fail(res,400,'INVALID_INPUT');return;}
    const result=await db.$transaction(async tx=>{
      const a=await readAttempt(tx,id,s.value.id);if(!a)return 'NOT_FOUND';
      if(a.status!=='IN_PROGRESS')return 'CLOSED';
      const q=a.questions.find(q=>q.id===qid);if(!q)return 'NOT_FOUND';
      const snap=q.questionJson as Snapshot;
      if(!snap || !Array.isArray(snap.options) || selectedOptionIds.some((v:string)=>!snap.options.some(o=>o.id===v)) || (snap.type!=='MULTIPLE' && selectedOptionIds.length>1))return 'INVALID_INPUT';
      if((q.answer?.revision ?? 0)!==expectedRevision)return 'VERSION_CONFLICT';
      await tx.attemptAnswer.upsert({where:{attemptQuestionId:qid},create:{attemptQuestionId:qid,selectedOptionIds,revision:1,savedAt:new Date()},update:{selectedOptionIds,revision:{increment:1},savedAt:new Date()}});
      return 'OK';
    });
    if(result!=='OK'){fail(res,result==='NOT_FOUND'?404:result==='INVALID_INPUT'?400:409,result);return;}
    res.json({revision:expectedRevision+1});
  }));
  router.post('/attempts/:id/submit',wrap(async (req,res)=>{
    const s=await authorize(req,res,true);if(!s)return;const id=idOf(req.params.id);if(!id){fail(res,400,'INVALID_INPUT');return;}
    const result=await db.$transaction(async tx=>{ const a=await readAttempt(tx,id,s.value.id);if(!a)return 'NOT_FOUND';if(a.status==='IN_PROGRESS')await finalize(tx,id,false);return 'OK'; });
    if(result==='NOT_FOUND'){fail(res,404,result);return;}res.json({ok:true});
  }));
  return router;
}
