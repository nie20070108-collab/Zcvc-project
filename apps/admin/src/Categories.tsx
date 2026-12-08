import React, { useCallback, useEffect, useState } from 'react';

type Category = { id: string; name: string; slug: string; status: 'ACTIVE' | 'DISABLED'; sortOrder: number };
type Page = { items: Category[]; page: number; pageSize: number; total: number };
type Draft = { name: string; slug: string; sortOrder: number; status: 'ACTIVE' | 'DISABLED' };
const empty: Draft = { name: '', slug: '', sortOrder: 0, status: 'ACTIVE' };

async function request(path: string, init?: RequestInit) {
  const response = await fetch(`/api/v1/admin/categories${path}`, { ...init, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...init?.headers } });
  const data = await response.json();
  if (!response.ok) {
    const messages: Record<string, string> = { SLUG_EXISTS: '分类标识已存在，请更换。', INVALID_INPUT: '请检查名称、标识和排序。', UNAUTHENTICATED: '登录已过期，请重新登录。', FORBIDDEN: '当前账号没有内容管理权限。', INVALID_CSRF: '安全凭据已失效，请刷新页面。' };
    throw new Error(messages[data.error?.code] ?? '操作失败，请稍后重试。');
  }
  return data;
}

export function Categories({ csrfToken }: { csrfToken: string }) {
  const [result, setResult] = useState<Page | null>(null);
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState<Draft>(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const load = useCallback(async () => { try { setResult(await request(`?page=${page}&pageSize=20`)); setError(''); } catch (e) { setError(e instanceof Error ? e.message : '加载失败'); } }, [page]);
  useEffect(() => { void load(); }, [load]);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setSuccess('');
    try {
      await request(editing ? `/${editing}` : '', { method: editing ? 'PUT' : 'POST', headers: { 'x-csrf-token': csrfToken }, body: JSON.stringify(draft) });
      setSuccess(editing ? '分类已更新。' : '分类已创建。'); setDraft(empty); setEditing(null);
      if (page !== 1 && !editing) setPage(1); else await load();
    } catch (e) { setError(e instanceof Error ? e.message : '保存失败'); }
    finally { setBusy(false); }
  }
  return <><div className="eyebrow">CONTENT CATEGORIES</div><h1>内容分类</h1><p>管理景区、文化和非遗等栏目。停用后的分类不应再用于新内容。</p>
    {error && <div className="error" role="alert">{error}</div>}{success && <div className="notice" role="status">{success}</div>}
    <section className="panel"><div className="panel-title">{editing ? '编辑分类' : '新增分类'}</div><form className="category-form" onSubmit={submit}>
      <label>分类名称<input required maxLength={100} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} placeholder="如：非物质文化遗产" /></label>
      <label>英文标识<input required maxLength={120} pattern="[a-z0-9]+(-[a-z0-9]+)*" value={draft.slug} onChange={e => setDraft({ ...draft, slug: e.target.value })} placeholder="如：intangible-heritage" /></label>
      <label>排序<input type="number" min={0} max={1000000} required value={draft.sortOrder} onChange={e => setDraft({ ...draft, sortOrder: Number(e.target.value) })} /></label>
      <label>状态<select value={draft.status} onChange={e => setDraft({ ...draft, status: e.target.value as Draft['status'] })}><option value="ACTIVE">启用</option><option value="DISABLED">停用</option></select></label>
      <div className="form-actions"><button disabled={busy}>{busy ? '保存中…' : editing ? '保存修改' : '新增分类'}</button>{editing && <button type="button" className="secondary" onClick={() => { setEditing(null); setDraft(empty); setError(''); }}>取消编辑</button>}</div>
    </form></section>
    <section className="panel"><div className="panel-title">分类列表 <small>{result ? `共 ${result.total} 条` : '加载中…'}</small></div><div className="table-wrap"><table><thead><tr><th>名称</th><th>标识</th><th>排序</th><th>状态</th><th>操作</th></tr></thead><tbody>{result?.items.map(item => <tr key={item.id}><td>{item.name}</td><td>{item.slug}</td><td>{item.sortOrder}</td><td><span className={item.status === 'ACTIVE' ? 'badge' : 'badge muted'}>{item.status === 'ACTIVE' ? '启用' : '停用'}</span></td><td><button className="link-button" type="button" onClick={() => { setEditing(item.id); setDraft({ name: item.name, slug: item.slug, sortOrder: item.sortOrder, status: item.status }); setSuccess(''); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>编辑</button></td></tr>)}</tbody></table></div>{result && result.items.length === 0 && <p className="empty">暂无分类，请先新增。</p>}<div className="pagination"><button className="secondary" type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>上一页</button><span>第 {page} 页</span><button className="secondary" type="button" disabled={!result || page * result.pageSize >= result.total} onClick={() => setPage(page + 1)}>下一页</button></div></section>
  </>;
}
