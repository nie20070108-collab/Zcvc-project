import { Router, type Request, type Response, type RequestHandler } from 'express';
import { createCipheriv, createHmac, randomBytes } from 'node:crypto';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import multer from 'multer';
import type { PrismaClient } from '../../generated/prisma/client.js';
import { questionInput } from './questions.js';
import { masked } from './results.js';

type Authorize=(req:Request,res:Response,write:boolean)=>Promise<bigint|null>;
type Keys={encryptionKey:Buffer;hmacKey:Buffer};
const wrap=(fn:(req:Request,res:Response)=>Promise<void>):RequestHandler=>(req,res,next)=>{void fn(req,res).catch(next);};
const fail=(res:Response,status:number,code:string,details?:unknown)=>res.status(status).json({error:{code,requestId:res.locals.requestId,details}});
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:2*1024*1024,files:1,fields:0,parts:1}}).single('file');
const idOf=(v:unknown):bigint|null=>typeof v==='string' && /^[1-9][0-9]{0,19}$/.test(v) && BigInt(v)<=18446744073709551615n ? BigInt(v):null;
const qHeaders=['分类ID','题型','题目','选项A','选项B','选项C','选项D','选项E','选项F','选项G','选项H','选项I','选项J','正确答案','解析','状态'];
const rHeaders=['活动ID','姓名','手机号','分数','完成时间'];
const letters='ABCDEFGHIJ';
function textCell(cell:ExcelJS.Cell):string {
  const value=cell.value;
  if(value===null || value===undefined)return '';
  if(typeof value==='string')return value.trim();
  if(typeof value==='number' && Number.isFinite(value))return String(value);
  if(value instanceof Date && !Number.isNaN(value.getTime()))return value.toISOString().slice(0,19).replace('T',' ');
  throw new Error('不支持公式、链接或富文本单元格');
}
async function openWorkbook(buffer:Buffer,sheetName:string,headers:string[]) {
  if(buffer.length<22 || buffer.readUInt32LE(0)!==0x04034b50)throw new Error('请选择 .xlsx 文件');
  const zip=await JSZip.loadAsync(buffer,{checkCRC32:false});
  const files=Object.values(zip.files).filter(x=>!x.dir);
  if(files.length>100)throw new Error('文件结构过大');
  let total=0;
  for(const file of files){
    const meta=(file as unknown as {_data?:{uncompressedSize?:number}})._data;
    if(!meta || typeof meta.uncompressedSize!=='number')throw new Error('文件结构不受支持');
    total+=meta.uncompressedSize;if(total>16*1024*1024)throw new Error('文件解压后过大');
    if(/^xl\/worksheets\/sheet\d+\.xml$/.test(file.name)){
      const xml=await file.async('string');
      for(const match of xml.matchAll(/<row\b[^>]*\br=["'](\d+)["']/g))if(Number(match[1])>1001)throw new Error('最多导入 1000 行');
    }
  }
  const book=new ExcelJS.Workbook();await book.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  const names=book.worksheets.map(sheet=>sheet.name);
  if(names[0]!==sheetName || !(names.length===1 || (sheetName==='题目' && names.length===2 && names[1]==='填写说明')))throw new Error('工作表名称或数量不正确，请使用模板');
  const sheet=book.worksheets[0];if(sheet.rowCount>1001 || sheet.columnCount>headers.length || sheet.model.merges.length)throw new Error('表格行列过多或包含合并单元格');
  for(let i=0;i<headers.length;i++)if(textCell(sheet.getRow(1).getCell(i+1))!==headers[i])throw new Error('表头不匹配，请使用模板');
  return sheet;
}
function workbook(name:string,headers:string[],rows:(string|number)[][]){
  const book=new ExcelJS.Workbook(),sheet=book.addWorksheet(name);
  sheet.addRow(headers); for(const row of rows)sheet.addRow(row);
  sheet.views=[{state:'frozen',ySplit:1}];sheet.getRow(1).font={bold:true};
  sheet.columns.forEach((column,index)=>{column.width=index===2?35:20;});
  return book;
}
function questionTemplate(){
  const book=workbook('题目',qHeaders,[]),sheet=book.getWorksheet('题目')!;
  sheet.properties.defaultRowHeight=21;
  const header=sheet.getRow(1);header.height=32;header.alignment={vertical:'middle',wrapText:true};
  header.eachCell(cell=>{cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFEAF2FA'}};cell.font={bold:true,color:{argb:'FF17365D'}};cell.border={bottom:{style:'thin',color:{argb:'FFAAC5DF'}}};});
  sheet.getColumn(1).width=15;sheet.getColumn(2).width=13;sheet.getColumn(3).width=45;
  for(let column=4;column<=13;column++)sheet.getColumn(column).width=20;
  sheet.getColumn(14).width=20;sheet.getColumn(15).width=38;sheet.getColumn(16).width=12;
  sheet.getCell('A1').note='必填。在后台「题目管理」的分类列表查看分类 ID；请先创建并启用分类。';
  sheet.getCell('B1').note='必填。从下拉列表选择单选、多选或判断。';
  sheet.getCell('C1').note='必填。填写完整题目，最多 2000 字。';
  sheet.getCell('D1').note='从 A 开始连续填写，至少 2 个选项，最多 10 个；判断题 A 必须为正确，B 必须为错误。';
  sheet.getCell('N1').note='填写正确选项字母。单选或判断填 A 或 B；多选用英文逗号分隔，例如 A,C。';
  sheet.getCell('O1').note='选填，最多 5000 字。';
  sheet.getCell('P1').note='选填，默认为启用。可选启用或停用。';
  for(let row=2;row<=1001;row++){
    sheet.getCell(`B${row}`).dataValidation={type:'list',allowBlank:false,formulae:['"单选,多选,判断"'],showErrorMessage:true,errorTitle:'题型不正确',error:'请选择单选、多选或判断。'};
    sheet.getCell(`P${row}`).dataValidation={type:'list',allowBlank:true,formulae:['"启用,停用"'],showErrorMessage:true,errorTitle:'状态不正确',error:'请选择启用或停用。'};
  }
  const help=book.addWorksheet('填写说明');
  help.columns=[{width:18},{width:92}];
  help.addRows([
    ['题目导入填写说明','请在“题目”工作表从第 2 行开始填写；本说明页的示例不会被导入。不要修改表头。'],
    ['使用顺序','先在后台题目管理创建并启用分类，查看分类 ID；再填写题目表并保存为 .xlsx。'],
    ['分类 ID','必填，填写已启用分类的数字 ID，不能填写分类名称。下方示例中的 1 仅用于说明，请改成自己的分类 ID。'],
    ['题型','必填；选择单选、多选或判断。也接受单选题、多选题、判断题或对应英文类型。'],
    ['题目','必填，最多 2000 字；每行一题。'],
    ['选项 A–J','从 A 开始连续填写，至少 2 项，最多 10 项；不能中间留空；每项最多 500 字，不可重复。'],
    ['判断题','选项 A 固定填写“正确”，选项 B 固定填写“错误”；不能填写其他选项。'],
    ['正确答案','填选项字母，不是选项内容。单选/判断填一个字母；多选至少两个字母，用英文逗号分隔，例如 A,C。'],
    ['解析与状态','解析选填，最多 5000 字；状态选填，默认为启用。'],
    ['导入规则','仅新增题目，不覆盖已有题目；发现错误时整批不导入。最多 1000 行、文件 2 MB。'],
    ['示例说明','以下仅供参考，不在“题目”表中，不会被导入。'],
  ]);
  help.addRow(qHeaders);
  const example=(type:string,title:string,opts:string[],answer:string,analysis:string)=>
    ['1',type,title,...Array.from({length:10},(_,i)=>opts[i]??''),answer,analysis,'启用'];
  help.addRow(example('单选','福建省的省会是哪里？',['福州','厦门','泉州'],'A','福州是福建省省会。'));
  help.addRow(example('多选','以下哪些城市位于福建？',['漳州','泉州','杭州'],'A,B','漳州和泉州位于福建。'));
  help.addRow(example('判断','福建位于中国东南沿海。',['正确','错误'],'A','福建位于中国东南沿海。'));
  help.getRow(1).font={bold:true,size:14};help.getRow(12).font={bold:true};help.views=[{state:'frozen',ySplit:1}];
  help.getColumn(1).width=18;help.getColumn(2).width=90;
  for(let col=3;col<=16;col++)help.getColumn(col).width=20;
  for(let row=1;row<=11;row++){help.getRow(row).alignment={vertical:'middle',wrapText:true};help.getRow(row).height=row===1?35:30;}
  return book;
}
async function sendWorkbook(res:Response,name:string,book:ExcelJS.Workbook){
  const output=await book.xlsx.writeBuffer();
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition',`attachment; filename="${name}.xlsx"`);res.send(Buffer.from(output));
}
async function uploaded(req:Request,res:Response):Promise<Buffer|null>{
  try{await new Promise<void>((resolve,reject)=>upload(req,res,e=>e?reject(e):resolve()));}
  catch(error){fail(res,error instanceof multer.MulterError && error.code==='LIMIT_FILE_SIZE'?413:400,'INVALID_UPLOAD');return null;}
  if(!req.file){fail(res,400,'INVALID_UPLOAD');return null;}return req.file.buffer;
}
function completedTime(raw:string):Date|null {
  const local=raw.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if(local){
    const [,y,m,d,h,min,sec='0']=local, values=[y,m,d,h,min,sec].map(Number);
    const time=new Date(Date.UTC(values[0],values[1]-1,values[2],values[3]-8,values[4],values[5]));
    const check=new Date(time.getTime()+8*3600000);
    if(check.getUTCFullYear()!==values[0]||check.getUTCMonth()+1!==values[1]||check.getUTCDate()!==values[2]||check.getUTCHours()!==values[3]||check.getUTCMinutes()!==values[4]||check.getUTCSeconds()!==values[5])return null;
    return time;
  }
  if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(raw))return null;
  const result=new Date(raw), canonical=raw.replace(/(\.\d{1,3})?Z$/,(_m,fraction:string|undefined)=>(fraction??'.000').padEnd(4,'0')+'Z');
  return Number.isFinite(result.getTime()) && result.toISOString()===canonical ? result : null;
}
function questionRow(row:ExcelJS.Row){
  const values=qHeaders.map((_,i)=>textCell(row.getCell(i+1)));
  const [categoryId,typeRaw,title,...rest]=values;
  const options=rest.slice(0,10); const answer=rest[10].toUpperCase().split(/[,，、\s]+/).filter(Boolean);const analysis=rest[11];const status=rest[12]||'启用';
  const type=({'单选':'SINGLE','单选题':'SINGLE','SINGLE':'SINGLE','多选':'MULTIPLE','多选题':'MULTIPLE','MULTIPLE':'MULTIPLE','判断':'TRUE_FALSE','判断题':'TRUE_FALSE','TRUE_FALSE':'TRUE_FALSE'} as Record<string,string>)[typeRaw];
  if(new Set(answer).size!==answer.length || answer.some(a=>!letters.includes(a) || a.length!==1))throw new Error('正确答案请填写 A 或 A,B');
  if(options.some((v,i)=>v && options.slice(0,i).some(x=>!x)))throw new Error('选项必须从 A 开始连续填写');
  const valid=options.filter(Boolean);
  if(answer.some(a=>letters.indexOf(a)>=valid.length))throw new Error('正确答案超出选项范围');
  const data=questionInput({categoryId,type,title,analysis,status:status==='启用'?'ACTIVE':status==='停用'?'DISABLED':status,options:valid.map((content,i)=>({content,isCorrect:answer.includes(letters[i])}))});
  if(!data)throw new Error('题型、选项或正确答案不符合规则');
  return data;
}
function rowsOf(sheet:ExcelJS.Worksheet,cols:number){
  const rows:ExcelJS.Row[]=[];
  for(let n=2;n<=sheet.rowCount;n++){const row=sheet.getRow(n);let any=false;for(let i=1;i<=cols;i++)if(textCell(row.getCell(i))!=='')any=true;if(any)rows.push(row);}
  if(!rows.length)throw new Error('没有可导入的数据');return rows;
}
export function createExcelRouter(db:PrismaClient,authorize:Authorize,keys:Keys){
  const router=Router();
  router.get('/questions/template',wrap(async(req,res)=>{if(await authorize(req,res,false)===null)return;await sendWorkbook(res,'question-template',questionTemplate());}));
  router.post('/questions/export',wrap(async(req,res)=>{
    const actorId=await authorize(req,res,true);if(actorId===null)return;
    const items=await db.$transaction(async tx=>{const found=await tx.question.findMany({take:10001,orderBy:{id:'asc'},include:{options:{orderBy:{sortOrder:'asc'}}}});if(found.length>10000)return null;await tx.auditLog.create({data:{actorId,action:'QUESTION_EXCEL_EXPORT',targetType:'question',targetId:'all',metadata:{count:found.length}}});return found;});
    if(!items){fail(res,400,'EXPORT_TOO_LARGE');return;}
    const rows=items.map(q=>{const options=q.options.map(o=>o.content);const answer=q.options.map((o,i)=>o.isCorrect?letters[i]:'').filter(Boolean).join(',');return [q.categoryId.toString(),q.type,q.title,...Array.from({length:10},(_,i)=>options[i]??''),answer,q.analysis??'',q.status==='ACTIVE'?'启用':'停用'];});
    await sendWorkbook(res,'questions',workbook('题目',qHeaders,rows));
  }));
  router.post('/questions/import',wrap(async(req,res)=>{
    const actorId=await authorize(req,res,true);if(actorId===null)return;const data=await uploaded(req,res);if(!data)return;
    let parsed:ReturnType<typeof questionRow>[];const rowNumbers:number[]=[];
    try{const sheet=await openWorkbook(data,'题目',qHeaders);const rows=rowsOf(sheet,qHeaders.length);const errors:string[]=[];parsed=[];
      for(const row of rows){try{parsed.push(questionRow(row));rowNumbers.push(row.number);}catch(e){if(errors.length<50)errors.push(`第 ${row.number} 行：${e instanceof Error?e.message:'无效数据'}`);}}
      if(errors.length){fail(res,400,'INVALID_ROWS',errors);return;}
    }catch(e){fail(res,400,'INVALID_WORKBOOK',e instanceof Error?e.message:'文件无效');return;}
    const ids=[...new Set(parsed.map(q=>q.categoryId.toString()))].map(BigInt).sort((a,b)=>a<b?-1:a>b?1:0);
    const result=await db.$transaction(async tx=>{
      for(const id of ids){const row=await tx.$queryRaw<Array<{status:string}>>`SELECT status FROM question_categories WHERE id = ${id} FOR UPDATE`;if(!row.length||row[0].status!=='ACTIVE')return id.toString();}
      for(const q of parsed)await tx.question.create({data:{categoryId:q.categoryId,type:q.type,title:q.title,analysis:q.analysis,status:q.status,createdBy:actorId,options:{create:q.options}}});
      await tx.auditLog.create({data:{actorId,action:'QUESTION_EXCEL_IMPORT',targetType:'question',targetId:'batch',metadata:{count:parsed.length}}});return null;
    },{timeout:30000});
    if(result!==null){const affected=parsed.flatMap((q,i)=>q.categoryId.toString()===result?[rowNumbers[i]]:[]).slice(0,20).join('、');fail(res,400,'INVALID_CATEGORY',`分类 ID ${result} 不存在或已停用，请检查第 ${affected} 行；未导入任何题目`);return;}
    res.json({count:parsed.length});
  }));

  router.post('/online/export',wrap(async(req,res)=>{
    const actorId=await authorize(req,res,true);if(actorId===null)return;
    const {competitionId:raw,status}=req.body??{},competitionId=raw===undefined||raw===''?undefined:idOf(raw);
    if((raw!==undefined&&raw!==''&&!competitionId)||(status!==undefined&&status!==''&&!['IN_PROGRESS','SUBMITTED','EXPIRED'].includes(status))){fail(res,400,'INVALID_INPUT');return;}
    const where={...(competitionId?{competitionId}:{}),...(status?{status:status as 'IN_PROGRESS'|'SUBMITTED'|'EXPIRED'}:{})};
    const items=await db.$transaction(async tx=>{const found=await tx.attempt.findMany({where,take:10001,orderBy:{id:'desc'},include:{competition:{select:{title:true}}}});if(found.length>10000)return null;await tx.auditLog.create({data:{actorId,action:'ONLINE_RESULTS_EXCEL_EXPORT',targetType:'competition',targetId:competitionId?.toString()??'all',metadata:{count:found.length}}});return found;});
    if(!items){fail(res,400,'EXPORT_TOO_LARGE');return;}
    const headers=['活动ID','活动名称','姓名','手机号（脱敏）','成绩','状态','开始时间(UTC)','完成时间(UTC)','来源'];
    const rows=items.map(a=>[a.competitionId.toString(),a.competition.title,a.participantName,masked(a.phoneCiphertext,keys.encryptionKey),a.totalScore??'',a.status,a.startedAt.toISOString(),a.effectiveFinishAt?.toISOString()??'','在线答题']);
    await sendWorkbook(res,'online-results',workbook('在线成绩',headers,rows));
  }));
  router.get('/offline',wrap(async(req,res)=>{
    if(await authorize(req,res,false)===null)return;
    const page=req.query.page??'1',raw=req.query.competitionId,id=raw===undefined?undefined:idOf(raw);
    if(typeof page!=='string'||!/^[1-9][0-9]{0,5}$/.test(page)||(raw!==undefined&&!id)){fail(res,400,'INVALID_INPUT');return;}
    const where=id?{competitionId:id}:{};
    const [items,total]=await db.$transaction([db.offlineResult.findMany({where,take:20,skip:(Number(page)-1)*20,orderBy:{id:'desc'},include:{competition:{select:{title:true}}}}),db.offlineResult.count({where})]);
    res.setHeader('Cache-Control','no-store');res.json({items:items.map(a=>({id:a.id.toString(),competitionId:a.competitionId.toString(),competitionTitle:a.competition.title,name:a.participantName,phoneMasked:masked(a.phoneCiphertext,keys.encryptionKey),score:a.score,completedAt:a.completedAt,source:'线下导入'})),total,page:Number(page),pageSize:20});
  }));
  router.post('/offline/export',wrap(async(req,res)=>{
    const actorId=await authorize(req,res,true);if(actorId===null)return;
    const raw=req.body?.competitionId,id=raw===undefined||raw===''?undefined:idOf(raw);
    if(raw!==undefined&&raw!==''&&!id){fail(res,400,'INVALID_INPUT');return;}
    const items=await db.$transaction(async tx=>{const found=await tx.offlineResult.findMany({where:id?{competitionId:id}:{},take:10001,orderBy:{id:'desc'},include:{competition:{select:{title:true}}}});if(found.length>10000)return null;await tx.auditLog.create({data:{actorId,action:'OFFLINE_RESULTS_EXCEL_EXPORT',targetType:'competition',targetId:id?.toString()??'all',metadata:{count:found.length}}});return found;});
    if(!items){fail(res,400,'EXPORT_TOO_LARGE');return;}
    const headers=['活动ID','活动名称','姓名','手机号（脱敏）','分数','完成时间(UTC)','来源'];
    const rows=items.map(a=>[a.competitionId.toString(),a.competition.title,a.participantName,masked(a.phoneCiphertext,keys.encryptionKey),a.score,a.completedAt.toISOString(),'线下导入']);
    await sendWorkbook(res,'offline-results',workbook('线下成绩报表',headers,rows));
  }));
  router.get('/offline/template',wrap(async(req,res)=>{if(await authorize(req,res,false)===null)return;await sendWorkbook(res,'offline-result-template',workbook('线下成绩',rHeaders,[]));}));
  router.post('/offline/import',wrap(async(req,res)=>{
    const actorId=await authorize(req,res,true);if(actorId===null)return;const data=await uploaded(req,res);if(!data)return;
    type Row={competitionId:bigint;participantName:string;phone:string;score:number;completedAt:Date;dedupHash:string};
    const parsed:Row[]=[];
    try{const sheet=await openWorkbook(data,'线下成绩',rHeaders),rows=rowsOf(sheet,rHeaders.length),errors:string[]=[];
      for(const row of rows){try{
        const [raw,name,phone,scoreRaw,dateRaw]=rHeaders.map((_,i)=>textCell(row.getCell(i+1)));const competitionId=idOf(raw),score=Number(scoreRaw);
        const completedAt=completedTime(dateRaw);
        if(!competitionId||!name||[...name].length>50||!/^1[3-9][0-9]{9}$/.test(phone)||!scoreRaw||!Number.isInteger(score)||score<0||score>1000000||!completedAt)throw new Error('活动ID、姓名、手机号、整数分数或完成时间不合法');
        const dedupHash=createHmac('sha256',keys.hmacKey).update('offline:').update(JSON.stringify([raw,name,phone,completedAt.toISOString()])).digest('hex');
        parsed.push({competitionId,participantName:name,phone,score,completedAt,dedupHash});
      }catch(e){if(errors.length<50)errors.push(`第 ${row.number} 行：${e instanceof Error?e.message:'无效数据'}`);}}
      if(errors.length){fail(res,400,'INVALID_ROWS',errors);return;}
      if(new Set(parsed.map(r=>r.dedupHash)).size!==parsed.length){fail(res,400,'INVALID_ROWS',['文件内存在线下成绩重复记录']);return;}
    }catch(e){fail(res,400,'INVALID_WORKBOOK',e instanceof Error?e.message:'文件无效');return;}
    const ids=[...new Set(parsed.map(x=>x.competitionId.toString()))].map(BigInt).sort((a,b)=>a<b?-1:a>b?1:0);
    const outcome=await db.$transaction(async tx=>{
      for(const id of ids){const row=await tx.$queryRaw<Array<{id:bigint}>>`SELECT id FROM competitions WHERE id = ${id} FOR UPDATE`;if(!row.length)return 'category';}
      if(await tx.offlineResult.count({where:{dedupHash:{in:parsed.map(x=>x.dedupHash)}}}))return 'duplicate';
      for(const item of parsed){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',keys.encryptionKey,iv),cipher=Buffer.concat([c.update(item.phone,'utf8'),c.final()]);
        await tx.offlineResult.create({data:{competitionId:item.competitionId,participantName:item.participantName,phoneCiphertext:['v1',iv.toString('hex'),c.getAuthTag().toString('hex'),cipher.toString('hex')].join(':'),phoneLookupHmac:createHmac('sha256',keys.hmacKey).update('phone:').update(item.phone).digest('hex'),dedupHash:item.dedupHash,score:item.score,completedAt:item.completedAt,importedBy:actorId}});
      }
      await tx.auditLog.create({data:{actorId,action:'OFFLINE_RESULTS_IMPORT',targetType:'offline_result',targetId:'batch',metadata:{count:parsed.length}}});return 'ok';
    },{timeout:30000});
    if(outcome!=='ok'){fail(res,409,outcome==='duplicate'?'DUPLICATE_RESULT':'INVALID_COMPETITION');return;}
    res.json({count:parsed.length});
  }));
  return router;
}
