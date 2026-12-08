import React, { useEffect, useState } from 'react';
type Config = { heroTitle: string; heroSubtitle: string; description: string; heroMediaId: string | null; showFeatured: boolean; showQuiz: boolean };
type Media = { id: string; width: number; height: number };
const blank: Config = { heroTitle: '', heroSubtitle: '', description: '', heroMediaId: null, showFeatured: true, showQuiz: true };
async function request(path: string, init?: RequestInit) {
  const response = await fetch(`/api/v1/admin${path}`, { ...init, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...init?.headers } });
  const data = await response.json();
  if (!response.ok) { const messages: Record<string, string> = { VERSION_CONFLICT: '配置已被其他页面修改，请刷新后重新编辑。', INVALID_MEDIA: '图片素材不存在，请重新选择。', INVALID_INPUT: '请检查配置内容或图片素材。', INVALID_CSRF: '安全凭据已失效，请刷新页面。', FORBIDDEN: '当前账号没有内容管理权限。' }; throw new Error(messages[data.error?.code] ?? '操作失败，请重试。'); }
  return data;
}
export function HomeSettings({ csrfToken }: { csrfToken: string }) {
  const [form, setForm] = useState<Config>(blank);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [publishedId, setPublishedId] = useState<string | null>(null);
  const [media, setMedia] = useState<Media[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  useEffect(() => { let active = true; Promise.all([request('/home'), request('/media?page=1&pageSize=100')]).then(([home, images]) => { if (active) { setForm(home.config); setDraftId(home.draftId); setPublishedId(home.publishedId); setMedia(images.items); } }).catch(() => { if (active) setError('配置加载失败，请刷新后重试。'); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, []);
  function update(partial: Partial<Config>) { setForm({ ...form, ...partial }); setDirty(true); setSuccess(''); }
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setSuccess('');
    try { const result = await request('/home', { method: 'PUT', headers: { 'x-csrf-token': csrfToken }, body: JSON.stringify({ config: form, expectedDraftId: draftId }) }); setDraftId(result.draftId); setDirty(false); setSuccess('草稿已保存，发布后才会显示在前台。'); }
    catch (e) { setError(e instanceof Error ? e.message : '保存失败'); } finally { setBusy(false); }
  }
  async function publish() {
    if (!draftId || dirty) return;
    if (!window.confirm('确认将当前首页草稿发布到前台？')) return;
    setBusy(true); setError(''); setSuccess('');
    try { await request('/home/publish', { method: 'POST', headers: { 'x-csrf-token': csrfToken }, body: JSON.stringify({ expectedDraftId: draftId }) }); setPublishedId(draftId); setSuccess('首页配置已发布。'); }
    catch (e) { setError(e instanceof Error ? e.message : '发布失败'); } finally { setBusy(false); }
  }
  if (loading) return <p>正在加载首页配置…</p>;
  return <><div className="eyebrow">HOME SETTINGS</div><h1>首页配置</h1><p>调整主视觉文案、图片和模块开关。保存草稿后，需点击发布才会影响前台。</p>
    {error && <div className="error" role="alert">{error}</div>}{success && <div className="notice" role="status">{success}</div>}
    <section className="panel"><div className="panel-title">主视觉配置 <small>{draftId && draftId === publishedId ? '当前草稿已发布' : draftId ? '草稿未发布' : '使用默认内容'}</small></div><form className="content-form" onSubmit={save}>
      <div className="content-form-row"><label>主标题<input required maxLength={20} value={form.heroTitle} onChange={e => update({ heroTitle: e.target.value })} /></label><label>副标题<input required maxLength={20} value={form.heroSubtitle} onChange={e => update({ heroSubtitle: e.target.value })} /></label></div>
      <label>介绍文字<textarea maxLength={300} rows={3} value={form.description} onChange={e => update({ description: e.target.value })} /></label>
      <label>背景图片<select value={form.heroMediaId ?? ''} onChange={e => update({ heroMediaId: e.target.value || null })}><option value="">使用默认背景</option>{form.heroMediaId && !media.some(item => item.id === form.heroMediaId) && <option value={form.heroMediaId}>已选图片（ID {form.heroMediaId}）</option>}{media.map(item => <option key={item.id} value={item.id}>素材 {item.id} · {item.width} × {item.height}</option>)}</select></label>{form.heroMediaId && <img className="cover-preview" src={`/api/v1/admin/media/${form.heroMediaId}/file`} alt="背景预览" />}
      <div className="check-row"><label><input type="checkbox" checked={form.showFeatured} onChange={e => update({ showFeatured: e.target.checked })} />显示文旅内容区</label><label><input type="checkbox" checked={form.showQuiz} onChange={e => update({ showQuiz: e.target.checked })} />显示竞赛入口区</label></div>
      <div className="form-actions"><button disabled={busy}>保存草稿</button><button type="button" className="secondary" disabled={busy || !draftId || dirty} onClick={() => void publish()}>发布首页</button></div>
      {dirty && <p>有未保存的修改，请先保存草稿。</p>}
    </form></section></>;
}
