import React, { useCallback, useEffect, useRef, useState } from 'react';
type Media = { id: string; width: number; height: number; sizeBytes: number; previewUrl: string };
type Page = { items: Media[]; pageSize: number; total: number };
export function MediaLibrary({ csrfToken }: { csrfToken: string }) {
  const [data, setData] = useState<Page | null>(null);
  const [page, setPage] = useState(1);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const load = useCallback(async () => { try { const r = await fetch(`/api/v1/admin/media?page=${page}&pageSize=20`, { credentials: 'same-origin' }); if (!r.ok) throw new Error('素材列表加载失败'); setData(await r.json()); } catch { setError('素材列表加载失败，请刷新后重试。'); } }, [page]);
  useEffect(() => { void load(); }, [load]);
  async function upload(e: React.FormEvent) {
    e.preventDefault(); if (!file) return; setError(''); setSuccess('');
    if (file.size > 5 * 1024 * 1024) { setError('图片不能超过 5 MB。'); return; }
    setBusy(true);
    try {
      const form = new FormData(); form.append('file', file);
      const r = await fetch('/api/v1/admin/media', { method: 'POST', credentials: 'same-origin', headers: { 'x-csrf-token': csrfToken }, body: form });
      const body = await r.json();
      if (!r.ok) throw new Error(body.error?.code === 'INVALID_IMAGE' ? '图片格式无效或文件已损坏。' : body.error?.code === 'INVALID_CSRF' ? '安全凭据已失效，请刷新页面。' : '上传失败，请检查权限或文件大小。');
      setFile(null); if (input.current) input.current.value = ''; setSuccess('图片上传成功。');
      if (page !== 1) setPage(1); else await load();
    } catch (e) { setError(e instanceof Error ? e.message : '上传失败'); } finally { setBusy(false); }
  }
  return <><div className="eyebrow">MEDIA LIBRARY</div><h1>图片素材</h1><p>上传 JPEG、PNG 或 WebP 图片，单张不超过 5 MB。图片会转换为 WebP 并移除元数据。</p>
    {error && <div className="error" role="alert">{error}</div>}{success && <div className="notice" role="status">{success}</div>}
    <section className="panel"><div className="panel-title">上传图片</div><form className="media-upload" onSubmit={upload}><label>选择文件<input ref={input} type="file" accept="image/jpeg,image/png,image/webp" onChange={e => setFile(e.target.files?.[0] ?? null)} required /></label><button disabled={busy || !file}>{busy ? '上传中…' : '上传素材'}</button></form></section>
    <section className="panel"><div className="panel-title">素材列表 <small>{data ? `共 ${data.total} 张` : '加载中…'}</small></div><div className="media-grid">{data?.items.map(item => <article key={item.id}><img src={item.previewUrl} alt="素材预览" loading="lazy" /><div>{item.width} × {item.height}</div><small>{(item.sizeBytes / 1024).toFixed(1)} KB · ID {item.id}</small></article>)}</div>{data?.items.length === 0 && <p className="empty">暂无素材。</p>}<div className="pagination"><button className="secondary" type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>上一页</button><span>第 {page} 页</span><button className="secondary" type="button" disabled={!data || page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>下一页</button></div></section></>;
}
