import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../dist/generated/prisma/client.js';
import { createApp } from '../dist/app.js';
import { createAuthRouter } from '../dist/modules/auth/router.js';
import { hashPassword } from '../dist/modules/auth/password.js';
import { settleExpiredAttempts } from '../dist/modules/quiz/participant.js';

config({ path:fileURLToPath(new URL('../../../.env',import.meta.url)),quiet:true });
const url=new URL(process.env.DATABASE_URL ?? 'mysql://invalid/invalid');
if(url.hostname!=='127.0.0.1' || url.pathname!=='/zcvc_quiz_dev' || decodeURIComponent(url.username)!=='zcvc_quiz_dev') throw new Error('Dedicated local test database required');
const db=new PrismaClient({adapter:new PrismaMariaDb(process.env.DATABASE_URL)});
const origin='http://127.0.0.1:5173';
const encryptionKey=randomBytes(32);
const app=createApp(createAuthRouter(db,{allowedOrigins:['http://127.0.0.1:5174'],secureCookie:false,participant:{origins:[origin],secureCookie:false,encryptionKey,hmacKey:randomBytes(32)}}));
const server=app.listen(0,'127.0.0.1');
await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});
const base=`http://127.0.0.1:${server.address().port}/api/v1`;

test('visitor session, encrypted phone, answer revisions and grading',async()=>{
  let competition; let admin; const sessions=[];const attempts=[];
  try {
    const now=Date.now();
    competition=await db.competition.create({data:{title:'TEST '+randomBytes(8).toString('hex'),description:'test',status:'PUBLISHED',startAt:new Date(now-60000),endAt:new Date(now+3600000),durationSeconds:600,resultPolicy:'AFTER_SUBMIT',questions:{create:[{ordinal:1,score:10,questionJson:{type:'SINGLE',title:'Example',options:[{id:'1',content:'A'},{id:'2',content:'B'}]},answerKeyJson:['1']},{ordinal:2,score:15,questionJson:{type:'MULTIPLE',title:'Example 2',options:[{id:'3',content:'C'},{id:'4',content:'D'}]},answerKeyJson:['3','4']}]}}});
    async function newSession() {
      const response=await fetch(base+'/participant/session',{method:'POST',headers:{origin}});
      assert.equal(response.status,200);const data=await response.json(),cookie=response.headers.get('set-cookie').split(';')[0];
      const raw=cookie.split('=')[1]; const { createHash }=await import('node:crypto'); sessions.push(createHash('sha256').update(raw).digest('hex'));
      return {cookie,csrf:data.csrfToken};
    }
    const s=await newSession(), other=await newSession();
    const send=(path,method,body,who=s)=>fetch(base+path,{method,headers:{cookie:who.cookie,origin,'x-csrf-token':who.csrf,'content-type':'application/json'},body:JSON.stringify(body)});
    assert.equal((await fetch(base+'/participant/session',{method:'POST',headers:{origin:'https://bad.invalid'}})).status,403);
    const key=randomBytes(16).toString('hex'), payload={name:'Test',phone:'13800138000',idempotencyKey:key};
    const path=`/competitions/${competition.id}/attempts`;
    const starts=await Promise.all([send(path,'POST',payload),send(path,'POST',payload)]);
    assert.deepEqual(starts.map(r=>r.status),[201,201]);
    const first=await starts[0].json(),second=await starts[1].json();
    assert.equal(first.id,second.id); attempts.push(BigInt(first.id));
    assert.equal((await send(path,'POST',{...payload,name:'Other'})).status,409);
    const record=await db.attempt.findUniqueOrThrow({where:{id:BigInt(first.id)}});
    assert.notEqual(record.phoneCiphertext,payload.phone);assert.equal(record.phoneCiphertext.includes(payload.phone),false);assert.notEqual(record.phoneLookupHmac,payload.phone);
    assert.equal((await fetch(base+`/attempts/${first.id}`,{headers:{cookie:other.cookie}})).status,404);
    let response=await fetch(base+`/attempts/${first.id}`,{headers:{cookie:s.cookie}});
    assert.equal(response.status,200); let result=await response.json();
    assert.equal(result.score,null);assert.equal(JSON.stringify(result).includes('answerKey'),false);
    const [q1,q2]=result.questions;
    const answer=(q,selectedOptionIds,expectedRevision)=>send(`/attempts/${first.id}/questions/${q.id}`,'PUT',{selectedOptionIds,expectedRevision});
    assert.equal((await answer(q1,['3'],0)).status,400);
    assert.equal((await answer(q1,['1'],0)).status,200);
    assert.equal((await answer(q1,['2'],0)).status,409);
    assert.equal((await answer(q2,['4','3'],0)).status,200);
    assert.equal((await send(`/attempts/${first.id}/submit`,'POST',{})).status,200);
    assert.equal((await send(`/attempts/${first.id}/submit`,'POST',{})).status,200);
    assert.equal((await answer(q1,['2'],1)).status,409);
    response=await fetch(base+`/attempts/${first.id}`,{headers:{cookie:s.cookie}}); result=await response.json();
    assert.equal(result.status,'SUBMITTED');assert.equal(result.score,25);assert.equal(result.maxScore,25);
    const role=await db.role.findUniqueOrThrow({where:{code:'QUIZ_ADMIN'}});
    const adminPassword=randomBytes(20).toString('hex');
    admin=await db.adminUser.create({data:{username:'test_'+randomBytes(10).toString('hex'),nickname:'Test',passwordHash:await hashPassword(adminPassword),roles:{create:{roleId:role.id}}}});
    assert.equal((await fetch(base+'/admin/results')).status,401);
    const login=await fetch(base+'/auth/login',{method:'POST',headers:{origin:'http://127.0.0.1:5174','content-type':'application/json'},body:JSON.stringify({username:admin.username,password:adminPassword})});
    assert.equal(login.status,200);const adminCookie=login.headers.get('set-cookie').split(';')[0];const adminCsrf=(await login.json()).csrfToken;
    const resultList=await fetch(base+'/admin/results?competitionId='+competition.id,{headers:{cookie:adminCookie}});
    assert.equal(resultList.status,200);const list=await resultList.json();
    assert.equal(list.items.length,1);assert.equal(list.items[0].phoneMasked,'138****8000');assert.equal(list.items[0].totalScore,25);
    assert.equal(JSON.stringify(list).includes(payload.phone),false);
    const statsResponse=await fetch(base+'/admin/results/stats?competitionId='+competition.id,{headers:{cookie:adminCookie}});
    assert.equal(statsResponse.status,200);assert.deepEqual(await statsResponse.json(),{attemptCount:1,completedCount:1,averageScore:25});
    assert.equal((await fetch(base+'/admin/results/stats')).status,401);

    await db.attempt.update({where:{id:BigInt(first.id)},data:{participantName:'=SUM(1,1)'}});
    const exportRequest=(token)=>fetch(base+'/admin/results/export',{method:'POST',headers:{cookie:adminCookie,origin:'http://127.0.0.1:5174','x-csrf-token':token,'content-type':'application/json'},body:JSON.stringify({competitionId:competition.id.toString()})});
    assert.equal((await exportRequest('bad')).status,403);
    const csvResponse=await exportRequest(adminCsrf);assert.equal(csvResponse.status,200);const csv=await csvResponse.text();
    assert.ok(csv.includes("'=SUM(1,1)"));assert.ok(csv.includes('138****8000'));assert.equal(csv.includes(payload.phone),false);
    assert.equal(await db.auditLog.count({where:{actorId:admin.id,action:'RESULT_EXPORT',targetId:competition.id.toString()}}),1);
    await db.competition.update({where:{id:competition.id},data:{rankingEnabled:true}});
    assert.equal((await fetch(base+`/public/competitions/${competition.id}/ranking`)).status,404);
    assert.equal((await (await fetch(base+'/public/rankings')).json()).items.some(x=>x.id===competition.id.toString()),false);



    const timeout=await send(path,'POST',{...payload,idempotencyKey:randomBytes(16).toString('hex')});
    assert.equal(timeout.status,201);const timed=await timeout.json();attempts.push(BigInt(timed.id));
    await db.attempt.update({where:{id:BigInt(timed.id)},data:{expiresAt:new Date(Date.now()-1000)}});
    assert.equal(await settleExpiredAttempts(db,BigInt(timed.id)),1);
    assert.equal((await db.attempt.findUniqueOrThrow({where:{id:BigInt(timed.id)}})).status,'EXPIRED');
    assert.equal(await settleExpiredAttempts(db,BigInt(timed.id)),0);
    response=await fetch(base+`/attempts/${timed.id}`,{headers:{cookie:s.cookie}});result=await response.json();assert.equal(result.status,'EXPIRED');assert.equal(result.score,0);
    await db.competition.update({where:{id:competition.id},data:{resultPolicy:'AFTER_END'}});
    response=await fetch(base+`/attempts/${first.id}`,{headers:{cookie:s.cookie}});result=await response.json();assert.equal(result.score,null);
    await db.competition.update({where:{id:competition.id},data:{endAt:new Date(Date.now()-1000)}});
    response=await fetch(base+`/attempts/${first.id}`,{headers:{cookie:s.cookie}});result=await response.json();assert.equal(result.score,25);
    assert.equal((await (await fetch(base+'/public/rankings')).json()).items.some(x=>x.id===competition.id.toString()),true);
    const rankResponse=await fetch(base+`/public/competitions/${competition.id}/ranking`);assert.equal(rankResponse.status,200);
    const ranking=await rankResponse.json();assert.equal(ranking.items[0].score,25);assert.equal(JSON.stringify(ranking).includes(payload.phone),false);assert.equal(JSON.stringify(ranking).includes('SUM'),false);
    await db.competition.update({where:{id:competition.id},data:{resultPolicy:'NEVER'}});
    assert.equal((await fetch(base+`/public/competitions/${competition.id}/ranking`)).status,404);
    await db.competition.update({where:{id:competition.id},data:{status:'PUBLISHED',endAt:new Date(Date.now()+3600000),effectiveEndAt:null,resultPolicy:'AFTER_SUBMIT'}});
    const active=await send(path,'POST',{...payload,idempotencyKey:randomBytes(16).toString('hex')});
    assert.equal(active.status,201);const activeData=await active.json();attempts.push(BigInt(activeData.id));
    const end=(token)=>fetch(base+`/admin/competitions/${competition.id}/end`,{method:'POST',headers:{cookie:adminCookie,origin:'http://127.0.0.1:5174','x-csrf-token':token,'content-type':'application/json'},body:'{}'});
    assert.equal((await end('bad')).status,403);assert.equal((await end(adminCsrf)).status,200);assert.equal((await end(adminCsrf)).status,409);
    response=await fetch(base+`/attempts/${activeData.id}`,{headers:{cookie:s.cookie}});result=await response.json();assert.equal(result.status,'EXPIRED');assert.equal(result.score,0);
    assert.equal((await send(path,'POST',{...payload,idempotencyKey:randomBytes(16).toString('hex')})).status,400);



  } finally {
    if(attempts.length){const qs=await db.attemptQuestion.findMany({where:{attemptId:{in:attempts}},select:{id:true}});await db.attemptAnswer.deleteMany({where:{attemptQuestionId:{in:qs.map(q=>q.id)}}});await db.attemptQuestion.deleteMany({where:{attemptId:{in:attempts}}});await db.startIdempotency.deleteMany({where:{attemptId:{in:attempts}}});await db.attempt.deleteMany({where:{id:{in:attempts}}});}
    if(competition){await db.competitionQuestion.deleteMany({where:{competitionId:competition.id}});await db.competition.deleteMany({where:{id:competition.id}});}
    await db.participantSession.deleteMany({where:{tokenHash:{in:sessions}}});
    if(admin){await db.auditLog.deleteMany({where:{actorId:admin.id}});await db.adminUser.deleteMany({where:{id:admin.id}});}
    await new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()));await db.$disconnect();
  }
});
