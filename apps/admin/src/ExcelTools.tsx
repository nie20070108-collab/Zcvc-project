import React, { useState } from 'react';

type Props={kind:'questions'|'offline';csrfToken:string;competitionId?:string;onImported:()=>void};
async function fileRequest(path:string,init?:RequestInit){
  const response=await fetch('/api/v1/admin/excel/'+path,{credentials:'same-origin',...init});
  if(!response.ok){let data;try{data=await response.json();}catch{}
    const details=data?.error?.details;
    const messages:Record<string,string>={INVALID_UPLOAD:'文件无效或超过 2MB。',INVALID_WORKBOOK:'表格格式不正确。',INVALID_CATEGORY:'题目分类不存在或已停用。',DUPLICATE_RESULT:'已存在相同的线下成绩，整批未导入。',INVALID_COMPETITION:'活动 ID 不存在。',EXPORT_TOO_LARGE:'超过 10000 条，请缩小导出范围。',FORBIDDEN:'当前账号没有操作权限。',INVALID_CSRF:'安全凭证已失效，请刷新页面。'};
    throw new Error(Array.isArray(details)?details.join('；'):typeof details==='string'?details:messages[data?.error?.code]||'操作失败，请检查文件或权限。');
  }
  return response;
}
function saveFile(response:Response,filename:string){return response.blob().then(blob=>{const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});}
export function ExcelTools({kind,csrfToken,competitionId,onImported}:Props){
  const [file,setFile]=useState<File|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[inputKey,setInputKey]=useState(0);
  const label=kind==='questions'?'题目':'线下成绩';
  async function download(type:'template'|'export'){
    setBusy(true);setError('');setNotice('');
    try{const response=await fileRequest(kind+'/'+type,type==='export'?{method:'POST',headers:{'Content-Type':'application/json','x-csrf-token':csrfToken},body:JSON.stringify({competitionId:competitionId||''})}:undefined);await saveFile(response,kind+'-'+type+'.xlsx');}
    catch(e){setError(e instanceof Error?e.message:'下载失败');}finally{setBusy(false);}
  }
  async function submit(e:React.FormEvent){
    e.preventDefault();if(!file)return;setBusy(true);setError('');setNotice('');
    try{const form=new FormData();form.append('file',file);const response=await fileRequest(kind+'/import',{method:'POST',headers:{'x-csrf-token':csrfToken},body:form});const data=await response.json();setNotice(`成功导入 ${data.count} 条${label}。`);setFile(null);setInputKey(n=>n+1);onImported();}
    catch(e){setError(e instanceof Error?e.message:'导入失败');}finally{setBusy(false);}
  }
  return <section className="panel"><div className="panel-title">{label} Excel 导入导出</div>
    {kind==='questions'?<p>先下载模板，查看“填写说明”工作表中的详细规则和示例；在“题目”工作表从第 2 行开始填写。分类 ID 在下方分类列表查看。导入只新增题目，不修改已有题目。</p>:<p>线下成绩单独保存，不覆盖在线答卷，也不计入在线排行榜和统计。模板填写活动 ID、姓名、手机号、整数分数和 完成时间（例：2026-12-08 08:00，按北京时间；也支持 UTC 格式）。同一活动、姓名、手机号、完成时间的重复记录会被拒绝。导出报表中的手机号脱敏，不能直接用于再次导入。</p>}
    <p>仅支持 .xlsx，最大 2MB，每次最多 1000 行。发现错误时整批不导入，最多显示前 50 条错误。</p>
    <div className="form-actions"><button type="button" className="secondary" disabled={busy} onClick={()=>void download('template')}>下载导入模板</button><button type="button" className="secondary" disabled={busy} onClick={()=>void download('export')}>导出{label} Excel</button></div>
    <form className="excel-upload" onSubmit={submit}><label>选择 Excel 文件<input key={inputKey} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={e=>{setFile(e.target.files?.[0]??null);setError('');}} /></label><button disabled={!file||busy}>{busy?'处理中…':'导入 Excel'}</button></form>
    {error && <div className="error" role="alert">{error}</div>}{notice && <div className="notice" role="status">{notice}</div>}
  </section>;
}
export async function downloadOnlineExcel(csrfToken:string,competitionId:string,status:string){
  const response=await fileRequest('online/export',{method:'POST',headers:{'Content-Type':'application/json','x-csrf-token':csrfToken},body:JSON.stringify({competitionId,status})});
  await saveFile(response,'online-results.xlsx');
}
