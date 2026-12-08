import React, { useCallback, useEffect, useState } from 'react';
import { ExcelTools } from './ExcelTools';
type Cat = { id: string; name: string; status: 'ACTIVE' | 'DISABLED'; questionCount: number };
type Opt = { content: string; isCorrect: boolean };
type Draft = { categoryId: string; type: 'SINGLE' | 'MULTIPLE' | 'TRUE_FALSE'; title: string; analysis: string; status: 'ACTIVE' | 'DISABLED'; options: Opt[]; version?: number };
type Row = { id: string; title: string; type: Draft['type']; categoryName: string; status: Draft['status'] };
type Listing = { items: Row[]; total: number; pageSize: number };
const blank = (): Draft => ({ categoryId: '', type: 'SINGLE', title: '', analysis: '', status: 'ACTIVE', options: [{ content: '', isCorrect: true }, { content: '', isCorrect: false }] });
const types = { SINGLE: '单选题', MULTIPLE: '多选题', TRUE_FALSE: '判断题' };
async function request(path: string, init?: RequestInit) {
  const res = await fetch('/api/v1/admin/' + path, { ...init, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...init?.headers } });
  const data = await res.json();
  if (!res.ok) {
    const msg: Record<string, string> = { QUESTION_IN_USE: '题目已被竞赛活动引用，无法删除。请保留题目或将其停用。', NOT_FOUND: '记录不存在，可能已被删除，请刷新页面。', VERSION_CONFLICT: '题目已被其他人修改，请重新打开后编辑。', INVALID_QUESTION: '请检查题目、选项及正确答案。', INVALID_CATEGORY: '请选择启用的分类。', FORBIDDEN: '当前账号没有题库管理权限。', INVALID_CSRF: '安全凭证已失效，请刷新页面。', UNAUTHENTICATED: '登录已过期，请重新登录。' };
    throw new Error(msg[data.error?.code] || '操作失败，请稍后重试。');
  }
  return data;
}
export function Questions({ csrfToken }: { csrfToken: string }) {
  const [categories, setCategories] = useState<Cat[]>([]);
  const [categoryName, setCategoryName] = useState('');
  const [category, setCategory] = useState<Cat | null>(null);
  const [draft, setDraft] = useState<Draft>(blank);
  const [editing, setEditing] = useState<string | null>(null);
  const [result, setResult] = useState<Listing | null>(null);
  const [page, setPage] = useState(1);
  const [filterCategory, setFilterCategory] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const headers = { 'x-csrf-token': csrfToken };
  const load = useCallback(async () => {
    try { const [cats, list] = await Promise.all([request('question-categories'), request(`questions?page=${page}&pageSize=20${filterCategory ? '&categoryId=' + encodeURIComponent(filterCategory) : ''}`)]); setCategories(cats.items); setResult(list); }
    catch (e) { setError(e instanceof Error ? e.message : '加载失败'); }
  }, [page, filterCategory]);
  useEffect(() => { void load(); }, [load]);
  async function saveCategory(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setNotice('');
    try { await request(category ? `question-categories/${category.id}` : 'question-categories', { method: category ? 'PUT' : 'POST', headers, body: JSON.stringify(category ? { name: categoryName, status: category.status } : { name: categoryName }) }); setCategoryName(''); setCategory(null); setNotice('分类已保存。'); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : '保存失败'); } finally { setBusy(false); }
  }
  async function removeCategory(item: Cat) {
    if (!window.confirm(`确定删除题库“${item.name}”及其中全部 ${item.questionCount} 道题目吗？此操作无法撤销；被竞赛引用的题库不能删除。`)) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await request(`question-categories/${item.id}`, { method: 'DELETE', headers });
      if (category?.id === item.id) { setCategory(null); setCategoryName(''); }
      if (draft.categoryId === item.id) { setDraft(blank()); setEditing(null); }
      setNotice('题库及其中题目已删除。');
      if (filterCategory === item.id) { setFilterCategory(''); setPage(1); }
      else if (page !== 1) setPage(1); else await load();
    } catch (e) { setError(e instanceof Error ? e.message : '删除失败'); } finally { setBusy(false); }
  }
  async function removeQuestion(row: Row) {
    if (!window.confirm(`确定删除题目“${row.title}”吗？此操作无法撤销。`)) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await request(`questions/${row.id}`, { method: 'DELETE', headers });
      if (editing === row.id) { setDraft(blank()); setEditing(null); }
      setNotice('题目已删除。');
      if (result?.items.length === 1 && page > 1) setPage(page - 1); else await load();
    } catch (e) { setError(e instanceof Error ? e.message : '删除失败'); } finally { setBusy(false); }
  }
  async function edit(row: Row) {
    setError(''); setNotice('');
    try { setDraft(await request(`questions/${row.id}`)); setEditing(row.id); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    catch (e) { setError(e instanceof Error ? e.message : '加载失败'); }
  }
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setNotice('');
    try { await request(editing ? `questions/${editing}` : 'questions', { method: editing ? 'PUT' : 'POST', headers, body: JSON.stringify({ ...draft, expectedVersion: draft.version }) }); setDraft(blank()); setEditing(null); setNotice('题目已保存。'); if (page !== 1 && !editing) setPage(1); else await load(); }
    catch (e) { setError(e instanceof Error ? e.message : '保存失败'); } finally { setBusy(false); }
  }
  function changeType(type: Draft['type']) {
    setDraft({ ...draft, type, options: type === 'TRUE_FALSE' ? [{ content: '正确', isCorrect: true }, { content: '错误', isCorrect: false }] : [{ content: '', isCorrect: true }, { content: '', isCorrect: type === 'MULTIPLE' }] });
  }
  function updateOption(index: number, changes: Partial<Opt>) {
    setDraft({ ...draft, options: draft.options.map((o, i) => changes.isCorrect && draft.type !== 'MULTIPLE' && i !== index ? { ...o, isCorrect: false } : i === index ? { ...o, ...changes } : o) });
  }
  return <><div className="eyebrow">QUESTION BANK</div><h1>题库管理</h1><p>按题库管理题目、选项和答案，供竞赛组卷使用。</p>
    {error && <div className="error" role="alert">{error}</div>}{notice && <div className="notice" role="status">{notice}</div>}
    <ExcelTools kind="questions" csrfToken={csrfToken} onImported={()=>void load()} />
    <section className="panel"><div className="panel-title">{category ? '编辑题库' : '新增题库'}</div><form className="category-form" onSubmit={saveCategory}>
      <label>题库名称（例如题库一）<input placeholder="例如：题库一" required maxLength={100} value={categoryName} onChange={e => setCategoryName(e.target.value)} /></label>
      {category && <label>状态<select value={category.status} onChange={e => setCategory({ ...category, status: e.target.value as Cat['status'] })}><option value="ACTIVE">启用</option><option value="DISABLED">停用</option></select></label>}
      <div className="form-actions"><button disabled={busy}>保存分类</button>{category && <button type="button" className="secondary" onClick={() => { setCategory(null); setCategoryName(''); }}>取消</button>}</div></form>
      <div className="table-wrap"><table><thead><tr><th>题库 ID</th><th>名称</th><th>题目数</th><th>状态</th><th>操作</th></tr></thead><tbody>{categories.map(c => <tr key={c.id}><td>{c.id}</td><td>{c.name}</td><td>{c.questionCount}</td><td>{c.status === 'ACTIVE' ? '启用' : '停用'}</td><td><button type="button" className="link-button" onClick={() => { setCategory(c); setCategoryName(c.name); }}>编辑</button><button type="button" className="link-button danger" disabled={busy} onClick={() => void removeCategory(c)}>删除题库</button></td></tr>)}</tbody></table></div>
    </section>
    <section className="panel"><div className="panel-title">{editing ? '编辑题目' : '新增题目'}</div><form className="category-form" onSubmit={save}>
      <label>所属题库<select required value={draft.categoryId} onChange={e => setDraft({ ...draft, categoryId: e.target.value })}><option value="">请选择</option>{categories.filter(c => c.status === 'ACTIVE').map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>题型<select value={draft.type} onChange={e => changeType(e.target.value as Draft['type'])}>{Object.entries(types).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>
      <label className="form-field-wide">题目<input required maxLength={2000} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} /></label>
      <label>状态<select value={draft.status} onChange={e => setDraft({ ...draft, status: e.target.value as Draft['status'] })}><option value="ACTIVE">启用</option><option value="DISABLED">停用</option></select></label>
      <div><strong>选项与正确答案</strong><p>单选和判断题选择一个正确答案，多选题至少选择两个。</p>{draft.options.map((option, index) => <div className="form-actions option-row" key={index}><label><input type={draft.type === 'MULTIPLE' ? 'checkbox' : 'radio'} name={draft.type === 'MULTIPLE' ? undefined : 'correct'} checked={option.isCorrect} onChange={e => updateOption(index, { isCorrect: e.target.checked })} /> 正确</label><input aria-label={`选项 ${index + 1}`} required maxLength={500} readOnly={draft.type === 'TRUE_FALSE'} value={option.content} onChange={e => updateOption(index, { content: e.target.value })} />{draft.type !== 'TRUE_FALSE' && draft.options.length > 2 && <button type="button" className="secondary" onClick={() => setDraft({ ...draft, options: draft.options.filter((_, i) => i !== index) })}>删除</button>}</div>)}
      {draft.type !== 'TRUE_FALSE' && draft.options.length < 10 && <button type="button" className="secondary" onClick={() => setDraft({ ...draft, options: [...draft.options, { content: '', isCorrect: false }] })}>添加选项</button>}</div>
      <label className="form-field-wide">答案解析<textarea maxLength={5000} value={draft.analysis} onChange={e => setDraft({ ...draft, analysis: e.target.value })} /></label>
      <div className="form-actions"><button disabled={busy}>保存题目</button>{editing && <button type="button" className="secondary" onClick={() => { setEditing(null); setDraft(blank()); }}>取消编辑</button>}</div>
    </form></section>
    <section className="panel"><div className="panel-title">题目列表 <small>共 {result?.total ?? 0} 题</small></div><label className="question-filter">筛选题库<select value={filterCategory} onChange={e => { setFilterCategory(e.target.value); setPage(1); }}><option value="">全部题库</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><div className="table-wrap"><table><thead><tr><th>题目</th><th>题库</th><th>题型</th><th>状态</th><th>操作</th></tr></thead><tbody>{result?.items.map(q => <tr key={q.id}><td>{q.title}</td><td>{q.categoryName}</td><td>{types[q.type]}</td><td>{q.status === 'ACTIVE' ? '启用' : '停用'}</td><td><button className="link-button" type="button" onClick={() => void edit(q)}>编辑</button><button className="link-button danger" type="button" disabled={busy} onClick={() => void removeQuestion(q)}>删除</button></td></tr>)}</tbody></table></div><div className="pagination"><button type="button" className="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>上一页</button><span>第 {page} 页</span><button type="button" className="secondary" disabled={!result || page * result.pageSize >= result.total} onClick={() => setPage(page + 1)}>下一页</button></div></section>
  </>;
}
