import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import { Quiz } from './Quiz';
type Item = { slug: string; title: string; summary: string; category: string; coverUrl: string | null; publishedAt: string | null };
type RichNode = { type: string; text?: string; attrs?: { level?: number }; marks?: Array<{ type: string }>; content?: RichNode[] };
type Detail = Item & { body: string; bodyDoc: RichNode | null };
type Home = { heroTitle: string; heroSubtitle: string; description: string; heroImageUrl: string | null; showFeatured: boolean; showQuiz: boolean };
const defaultHome: Home = { heroTitle: '山海有情', heroSubtitle: '福见人文', description: '从山海风光到千年文脉，一起发现福建的文化故事与独特风景。', heroImageUrl: null, showFeatured: true, showQuiz: true };
type Page = { items: Item[]; total: number; page: number; pageSize: number };
async function load<T>(url: string): Promise<T> { const response = await fetch(url); if (!response.ok) throw new Error(response.status === 404 ? '内容不存在或已下线。' : '内容加载失败，请稍后重试。'); return response.json() as Promise<T>; }
function richNode(node: RichNode, key: number): React.ReactNode {
  if (node.type === 'text') {
    let value: React.ReactNode = node.text ?? '';
    for (const mark of node.marks ?? []) {
      if (mark.type === 'bold') value = <strong>{value}</strong>;
      else if (mark.type === 'italic') value = <em>{value}</em>;
      else if (mark.type === 'strike') value = <s>{value}</s>;
    }
    return <React.Fragment key={key}>{value}</React.Fragment>;
  }
  const children = node.content?.map((child, index) => richNode(child, index));
  switch (node.type) {
    case 'doc': return <React.Fragment key={key}>{children}</React.Fragment>;
    case 'paragraph': return <p key={key}>{children?.length ? children : '\u00a0'}</p>;
    case 'heading': return node.attrs?.level === 3 ? <h3 key={key}>{children}</h3> : <h2 key={key}>{children}</h2>;
    case 'bulletList': return <ul key={key}>{children}</ul>;
    case 'orderedList': return <ol key={key}>{children}</ol>;
    case 'listItem': return <li key={key}>{children}</li>;
    case 'hardBreak': return <br key={key} />;
    default: return null;
  }
}
function App() {
  const path = window.location.pathname;
  const match = path.match(/^\/contents\/([a-z0-9-]+)\/?$/);
  const detailSlug = match?.[1];
  const isList = path === '/contents' || path === '/contents/';
  const isHome = path === '/';
  const [page, setPage] = useState<Page | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [pageNumber, setPageNumber] = useState(1);
  const [retry, setRetry] = useState(0);
  const [home, setHome] = useState<Home>(defaultHome);
  const [homeError, setHomeError] = useState(false);
  useEffect(() => { if (!isHome) return; let active = true; load<Home>('/api/v1/public/home').then(value => { if (active) { setHome(value); setHomeError(false); } }).catch(() => { if (active) setHomeError(true); }); return () => { active = false; }; }, [isHome, retry]);
  useEffect(() => { let active = true; setLoading(true); setError('');
    const work = detailSlug ? load<Detail>(`/api/v1/public/contents/${encodeURIComponent(detailSlug)}`).then(item => { if (active) setDetail(item); }) : (isHome || isList) ? load<Page>(`/api/v1/public/contents?page=${pageNumber}&pageSize=${isHome ? 6 : 12}`).then(result => { if (active) setPage(result); }) : Promise.reject(new Error('页面不存在。'));
    work.catch(e => { if (active) setError(e instanceof Error ? e.message : '加载失败'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [detailSlug, isHome, isList, pageNumber, retry]);
  return <><header><a className="brand" href="/"><span>闽</span><div><strong>山海福建</strong><small>FUJIAN CULTURE &amp; TOURISM</small></div></a><nav aria-label="主导航"><a href="/" aria-current={isHome ? "page" : undefined}>首页</a><a href="/contents" aria-current={isList || !!detailSlug ? "page" : undefined}>文旅探索</a>{(!isHome || home.showQuiz) && <a href="/quiz">知识竞赛</a>}</nav></header>
    {isHome && <section className="hero" style={home.heroImageUrl ? { backgroundImage: `linear-gradient(90deg, rgba(255,255,255,.99) 0%, rgba(255,255,255,.95) 42%, rgba(255,255,255,.18) 100%), url("${home.heroImageUrl}")`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}><div className="hero-inner"><div className="kicker">MOUNTAINS · SEA · CULTURE</div><h1>{home.heroTitle}<br /><em>{home.heroSubtitle}</em></h1><p>{home.description}</p>{homeError && <p>首页配置暂时无法加载，当前显示默认内容。</p>}<div className="actions"><a className="primary" href="/contents">探索文旅内容 <span>→</span></a>{home.showQuiz && <a className="secondary" href="/quiz">了解知识竞赛</a>}</div></div></section>}
    <main>{isList && <div className="page-heading"><div className="kicker">EXPLORE FUJIAN</div><h1>文旅探索</h1><p>阅读已发布的福建风景、人文与非遗故事。</p></div>}
    {loading ? <div className="message">正在加载内容…</div> : error ? <div className="message"><p>{error}</p><button onClick={() => setRetry(value => value + 1)}>重新加载</button></div> : detail ? <article className="detail"><div className="breadcrumb"><a href="/">首页</a> / <a href="/contents">文旅探索</a> / 正文</div><div className="kicker">{detail.category}</div><h1>{detail.title}</h1><p className="summary">{detail.summary}</p>{detail.coverUrl && <img className="detail-cover" src={detail.coverUrl} alt="" />}<div className="body">{detail.bodyDoc ? richNode(detail.bodyDoc, 0) : detail.body.split('\n').map((line, i) => <p key={i}>{line || '\u00a0'}</p>)}</div></article> : ((isHome && home.showFeatured) || isList) && <section className="collection"><div className="section-top"><div><div className="kicker">FEATURED STORIES</div><h2>{isHome ? '发现福建之美' : '全部内容'}</h2><p>走近山水风物，听见在地故事。</p></div>{isHome && <a href="/contents">查看全部 →</a>}</div>{page && page.items.length ? <div className="cards">{page.items.map(item => <a className="card" key={item.slug} href={`/contents/${item.slug}`}><div className="cover">{item.coverUrl ? <img src={item.coverUrl} alt="" loading="lazy" /> : <span>山海福建</span>}</div><div className="card-body"><span className="tag">{item.category}</span><h3>{item.title}</h3><p>{item.summary || '探索更多福建的风景与文化。'}</p><div className="read">阅读故事 <span>↗</span></div></div></a>)}</div> : <div className="empty">精彩内容正在整理中，敬请期待。</div>}{isList && page && <div className="pagination"><button disabled={pageNumber <= 1} onClick={() => setPageNumber(n => n - 1)}>上一页</button><span>第 {pageNumber} 页</span><button disabled={pageNumber * page.pageSize >= page.total} onClick={() => setPageNumber(n => n + 1)}>下一页</button></div>}</section>}
    {isHome && home.showQuiz && <section id="quiz" className="quiz"><div><div className="kicker">KNOWLEDGE CHALLENGE</div><h2>以知识，遇见福建</h2><p>在答题中发现山海文化，感受福建的魅力。</p></div><a className="quiz-tag" href="/quiz">查看竞赛活动 →</a></section>}</main>
    <footer><strong>山海福建</strong><span>福建文旅展示与知识竞赛平台</span></footer></>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode>{window.location.pathname.replace(/\/$/, '') === '/quiz' ? <Quiz /> : <App />}</React.StrictMode>);
