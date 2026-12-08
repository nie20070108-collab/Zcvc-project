import React, { useCallback, useEffect, useState } from 'react';
import type { JSONContent } from '@tiptap/react';
import { RichEditor, blankDocument } from './RichEditor';
type Category = { id: string; name: string; status: 'ACTIVE' | 'DISABLED' };
type Content = { id: string; title: string; slug: string; categoryName: string; status: string; version: number };
type Page<T> = { items: T[]; page: number; pageSize: number; total: number };
type Draft = { slug: string; categoryId: string; title: string; summary: string; bodyDoc: JSONContent; coverMediaId: string | null };
type Media = { id: string; width: number; height: number; previewUrl: string };
const empty: Draft = { slug: '', categoryId: '', title: '', summary: '', bodyDoc: blankDocument, coverMediaId: null };
async function request(path: string, init?: RequestInit) {
  const response = await fetch(`/api/v1/admin${path}`, { ...init, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...init?.headers } });
  const data = await response.json();
  if (!response.ok) {
    const messages: Record<string, string> = { SLUG_EXISTS: '内容标识已存在，请更换。', VERSION_CONFLICT: '内容已被其他页面修改，请重新打开后再编辑。', PUBLISHED_FIELDS_LOCKED: '已发布内容的标识和分类暂不能修改。', INVALID_CATEGORY: '分类已停用或不存在，请重新选择。', INVALID_MEDIA: '图片素材不存在，请重新选择。', PUBLISH_INVALID: '发布需要启用中的分类、标题、正文和有效封面。', INVALID_STATUS: '当前内容状态不允许执行此操作。', INVALID_INPUT: '请检查标题、标识、分类和正文长度。', UNAUTHENTICATED: '登录已过期，请重新登录。', FORBIDDEN: '当前账号没有内容管理权限。', INVALID_CSRF: '安全凭据已失效，请刷新页面。' };
    throw new Error(messages[data.error?.code] ?? '操作失败，请稍后重试。');
  }
  return data;
}
export function Contents({ csrfToken }: { csrfToken: string }) {
  const [data, setData] = useState<Page<Content> | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [media, setMedia] = useState<Media[]>([]);
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<{ id: string; version: number; status: string } | null>(null);
  const [draft, setDraft] = useState<Draft>(empty);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const load = useCallback(async () => { try { setData(await request(`/contents?page=${page}&pageSize=20`)); setError(''); } catch (e) { setError(e instanceof Error ? e.message : '加载失败'); } }, [page]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { let active = true; (async () => {
    const all: Category[] = []; let current = 1; let total = 0;
    do { const result: Page<Category> = await request(`/categories?page=${current}&pageSize=100`); all.push(...result.items); total = result.total; current++; } while (all.length < total && current <= 10);
    if (active) { setCategories(all.filter(item => item.status === 'ACTIVE')); if (all.length < total) setError('分类超过 1000 条，当前仅显示前 1000 条。'); }
  })().catch(() => { if (active) setError('分类加载失败，请刷新后重试。'); }); return () => { active = false; }; }, []);
  useEffect(() => { let active = true; request('/media?page=1&pageSize=100').then((result: Page<Media>) => { if (active) setMedia(result.items); }).catch(() => { if (active) setError('图片素材加载失败，请刷新后重试。'); }); return () => { active = false; }; }, []);
  async function edit(id: string) {
    setBusy(true); setError(''); setSuccess('');
    try { const item = await request(`/contents/${id}`); setDraft({ slug: item.slug, categoryId: item.categoryId, title: item.title, summary: item.summary, bodyDoc: item.bodyDoc ?? blankDocument, coverMediaId: item.coverMediaId }); setEditing({ id: item.id, version: item.version, status: item.status }); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    catch (e) { setError(e instanceof Error ? e.message : '读取失败'); } finally { setBusy(false); }
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setSuccess('');
    try {
      await request(editing ? `/contents/${editing.id}` : '/contents', { method: editing ? 'PUT' : 'POST', headers: { 'x-csrf-token': csrfToken }, body: JSON.stringify(editing ? { ...draft, expectedVersion: editing.version } : draft) });
      setSuccess(editing ? '草稿新版本已保存。' : '内容草稿已创建。'); setDraft(empty); setEditing(null);
      if (page !== 1 && !editing) setPage(1); else await load();
    } catch (e) { setError(e instanceof Error ? e.message : '保存失败'); } finally { setBusy(false); }
  }
  async function changeStatus(item: Content, action: 'publish' | 'unpublish') {
    const message = action === 'publish' ? '确认发布该内容的最新版本？' : '确认下线该内容？下线后公众将无法查看。';
    if (!window.confirm(message)) return;
    setBusy(true); setError(''); setSuccess('');
    try {
      await request(`/contents/${item.id}/${action}`, { method: 'POST', headers: { 'x-csrf-token': csrfToken }, body: JSON.stringify(action === 'publish' ? { expectedVersion: item.version } : {}) });
      setSuccess(action === 'publish' ? '内容已发布。' : '内容已下线。'); await load();
    } catch (e) { setError(e instanceof Error ? e.message : '操作失败'); } finally { setBusy(false); }
  }
  const statuses: Record<string, string> = { DRAFT: '草稿', PUBLISHED: '已发布', OFFLINE: '已下线' };
  return <><div className="eyebrow">CULTURAL CONTENT</div><h1>文旅内容</h1><p>创建和编辑内容草稿；发布需要标题、正文、启用的分类及有效封面。</p>
    {error && <div className="error" role="alert">{error}</div>}{success && <div className="notice" role="status">{success}</div>}
    <section className="panel"><div className="panel-title">{editing ? `编辑草稿 · 版本 ${editing.version}` : '新建草稿'}</div><form className="content-form" onSubmit={submit}>
      <label>标题<input required maxLength={120} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} placeholder="输入内容标题" /></label>
      <div className="content-form-row"><label>英文标识<input required maxLength={120} pattern="[a-z0-9]+(-[a-z0-9]+)*" disabled={editing?.status === 'PUBLISHED'} value={draft.slug} onChange={e => setDraft({ ...draft, slug: e.target.value })} placeholder="如：fujian-culture" /></label>
      <label>内容分类<select required value={draft.categoryId} disabled={editing?.status === 'PUBLISHED'} onChange={e => setDraft({ ...draft, categoryId: e.target.value })}><option value="">请选择启用中的分类</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label></div>
      {!categories.length && <p>请先到“内容分类”创建并启用分类。</p>}
      <label>封面图片<select value={draft.coverMediaId ?? ''} onChange={e => setDraft({ ...draft, coverMediaId: e.target.value || null })}><option value="">暂不选择</option>{draft.coverMediaId && !media.some(item => item.id === draft.coverMediaId) && <option value={draft.coverMediaId}>已选封面（ID {draft.coverMediaId}）</option>}{media.map(item => <option value={item.id} key={item.id}>素材 {item.id} · {item.width} × {item.height}</option>)}</select></label>{draft.coverMediaId && <img className="cover-preview" src={`/api/v1/admin/media/${draft.coverMediaId}/file`} alt="已选封面" />}
      <label>摘要<textarea maxLength={300} rows={2} value={draft.summary} onChange={e => setDraft({ ...draft, summary: e.target.value })} placeholder="简要介绍这篇内容" /></label>
      <label>正文</label><RichEditor value={draft.bodyDoc} onChange={bodyDoc => setDraft(previous => ({ ...previous, bodyDoc }))} /><p>支持标题、粗体、斜体和列表；正文最多 20000 字。</p>
      <div className="form-actions"><button disabled={busy || !draft.categoryId}>{busy ? '保存中…' : editing ? '保存新版本' : '创建草稿'}</button>{editing && <button type="button" className="secondary" onClick={() => { setEditing(null); setDraft(empty); setError(''); }}>取消编辑</button>}</div>
    </form></section>
    <section className="panel"><div className="panel-title">内容列表 <small>{data ? `共 ${data.total} 条` : '加载中…'}</small></div><div className="table-wrap"><table><thead><tr><th>标题</th><th>分类</th><th>标识</th><th>状态</th><th>版本</th><th>操作</th></tr></thead><tbody>{data?.items.map(item => <tr key={item.id}><td>{item.title}</td><td>{item.categoryName}</td><td>{item.slug}</td><td>{statuses[item.status] ?? item.status}</td><td>{item.version}</td><td><button className="link-button" type="button" disabled={busy} onClick={() => void edit(item.id)}>编辑</button><button className="link-button" type="button" disabled={busy} onClick={() => void changeStatus(item, 'publish')}>{item.status === 'PUBLISHED' ? '发布最新版本' : '发布'}</button>{item.status === 'PUBLISHED' && <button className="link-button" type="button" disabled={busy} onClick={() => void changeStatus(item, 'unpublish')}>下线</button>}</td></tr>)}</tbody></table></div>{data && data.items.length === 0 && <p className="empty">暂无内容，请先创建草稿。</p>}<div className="pagination"><button className="secondary" type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>上一页</button><span>第 {page} 页</span><button className="secondary" type="button" disabled={!data || page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>下一页</button></div></section>
  </>;
}
