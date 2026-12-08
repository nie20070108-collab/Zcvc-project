import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../dist/generated/prisma/client.js';
import { createApp } from '../dist/app.js';
import { createAuthRouter } from '../dist/modules/auth/router.js';
import { hashPassword } from '../dist/modules/auth/password.js';
config({path:fileURLToPath(new URL('../../../.env',import.meta.url)),quiet:true});
const u=new URL(process.env.DATABASE_URL ?? 'mysql://invalid/invalid');
if(u.hostname!=='127.0.0.1'||u.pathname!=='/zcvc_quiz_dev'||decodeURIComponent(u.username)!=='zcvc_quiz_dev')throw Error('Dedicated local test database required');
const db=new PrismaClient({adapter:new PrismaMariaDb(process.env.DATABASE_URL)});
const origin='http://127.0.0.1:5174',keys={origins:['http://127.0.0.1:5173'],secureCookie:false,encryptionKey:randomBytes(32),hmacKey:randomBytes(32)};
const app=createApp(createAuthRouter(db,{allowedOrigins:[origin],secureCookie:false,participant:keys}));
const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
const base=`http://127.0.0.1:${server.address().port}/api/v1`;
const qHeaders=['分类ID','题型','题目','选项A','选项B','选项C','选项D','选项E','选项F','选项G','选项H','选项I','选项J','正确答案','解析','状态'];
const rHeaders=['活动ID','姓名','手机号','分数','完成时间'];
async function file(sheetName,headers,rows){const b=new ExcelJS.Workbook(),s=b.addWorksheet(sheetName);s.addRow(headers);rows.forEach(r=>s.addRow(r));return b.xlsx.writeBuffer();}
test('Excel templates, import validation, result isolation and exports',async()=>{
 let admin,category,competition;
 try {
  const role=await db.role.findUniqueOrThrow({where:{code:'QUIZ_ADMIN'}}),password=randomBytes(20).toString('hex');
  admin=await db.adminUser.create({data:{username:'test_'+randomBytes(10).toString('hex'),nickname:'Test',passwordHash:await hashPassword(password),roles:{create:{roleId:role.id}}}});
  category=await db.questionCategory.create({data:{name:'Excel test'}});const now=Date.now();
  competition=await db.competition.create({data:{title:'Excel test',description:'',startAt:new Date(now),endAt:new Date(now+3600000),durationSeconds:600}});
  const login=await fetch(base+'/auth/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({username:admin.username,password})});
  assert.equal(login.status,200);const cookie=login.headers.get('set-cookie').split(';')[0],csrf=(await login.json()).csrfToken;
  const post=(route,data,token=csrf)=>{const form=new FormData();form.append('file',new Blob([data],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),'test.xlsx');return fetch(base+'/admin/excel/'+route,{method:'POST',headers:{cookie,origin,'x-csrf-token':token},body:form});};
  const get=route=>fetch(base+'/admin/excel/'+route,{headers:{cookie}});
  assert.equal((await fetch(base+'/admin/excel/questions/template')).status,401);
  const template=await get('questions/template');assert.equal(template.status,200);const book=new ExcelJS.Workbook();await book.xlsx.load(Buffer.from(await template.arrayBuffer()));assert.deepEqual(book.getWorksheet('题目').getRow(1).values.slice(1),qHeaders);
  const row=[category.id.toString(),'单选','题目一','选项一','选项二','','','','','','','','','A','解析','启用'];
  assert.ok(book.getWorksheet('填写说明'));
  assert.equal(book.getWorksheet('填写说明').getRow(13).getCell(2).value,'单选');
  assert.equal(book.getWorksheet('题目').getCell('B2').dataValidation.type,'list');
  assert.equal((await post('questions/import',await book.xlsx.writeBuffer())).status,400);
  const exampleData=[category.id.toString(),'单选','模板导入验证','选项一','选项二','','','','','','','','','A','解析','启用'];
  book.getWorksheet('题目').getRow(2).values=exampleData;
  let templateImport=await post('questions/import',await book.xlsx.writeBuffer());
  assert.equal(templateImport.status,200);assert.equal((await templateImport.json()).count,1);
  assert.equal(await db.question.count({where:{categoryId:category.id}}),1);
  await db.question.deleteMany({where:{categoryId:category.id,title:'模板导入验证'}});

  const invalid=[...row];invalid[13]='A,B';
  let response=await post('questions/import',await file('题目',qHeaders,[row,invalid]));
  assert.equal(response.status,400);assert.equal(await db.question.count({where:{categoryId:category.id}}),0);
  response=await post('questions/import',await file('题目',qHeaders,[row]),'wrong');assert.equal(response.status,403);
  response=await post('questions/import',await file('题目',qHeaders,[row]));assert.equal(response.status,200);assert.equal((await response.json()).count,1);
  const multi=[...row];multi[1]='多选';multi[2]='多选测试';multi[13]='A,B';
  const judge=[...row];judge[1]='判断';judge[2]='判断测试';judge[3]='正确';judge[4]='错误';judge[13]='B';
  response=await post('questions/import',await file('题目',qHeaders,[multi,judge]));assert.equal(response.status,200);assert.equal((await response.json()).count,2);
  const badCategory=[...row];badCategory[0]='18446744073709551615';
  response=await post('questions/import',await file('题目',qHeaders,[row,badCategory]));assert.equal(response.status,400);const categoryError=await response.json();assert.match(categoryError.error.details,/第 3 行/);assert.equal(await db.question.count({where:{categoryId:category.id}}),3);
  const formula=[...row];formula[2]={formula:'1+1',result:2};
  response=await post('questions/import',await file('题目',qHeaders,[formula]));assert.equal(response.status,400);assert.equal(await db.question.count({where:{categoryId:category.id}}),3);

  const excelExport=await fetch(base+'/admin/excel/questions/export',{method:'POST',headers:{cookie,origin,'x-csrf-token':csrf}});
  assert.equal(excelExport.status,200);const exported=new ExcelJS.Workbook();await exported.xlsx.load(Buffer.from(await excelExport.arrayBuffer()));assert.ok(exported.getWorksheet('题目').rowCount>=2);
  const offline=[competition.id.toString(),'线下测试','13800138000',85,'2026-12-08T00:00:00.000Z'];
  response=await post('offline/import',await file('线下成绩',rHeaders,[offline]));assert.equal(response.status,200);assert.equal((await response.json()).count,1);
  const stored=await db.offlineResult.findFirstOrThrow({where:{competitionId:competition.id}});assert.equal(stored.phoneCiphertext.includes('13800138000'),false);
  response=await post('offline/import',await file('线下成绩',rHeaders,[offline]));assert.equal(response.status,409);
  const sameChinaTime=[...offline];sameChinaTime[4]='2026-12-08 08:00';
  response=await post('offline/import',await file('线下成绩',rHeaders,[sameChinaTime]));assert.equal(response.status,409);
  const excelDate=[...offline];excelDate[4]=new Date('2026-12-08T08:00:00Z');
  response=await post('offline/import',await file('线下成绩',rHeaders,[excelDate]));assert.equal(response.status,409);

  const other=[...offline];other[1]='另一个';const invalidDate=[...offline];invalidDate[4]='2026-02-30T00:00:00Z';
  response=await post('offline/import',await file('线下成绩',rHeaders,[other,invalidDate]));assert.equal(response.status,400);assert.equal(await db.offlineResult.count({where:{competitionId:competition.id}}),1);
  response=await post('offline/import',await file('线下成绩',rHeaders,[other,offline]));assert.equal(response.status,409);assert.equal(await db.offlineResult.count({where:{competitionId:competition.id}}),1);

  const list=await (await get('offline?competitionId='+competition.id)).json();assert.equal(list.total,1);assert.equal(list.items[0].phoneMasked,'138****8000');assert.equal(list.items[0].source,'线下导入');
  assert.equal(await db.attempt.count({where:{competitionId:competition.id}}),0);
  const report=await fetch(base+'/admin/excel/offline/export',{method:'POST',headers:{cookie,origin,'x-csrf-token':csrf,'content-type':'application/json'},body:JSON.stringify({competitionId:competition.id.toString()})});
  assert.equal(report.status,200);const reportBook=new ExcelJS.Workbook();await reportBook.xlsx.load(Buffer.from(await report.arrayBuffer()));assert.equal(reportBook.getWorksheet('线下成绩报表').getRow(2).getCell(4).value,'138****8000');
  const online=await fetch(base+'/admin/excel/online/export',{method:'POST',headers:{cookie,origin,'x-csrf-token':csrf,'content-type':'application/json'},body:JSON.stringify({competitionId:competition.id.toString(),status:''})});
  assert.equal(online.status,200);const onlineBook=new ExcelJS.Workbook();await onlineBook.xlsx.load(Buffer.from(await online.arrayBuffer()));assert.equal(onlineBook.getWorksheet('在线成绩').rowCount,1);
  await db.userRole.deleteMany({where:{userId:admin.id}});const contentRole=await db.role.findUniqueOrThrow({where:{code:'CONTENT_ADMIN'}});await db.userRole.create({data:{userId:admin.id,roleId:contentRole.id}});
  assert.equal((await get('offline')).status,403);assert.equal((await post('questions/import',await file('题目',qHeaders,[row]))).status,403);

 }finally{
  if(category){await db.question.deleteMany({where:{categoryId:category.id}});await db.questionCategory.deleteMany({where:{id:category.id}});}
  if(competition){await db.offlineResult.deleteMany({where:{competitionId:competition.id}});await db.competition.deleteMany({where:{id:competition.id}});}
  if(admin){await db.auditLog.deleteMany({where:{actorId:admin.id}});await db.adminUser.deleteMany({where:{id:admin.id}});}
  await new Promise(resolve=>server.close(resolve));await db.$disconnect();
 }
});
