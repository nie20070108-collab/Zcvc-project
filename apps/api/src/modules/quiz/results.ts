import { createDecipheriv } from 'node:crypto';
import { Router, type Request, type Response, type RequestHandler } from 'express';
import type { PrismaClient } from '../../generated/prisma/client.js';
type Authorize = (req: Request, res: Response, write: boolean) => Promise<bigint | null>;
const wrap = (fn: (req: Request, res: Response) => Promise<void>): RequestHandler => (req, res, next) => { void fn(req,res).catch(next); };
const fail = (res: Response, status: number, code: string) => res.status(status).json({error:{code,requestId:res.locals.requestId}});
const idOf = (v: unknown): bigint | null => typeof v === 'string' && /^[1-9][0-9]{0,19}$/.test(v) && BigInt(v) <= 18446744073709551615n ? BigInt(v) : null;
export function masked(ciphertext: string, key: Buffer): string {
  const [version,iv,tag,value,...rest] = ciphertext.split(':');
  if (rest.length || version !== 'v1' || !/^[a-f0-9]{24}$/.test(iv ?? '') || !/^[a-f0-9]{32}$/.test(tag ?? '') || !/^[a-f0-9]+$/.test(value ?? '')) return '无法读取';
  try {
    const d=createDecipheriv('aes-256-gcm',key,Buffer.from(iv,'hex')); d.setAuthTag(Buffer.from(tag,'hex'));
    const phone=Buffer.concat([d.update(Buffer.from(value,'hex')),d.final()]).toString('utf8');
    return /^1[3-9][0-9]{9}$/.test(phone) ? phone.slice(0,3)+'****'+phone.slice(-4) : '无法读取';
  } catch { return '无法读取'; }
}
export function createResultsRouter(db: PrismaClient, authorize: Authorize, encryptionKey: Buffer) {
  const router=Router();
  router.get('/',wrap(async(req,res)=>{
    if(await authorize(req,res,false)===null)return;
    const page=req.query.page ?? '1', size=req.query.pageSize ?? '20', competitionRaw=req.query.competitionId, status=req.query.status;
    const competitionId=competitionRaw === undefined ? undefined : idOf(competitionRaw);
    if(typeof page!=='string' || !/^[1-9][0-9]{0,5}$/.test(page) || typeof size!=='string' || !/^[1-9][0-9]{0,2}$/.test(size) || Number(size)>100 || (competitionRaw!==undefined && !competitionId) || (status!==undefined && !['IN_PROGRESS','SUBMITTED','EXPIRED'].includes(String(status)))) {fail(res,400,'INVALID_INPUT');return;}
    const where={...(competitionId ? {competitionId} : {}),...(status ? {status:status as 'IN_PROGRESS'|'SUBMITTED'|'EXPIRED'} : {})};
    const [items,total]=await db.$transaction([db.attempt.findMany({where,orderBy:{id:'desc'},skip:(Number(page)-1)*Number(size),take:Number(size),include:{competition:{select:{title:true}}}}),db.attempt.count({where})]);
    res.setHeader('Cache-Control','no-store');
    res.json({items:items.map(a=>({id:a.id.toString(),competitionId:a.competitionId.toString(),competitionTitle:a.competition.title,name:a.participantName,phoneMasked:masked(a.phoneCiphertext,encryptionKey),status:a.status,totalScore:a.totalScore,startedAt:a.startedAt,finishedAt:a.effectiveFinishAt})),page:Number(page),pageSize:Number(size),total});
  }));


  router.get('/stats',wrap(async(req,res)=>{
    if(await authorize(req,res,false)===null)return;
    const raw=req.query.competitionId, competitionId=raw===undefined ? undefined : idOf(raw);
    if(raw!==undefined && !competitionId){fail(res,400,'INVALID_INPUT');return;}
    const where=competitionId ? {competitionId} : {};
    const [total,completed,summary]=await db.$transaction([
      db.attempt.count({where}),
      db.attempt.count({where:{...where,status:{in:['SUBMITTED','EXPIRED']}}}),
      db.attempt.aggregate({where:{...where,status:{in:['SUBMITTED','EXPIRED']}},_avg:{totalScore:true}}),
    ]);
    res.setHeader('Cache-Control','no-store');res.json({attemptCount:total,completedCount:completed,averageScore:summary._avg.totalScore});
  }));
  router.post('/export',wrap(async(req,res)=>{
    const actorId=await authorize(req,res,true); if(actorId===null)return;
    const {competitionId:raw,status}=req.body ?? {};
    const competitionId=raw === undefined || raw === '' ? undefined : idOf(raw);
    if((raw !== undefined && raw !== '' && !competitionId) || (status !== undefined && status !== '' && (typeof status !== 'string' || !['IN_PROGRESS','SUBMITTED','EXPIRED'].includes(status)))) {fail(res,400,'INVALID_INPUT');return;}
    const where={...(competitionId ? {competitionId} : {}),...(status ? {status:status as 'IN_PROGRESS'|'SUBMITTED'|'EXPIRED'} : {})};
    const rows=await db.$transaction(async tx=>{
      const items=await tx.attempt.findMany({where,orderBy:{id:'desc'},take:10001,include:{competition:{select:{title:true}}}});
      if(items.length>10000)return null;
      await tx.auditLog.create({data:{actorId,action:'RESULT_EXPORT',targetType:'competition',targetId:competitionId?.toString() ?? 'all'}});
      return items;
    });
    if(!rows){fail(res,400,'EXPORT_TOO_LARGE');return;}
    const cell=(v:unknown)=>{let text=String(v ?? '');if(/^[\u0000-\u0020]*[=+\-@]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';};
    const lines=[['活动','姓名','手机号（脱敏）','状态','分数','开始时间','完成时间'],...rows.map(a=>[a.competition.title,a.participantName,masked(a.phoneCiphertext,encryptionKey),a.status,a.totalScore,a.startedAt.toISOString(),a.effectiveFinishAt?.toISOString() ?? ''])];
    res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','text/csv; charset=utf-8');res.setHeader('Content-Disposition','attachment; filename="quiz-results.csv"');
    res.send('\uFEFF'+lines.map(line=>line.map(cell).join(',')).join('\r\n')+'\r\n');
  }));
  return router;
}
