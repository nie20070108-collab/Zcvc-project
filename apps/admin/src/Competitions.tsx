import React, { useCallback, useEffect, useState } from 'react';
type Q = { id: string; title: string; type: string; status: string; categoryName: string };
type Selected = { id: string; title: string; score: number };
type Activity = { id: string; title: string; description: string; status: string; startAt: string; endAt: string; durationSeconds: number; resultPolicy: string; rankingEnabled: boolean };
type Form = Omit<Activity, 'id' | 'status'>;
const blank = (): Form => ({ title: '', description: '', startAt: '', endAt: '', durationSeconds: 1800, resultPolicy: 'AFTER_SUBMIT', rankingEnabled: false });
const localTime = (s: string) => { const d = new Date(s); const n = new Date(d.getTime() - d.getTimezoneOffset()*60000); return n.toISOString().slice(0,16); };
async function request(path: string, init?: RequestInit) {
  const res = await fetch('/api/v1/admin/' + path, { ...init, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...init?.headers } });
  const data = await res.json();
  if (!res.ok) { const messages: Record<string, string> = { INVALID_INPUT: '请检查活动内容、时间和选题。', INVALID_QUESTION: '所选题目或分类已停用，请检查题库。', NOT_DRAFT: '活动已发布，不能修改草稿。', FORBIDDEN: '当前账号没有竞赛管理权限。', INVALID_CSRF: '安全凭证已失效，请刷新页面。' }; throw new Error(messages[data.error?.code] || '操作失败，请稍后重试。'); }
  return data;
}
export function Competitions({ csrfToken }: { csrfToken: string }) {
  const [form, setForm] = useState<Form>(blank);
  const [selected, setSelected] = useState<Selected[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [activityPage, setActivityPage] = useState(1);
  const [activityTotal, setActivityTotal] = useState(0);
  const [questions, setQuestions] = useState<Q[]>([]);
  const [banks, setBanks] = useState<Array<{id:string;name:string}>>([]);
  const [bankId, setBankId] = useState('');
  const [qPage, setQPage] = useState(1);
  const [qTotal, setQTotal] = useState(0);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const headers = { 'x-csrf-token': csrfToken };
  const load = useCallback(async () => {
    try { const [a,q,c] = await Promise.all([request(`competitions?page=${activityPage}&pageSize=20`), request(`questions?page=${qPage}&pageSize=20${bankId ? '&categoryId=' + encodeURIComponent(bankId) : ''}`), request('question-categories')]); setBanks(c.items); setActivities(a.items); setActivityTotal(a.total); setQuestions(q.items); setQTotal(q.total); }
    catch (e) { setError(e instanceof Error ? e.message : '加载失败'); }
  }, [activityPage,qPage,bankId]);
  useEffect(() => { void load(); }, [load]);
  async function edit(a: Activity) {
    setError(''); setNotice('');
    try { const d = await request(`competitions/${a.id}`); setEditing(a.id); setForm({ title: d.title, description: d.description, startAt: localTime(d.startAt), endAt: localTime(d.endAt), durationSeconds: d.durationSeconds, resultPolicy: d.resultPolicy, rankingEnabled: d.rankingEnabled }); setSelected(d.questions.map((q: { id: string; score: number; question: { title: string } }) => ({ id: q.id, score: q.score, title: q.question.title }))); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    catch (e) { setError(e instanceof Error ? e.message : '加载失败'); }
  }
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setNotice('');
    try { if (!selected.length) throw new Error('请至少选择一道题目。'); const body = { ...form, startAt: new Date(form.startAt).toISOString(), endAt: new Date(form.endAt).toISOString(), questions: selected.map(q => ({ id: q.id, score: q.score })) }; await request(editing ? `competitions/${editing}` : 'competitions', { method: editing ? 'PUT' : 'POST', headers, body: JSON.stringify(body) }); setForm(blank()); setSelected([]); setEditing(null); setNotice('活动草稿已保存。'); if (activityPage !== 1 && !editing) setActivityPage(1); else await load(); }
    catch (e) { setError(e instanceof Error ? e.message : '保存失败'); } finally { setBusy(false); }
  }
  async function publish(a: Activity) {
    if (!window.confirm('发布后题目、答案和分值将被冻结，活动草稿不能再编辑。确定发布吗？')) return;
    setBusy(true); setError(''); setNotice('');
    try { await request(`competitions/${a.id}/publish`, { method: 'POST', headers, body: '{}' }); if (editing === a.id) { setEditing(null); setForm(blank()); setSelected([]); } setNotice('活动已发布。'); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : '发布失败'); } finally { setBusy(false); }
  }
  async function end(a:Activity){
    if(!window.confirm('确定提前结束此活动？正在答题的答卷会到期并自动结算。'))return;
    setBusy(true);setError('');setNotice('');
    try{await request(`competitions/${a.id}/end`,{method:'POST',headers,body:'{}'});setNotice('活动已结束，未完成的答卷将自动结算。');await load();}
    catch(e){setError(e instanceof Error?e.message:'结束失败');}finally{setBusy(false);}
  }
  return <><div className="eyebrow">COMPETITIONS</div><h1>竞赛活动</h1><p>配置活动时间、题目和分值；发布时保存题目快照。访客可填写姓名和手机号后参赛。</p>{error && <div className="error" role="alert">{error}</div>}{notice && <div className="notice" role="status">{notice}</div>}
  <section className="panel"><div className="panel-title">{editing ? '编辑活动草稿' : '新建活动草稿'}</div><form className="category-form" onSubmit={save}>
    <label className="form-field-wide">活动标题<input required maxLength={120} value={form.title} onChange={e => setForm({...form, title:e.target.value})}/></label>
    <label className="form-field-wide">活动简介<textarea maxLength={10000} value={form.description} onChange={e => setForm({...form, description:e.target.value})}/></label>
    <label>开始时间<input required type="datetime-local" value={form.startAt} onChange={e => setForm({...form,startAt:e.target.value})}/></label>
    <label>结束时间<input required type="datetime-local" value={form.endAt} onChange={e => setForm({...form,endAt:e.target.value})}/></label>
    <label>答题时长（秒）<input required type="number" min={60} max={86400} value={form.durationSeconds} onChange={e => setForm({...form,durationSeconds:Number(e.target.value)})}/></label>
    <label>成绩显示<select value={form.resultPolicy} onChange={e => setForm({...form,resultPolicy:e.target.value})}><option value="AFTER_SUBMIT">提交后</option><option value="AFTER_END">活动结束后</option><option value="NEVER">不展示</option></select></label>
    <label><input type="checkbox" checked={form.rankingEnabled} onChange={e => setForm({...form,rankingEnabled:e.target.checked})}/> 启用排行榜</label>
    <div><strong>选择题目</strong><p>选择题目后可设置每题分值；已选 {selected.length} 题。切换题库不会清空已选题目。</p><label className="question-filter">筛选题库<select value={bankId} onChange={e => { setBankId(e.target.value); setQPage(1); }}><option value="">全部题库</option>{banks.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><div className="table-wrap"><table><thead><tr><th>选择</th><th>题目</th><th>题库</th><th>状态</th></tr></thead><tbody>{questions.map(q => <tr key={q.id}><td><input aria-label={`选择题目 ${q.title}`} type="checkbox" disabled={q.status !== 'ACTIVE' && !selected.some(x=>x.id===q.id)} checked={selected.some(x=>x.id===q.id)} onChange={e => setSelected(e.target.checked ? [...selected,{ id:q.id,title:q.title,score:1 }] : selected.filter(x=>x.id!==q.id))}/></td><td>{q.title}</td><td>{q.categoryName}</td><td>{q.status === 'ACTIVE' ? '启用' : '停用'}</td></tr>)}</tbody></table></div><div className="pagination"><button type="button" className="secondary" disabled={qPage<=1} onClick={()=>setQPage(qPage-1)}>上一页</button><span>题库第 {qPage} 页</span><button type="button" className="secondary" disabled={qPage*20>=qTotal} onClick={()=>setQPage(qPage+1)}>下一页</button></div></div>
    {selected.length > 0 && <div><strong>已选题目和分值</strong>{selected.map((q,i) => <div className="form-actions selected-question" key={q.id}><span>{i+1}. {q.title}</span><label>分值<input type="number" required min={1} max={10000} value={q.score} onChange={e => setSelected(selected.map(x=>x.id===q.id?{...x,score:Number(e.target.value)}:x))}/></label><button type="button" className="secondary" onClick={()=>setSelected(selected.filter(x=>x.id!==q.id))}>移除</button></div>)}</div>}
    <div className="form-actions"><button disabled={busy}>保存草稿</button>{editing && <button type="button" className="secondary" onClick={()=>{setEditing(null);setForm(blank());setSelected([]);}}>取消编辑</button>}</div>
  </form></section>
  <section className="panel"><div className="panel-title">活动列表 <small>共 {activityTotal} 项</small></div><div className="table-wrap"><table><thead><tr><th>活动 ID</th><th>标题</th><th>状态</th><th>开始时间</th><th>结束时间</th><th>操作</th></tr></thead><tbody>{activities.map(a=><tr key={a.id}><td>{a.id}</td><td>{a.title}</td><td>{a.status === 'DRAFT' ? '草稿' : a.status === 'PUBLISHED' ? '已发布' : '已结束'}</td><td>{new Date(a.startAt).toLocaleString()}</td><td>{new Date(a.endAt).toLocaleString()}</td><td>{a.status === 'PUBLISHED' && <button type="button" className="link-button" disabled={busy} onClick={()=>void end(a)}>结束活动</button>}{a.status === 'DRAFT' && <><button type="button" className="link-button" disabled={busy} onClick={()=>void edit(a)}>编辑</button><button type="button" className="link-button" disabled={busy} onClick={()=>void publish(a)}>发布</button></>}</td></tr>)}</tbody></table></div><div className="pagination"><button type="button" className="secondary" disabled={activityPage<=1} onClick={()=>setActivityPage(activityPage-1)}>上一页</button><span>第 {activityPage} 页</span><button type="button" className="secondary" disabled={activityPage*20>=activityTotal} onClick={()=>setActivityPage(activityPage+1)}>下一页</button></div></section></>;
}
