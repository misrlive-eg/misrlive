'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const { URL } = require('url');
try { // تحميل .env بدون مكتبات
  for (const l of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split('\n')) {
    const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/); if (m && !l.trim().startsWith('#') && !(m[1] in process.env)) process.env[m[1]] = m[2];
  }
} catch {}
const D = require('./lib_db');
const V = require('./lib_views');
const { db, CATEGORIES, catName, now } = D;
const { esc, SITE, NAME, layout, card, ad, url, absUrl, catUrl, imgOf, fmtFull, ago, CAT_COLORS } = V;

const MIME = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json' };

const PUB = "status='published' AND published_at<=strftime('%s','now')";
const list = (where, params = [], limit = 10, offset = 0) =>
  db.prepare(`SELECT a.*, u.name author FROM articles a LEFT JOIN users u ON u.id=a.author_id WHERE ${PUB} ${where ? 'AND ' + where : ''} ORDER BY published_at DESC LIMIT ${limit | 0} OFFSET ${offset | 0}`).all(...params);
const breakingNow = () => db.prepare(`SELECT * FROM articles WHERE ${PUB} AND breaking=1 AND published_at>strftime('%s','now')-172800 ORDER BY published_at DESC LIMIT 6`).all();
const mostRead = (n = 5) => db.prepare(`SELECT * FROM articles WHERE ${PUB} ORDER BY views DESC, published_at DESC LIMIT ${n}`).all();

function send(res, code, body, headers = {}) {
  res.writeHead(code, { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'SAMEORIGIN', ...headers });
  res.end(body);
}
const html = (res, body, code = 200, h = {}) => send(res, code, body, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', ...h });
const redirect = (res, to, h = {}) => send(res, 302, '', { Location: to, ...h });

function sidebar(extra = '') {
  const mr = mostRead();
  return `<aside class="side">${ad('SIDEBAR1')}
<section class="box"><h2 class="sec-t"><span>الأكثر قراءة</span></h2><ol class="mr">${mr.map((a) => `<li><a href="${url(a)}">${esc(a.title)}</a></li>`).join('')}</ol></section>${extra}${ad('SIDEBAR2', 'sticky')}</aside>`;
}

function home() {
  const feat = db.prepare(`SELECT a.*, u.name author FROM articles a LEFT JOIN users u ON u.id=a.author_id WHERE ${PUB} ORDER BY featured DESC, published_at DESC LIMIT 1`).get();
  const used = new Set(feat ? [feat.id] : []);
  const sub = list(feat ? 'a.id<>?' : '', feat ? [feat.id] : [], 4); sub.forEach((a) => used.add(a.id));
  const latest = list('', [], 14, 0).filter((a) => !used.has(a.id)).slice(0, 8);
  const secs = ['politics', 'economy', 'sports', 'arts', 'tech', 'health'].map((c) => {
    const l = list('category=?', [c], 4); if (!l.length) return '';
    return `<section class="sec"><h2 class="sec-t k-${c}"><a href="${catUrl(c)}"><span>${catName(c)}</span></a><a class="more" href="${catUrl(c)}">المزيد &larr;</a></h2>
<div class="grid4">${l.map((a) => card(a)).join('')}</div></section>`;
  }).join('');
  if (!feat) return `<div class="wrap empty"><h1>مرحباً بك في مصر لايف</h1><p>لا توجد أخبار منشورة بعد. ادخل إلى <a href="/admin">لوحة التحكم</a> وانشر أول خبر.</p></div>`;
  return `<div class="wrap"><section class="hero">
<article class="hero-main"><a href="${url(feat)}" class="hero-img"><img src="${esc(imgOf(feat))}" alt="${esc(feat.image_alt || feat.title)}" width="1200" height="675" fetchpriority="high"></a>
<div class="hero-t"><a class="kicker k-${feat.category}" href="${catUrl(feat.category)}">${catName(feat.category)}</a><h2><a href="${url(feat)}">${esc(feat.title)}</a></h2>${feat.excerpt ? `<p>${esc(feat.excerpt)}</p>` : ''}<time class="meta">${ago(feat.published_at)}</time></div></article>
<div class="hero-side">${sub.map((a) => card(a, { row: true, eager: true })).join('')}</div></section>
${ad('HOME_TOP', 'wide')}
<div class="cols"><div class="main-col"><h2 class="sec-t"><span>آخر الأخبار</span></h2><div class="lst">${latest.map((a) => card(a, { row: true, excerpt: true })).join('')}</div>
<a class="btn-more" href="/latest">كل الأخبار</a></div>${sidebar()}</div>
${secs}</div>`;
}

function pager(base, page, total, per) {
  const pages = Math.ceil(total / per); if (pages <= 1) return '';
  const sep = base.includes('?') ? '&' : '?';
  let o = '<nav class="pager" aria-label="الصفحات">';
  if (page > 1) o += `<a href="${base}${sep}page=${page - 1}" rel="prev">السابق</a>`;
  for (let i = Math.max(1, page - 2); i <= Math.min(pages, page + 2); i++) o += i === page ? `<span class="cur">${i.toLocaleString('ar-EG')}</span>` : `<a href="${base}${sep}page=${i}">${i.toLocaleString('ar-EG')}</a>`;
  if (page < pages) o += `<a href="${base}${sep}page=${page + 1}" rel="next">التالي</a>`;
  return o + '</nav>';
}

function listing({ title, h1, desc, path: p, where, params, page, active, intro = '' }) {
  const per = 12;
  const total = db.prepare(`SELECT COUNT(*) c FROM articles WHERE ${PUB} ${where ? 'AND ' + where : ''}`).get(...params).c;
  const items = list(where, params, per, (page - 1) * per);
  const body = `<div class="wrap"><div class="pg-h"><h1>${esc(h1)}</h1>${intro ? `<p>${esc(intro)}</p>` : ''}</div>
<div class="cols"><div class="main-col">${items.length ? `<div class="lst">${items.map((a, i) => (i === 3 ? ad('LIST_MID', 'wide') : '') + card(a, { row: true, excerpt: true })).join('')}</div>` : '<p class="empty-p">لا توجد مواد في هذا القسم حالياً.</p>'}${pager(p, page, total, per)}</div>${sidebar()}</div></div>`;
  return layout({ title, desc, path: page > 1 ? `${p}${p.includes('?') ? '&' : '?'}page=${page}` : p, body, breaking: breakingNow(), active, noindex: page > 1 && false });
}

function articlePage(a) {
  const rel = list('category=? AND a.id<>?', [a.category, a.id], 4);
  const tags = a.tags ? a.tags.split(',').map((t) => t.trim()).filter(Boolean) : [];
  const link = encodeURIComponent(absUrl(a)), t = encodeURIComponent(a.title);
  // إعلان داخل المقال بعد الفقرة الثانية
  let body = a.body; let n = 0;
  body = body.replace(/<\/p>/g, (m) => (++n === 2 ? m + ad('IN_ARTICLE', 'wide') : m));
  const ld = {
    '@context': 'https://schema.org', '@type': 'NewsArticle', headline: a.title.slice(0, 110), description: a.excerpt || undefined,
    image: [SITE() + imgOf(a)], datePublished: new Date(a.published_at * 1000).toISOString(), dateModified: new Date((a.updated_at || a.published_at) * 1000).toISOString(),
    author: { '@type': 'Person', name: a.author || NAME }, publisher: { '@type': 'Organization', name: NAME, logo: { '@type': 'ImageObject', url: SITE() + '/img/logo.png' } },
    mainEntityOfPage: absUrl(a), inLanguage: 'ar', articleSection: catName(a.category), keywords: tags.join(', ') || undefined,
  };
  const crumbs = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'الرئيسية', item: SITE() + '/' }, { '@type': 'ListItem', position: 2, name: catName(a.category), item: SITE() + catUrl(a.category) }, { '@type': 'ListItem', position: 3, name: a.title }] };
  const content = `<div class="wrap"><nav class="crumbs" aria-label="مسار التصفح"><a href="/">الرئيسية</a> / <a href="${catUrl(a.category)}">${catName(a.category)}</a></nav>
<div class="cols"><article class="art" itemscope itemtype="https://schema.org/NewsArticle">
<a class="kicker k-${a.category}" href="${catUrl(a.category)}">${catName(a.category)}</a>
<h1 itemprop="headline">${esc(a.title)}</h1>${a.subtitle ? `<p class="sub">${esc(a.subtitle)}</p>` : ''}
<div class="byline"><span>بقلم: <b>${esc(a.author || 'هيئة التحرير')}</b></span><time datetime="${new Date(a.published_at * 1000).toISOString()}">${fmtFull(a.published_at)}</time>${a.updated_at && a.updated_at - a.published_at > 3600 ? `<span>آخر تحديث: ${fmtFull(a.updated_at)}</span>` : ''}</div>
<figure class="art-fig"><img src="${esc(imgOf(a))}" alt="${esc(a.image_alt || a.title)}" width="1200" height="675" fetchpriority="high">${a.image_credit ? `<figcaption>${esc(a.image_credit)}</figcaption>` : ''}</figure>
<div class="share"><span>شارك:</span><a target="_blank" rel="noopener" href="https://www.facebook.com/sharer/sharer.php?u=${link}">فيسبوك</a><a target="_blank" rel="noopener" href="https://twitter.com/intent/tweet?url=${link}&text=${t}">إكس</a><a target="_blank" rel="noopener" href="https://wa.me/?text=${t}%20${link}">واتساب</a><a target="_blank" rel="noopener" href="https://t.me/share/url?url=${link}&text=${t}">تليجرام</a></div>
<div class="body" itemprop="articleBody">${body}</div>
${tags.length ? `<div class="tags">${tags.map((x) => `<a href="/tag/${encodeURIComponent(x)}">#${esc(x)}</a>`).join('')}</div>` : ''}
${ad('ARTICLE_END', 'wide')}
${rel.length ? `<section class="related"><h2 class="sec-t"><span>اقرأ أيضاً</span></h2><div class="grid4 g2">${rel.map((r) => card(r)).join('')}</div></section>` : ''}
</article>${sidebar()}</div></div>`;
  return layout({ title: a.meta_title || a.title, desc: a.meta_desc || a.excerpt || a.title, path: url(a), body: content, image: imgOf(a), type: 'article', jsonld: [ld, crumbs], breaking: breakingNow(), active: a.category });
}

function pageView(p) {
  const body = `<div class="wrap"><div class="cols"><article class="art static"><h1>${esc(p.title)}</h1><div class="body">${p.body}</div></article>${sidebar()}</div></div>`;
  return layout({ title: p.title, desc: p.title + ' - ' + NAME, path: '/page/' + p.slug, body, breaking: breakingNow() });
}

function contactForm(msg = '') {
  const body = `<div class="wrap"><div class="cols"><article class="art static"><h1>اتصل بنا</h1>
<p>نسعد بتواصلك: أخبار، ملاحظات، تصحيح خطأ أو طلب إعلان. سنرد عليك في أقرب وقت.</p>
${process.env.CONTACT_EMAIL ? `<p>البريد الإلكتروني: <a href="mailto:${esc(process.env.CONTACT_EMAIL)}">${esc(process.env.CONTACT_EMAIL)}</a></p>` : ''}
${msg}
<form method="post" action="/contact" class="form"><label>الاسم<input name="name" required maxlength="100"></label><label>البريد الإلكتروني<input type="email" name="email" required maxlength="150"></label>
<label>الموضوع<input name="subject" required maxlength="150"></label><label>الرسالة<textarea name="body" rows="6" required maxlength="4000"></textarea></label>
<input name="website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true"><button class="btn">إرسال</button></form></article>${sidebar()}</div></div>`;
  return layout({ title: 'اتصل بنا', desc: 'تواصل مع فريق تحرير مصر لايف.', path: '/contact', body, breaking: breakingNow() });
}

const rateMap = new Map();
function limited(ip, key, max, win) {
  const k = key + ip, t = Date.now(); const arr = (rateMap.get(k) || []).filter((x) => t - x < win);
  arr.push(t); rateMap.set(k, arr); return arr.length > max;
}
setInterval(() => { const t = Date.now(); for (const [k, v] of rateMap) if (!v.some((x) => t - x < 3600e3)) rateMap.delete(k); }, 600e3).unref();

function readBody(req, max = 1e6) {
  return new Promise((ok, no) => { const c = []; let n = 0, big = false; req.on('data', (d) => { n += d.length; if (n > max) big = true; else c.push(d); }); req.on('end', () => (big ? no(new Error('big')) : ok(Buffer.concat(c)))); req.on('error', no); });
}

function xmlEsc(s) { return esc(s).replace(/&#39;/g, '&apos;'); }

function serveFile(res, file, cache) {
  fs.stat(file, (e, st) => {
    if (e || !st.isFile()) return notFound(res);
    send(res, 200, fs.readFileSync(file), { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': cache });
  });
}
function notFound(res) {
  const body = `<div class="wrap empty"><h1>٤٠٤</h1><p>الصفحة التي تبحث عنها غير موجودة.</p><p><a class="btn" href="/">العودة للرئيسية</a></p></div>`;
  html(res, layout({ title: 'الصفحة غير موجودة', path: '/404', body, noindex: true }), 404);
}

const admin = require('./lib_admin')({ send, html, redirect, readBody, limited, list, notFound });

const sync = require('./lib_sync');
const server = http.createServer(async (req, res) => {
  if (req.method === 'POST') res.on('finish', () => sync.markDirty());
  try {
    const u = new URL(req.url, 'http://x'); let p = decodeURIComponent(u.pathname);
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',').pop().trim();
    if (p.startsWith('/admin')) return await admin(req, res, p, u, ip);
    if (req.method === 'POST' && p === '/contact') {
      { const o = req.headers.origin; if (o) { let ok = false; try { ok = new URL(o).host === req.headers.host; } catch {} if (!ok) return send(res, 403, 'forbidden'); } }
      const f = new URLSearchParams((await readBody(req, 2e4)).toString());
      if (f.get('website')) return redirect(res, '/contact');
      if (limited(ip, 'c', 5, 3600e3)) return html(res, contactForm('<p class="flash err">تم إرسال عدد كبير من الرسائل، حاول لاحقاً.</p>'), 429);
      const [n, e, s, b] = ['name', 'email', 'subject', 'body'].map((k) => (f.get(k) || '').trim());
      if (!n || !/^\S+@\S+\.\S+$/.test(e) || !s || !b) return html(res, contactForm('<p class="flash err">برجاء ملء كل الحقول ببريد صحيح.</p>'), 400);
      db.prepare('INSERT INTO messages(name,email,subject,body,created_at) VALUES(?,?,?,?,?)').run(n.slice(0, 100), e.slice(0, 150), s.slice(0, 150), b.slice(0, 4000), now());
      return html(res, contactForm('<p class="flash ok">وصلتنا رسالتك، شكراً لتواصلك.</p>'));
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method Not Allowed');
    if (p === '/') return html(res, layout({ title: NAME, path: '/', body: home(), breaking: breakingNow(), active: 'home', jsonld: { '@context': 'https://schema.org', '@type': 'NewsMediaOrganization', name: NAME, url: SITE(), logo: SITE() + '/img/logo.png', inLanguage: 'ar' } }));
    let m;
    if ((m = p.match(/^\/news\/(.+)$/))) {
      const a = db.prepare(`SELECT a.*, u.name author FROM articles a LEFT JOIN users u ON u.id=a.author_id WHERE slug=? AND ${PUB}`).get(m[1]);
      if (!a) return notFound(res);
      db.prepare('UPDATE articles SET views=views+1 WHERE id=?').run(a.id);
      return html(res, articlePage(a));
    }
    const page = Math.max(1, parseInt(u.searchParams.get('page')) || 1);
    if ((m = p.match(/^\/category\/([a-z]+)$/))) {
      if (!CATEGORIES.find((c) => c[0] === m[1])) return notFound(res);
      return html(res, listing({ title: catName(m[1]), h1: 'قسم ' + catName(m[1]), desc: `آخر أخبار ${catName(m[1])} في مصر والعالم العربي من مصر لايف.`, path: catUrl(m[1]), where: 'category=?', params: [m[1]], page, active: m[1] }));
    }
    if (p === '/latest') return html(res, listing({ title: 'آخر الأخبار', h1: 'آخر الأخبار', path: '/latest', where: '', params: [], page, desc: 'أحدث الأخبار المنشورة على مصر لايف.' }));
    if ((m = p.match(/^\/tag\/(.+)$/))) {
      const t = m[1]; return html(res, listing({ title: '#' + t, h1: 'وسم: ' + t, path: '/tag/' + encodeURIComponent(t), where: "(',' || REPLACE(tags,'، ',',') || ',') LIKE ?", params: ['%,' + t.replace(/[%_]/g, '') + ',%'], page, desc: `أخبار عن ${t} على مصر لايف.` }));
    }
    if (p === '/search') {
      const q = (u.searchParams.get('q') || '').trim().slice(0, 80);
      if (q.length < 2) return html(res, layout({ title: 'بحث', path: '/search', noindex: true, body: '<div class="wrap pg-h"><h1>ابحث عن خبر</h1></div>' }));
      const like = '%' + q.replace(/[%_]/g, '') + '%';
      const items = list('(title LIKE ? OR excerpt LIKE ? OR body LIKE ? OR tags LIKE ?)', [like, like, like, like], 20);
      const body = `<div class="wrap"><div class="pg-h"><h1>نتائج البحث عن: ${esc(q)}</h1><p>${items.length.toLocaleString('ar-EG')} نتيجة</p></div><div class="cols"><div class="main-col"><div class="lst">${items.map((a) => card(a, { row: true, excerpt: true })).join('') || '<p class="empty-p">لا توجد نتائج مطابقة.</p>'}</div></div>${sidebar()}</div></div>`;
      return html(res, layout({ title: 'بحث: ' + q, path: '/search', body, noindex: true, breaking: breakingNow() }));
    }
    if ((m = p.match(/^\/page\/([\w-]+)$/))) {
      const pg = db.prepare('SELECT * FROM pages WHERE slug=?').get(m[1]); return pg ? html(res, pageView(pg)) : notFound(res);
    }
    if (p === '/contact') return html(res, contactForm());
    if (p === '/feed.xml') {
      const it = list('', [], 30);
      return send(res, 200, `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${NAME}</title><link>${SITE()}</link><description>آخر أخبار مصر والعالم العربي</description><language>ar</language><atom:link href="${SITE()}/feed.xml" rel="self" type="application/rss+xml"/>${it.map((a) => `<item><title>${xmlEsc(a.title)}</title><link>${xmlEsc(absUrl(a))}</link><guid isPermaLink="true">${xmlEsc(absUrl(a))}</guid><pubDate>${new Date(a.published_at * 1000).toUTCString()}</pubDate><category>${xmlEsc(catName(a.category))}</category><description>${xmlEsc(a.excerpt || '')}</description></item>`).join('')}</channel></rss>`, { 'Content-Type': 'application/rss+xml; charset=utf-8' });
    }
    if (p === '/sitemap.xml') {
      const arts = db.prepare(`SELECT slug, updated_at, published_at FROM articles WHERE ${PUB} ORDER BY published_at DESC LIMIT 5000`).all();
      const stat = ['/', '/latest', '/contact', ...CATEGORIES.map((c) => catUrl(c[0])), ...db.prepare('SELECT slug FROM pages').all().map((x) => '/page/' + x.slug)];
      return send(res, 200, `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${stat.map((s) => `<url><loc>${SITE()}${s}</loc></url>`).join('')}${arts.map((a) => `<url><loc>${xmlEsc(SITE() + '/news/' + encodeURIComponent(a.slug))}</loc><lastmod>${new Date((a.updated_at || a.published_at) * 1000).toISOString()}</lastmod></url>`).join('')}</urlset>`, { 'Content-Type': 'application/xml; charset=utf-8' });
    }
    if (p === '/news-sitemap.xml') {
      const arts = db.prepare(`SELECT title, slug, published_at FROM articles WHERE ${PUB} AND published_at>strftime('%s','now')-172800 ORDER BY published_at DESC LIMIT 1000`).all();
      return send(res, 200, `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">${arts.map((a) => `<url><loc>${xmlEsc(SITE() + '/news/' + encodeURIComponent(a.slug))}</loc><news:news><news:publication><news:name>${NAME}</news:name><news:language>ar</news:language></news:publication><news:publication_date>${new Date(a.published_at * 1000).toISOString()}</news:publication_date><news:title>${xmlEsc(a.title)}</news:title></news:news></url>`).join('')}</urlset>`, { 'Content-Type': 'application/xml; charset=utf-8' });
    }
    if (p === '/robots.txt') return send(res, 200, `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /search\n\nUser-agent: Mediapartners-Google\nAllow: /\n\nSitemap: ${SITE()}/sitemap.xml\nSitemap: ${SITE()}/news-sitemap.xml\n`, { 'Content-Type': 'text/plain; charset=utf-8' });
    if (p === '/ads.txt') return send(res, 200, process.env.ADSENSE_PUB ? `google.com, ${process.env.ADSENSE_PUB}, DIRECT, f08c47fec0942fa0\n` : '# ضع ADSENSE_PUB في الإعدادات ليظهر هنا سطر أدسنس\n', { 'Content-Type': 'text/plain; charset=utf-8' });
    if (p === '/healthz') return send(res, 200, 'ok');
    if (p.startsWith('/uploads/')) { const r = db.prepare('SELECT mime,data FROM files WHERE name=?').get(path.basename(p)); if (!r) return notFound(res); return send(res, 200, Buffer.from(r.data), { 'Content-Type': r.mime, 'Cache-Control': 'public, max-age=2592000' }); }
    if (p.startsWith('/css/') || p.startsWith('/js/') || p.startsWith('/img/')) {
      const f = path.join(__dirname, 'public', p); if (!f.startsWith(path.join(__dirname, 'public'))) return notFound(res);
      return serveFile(res, f, 'public, max-age=3600');
    }
    notFound(res);
  } catch (e) {
    console.error(e); try { send(res, 500, 'خطأ في الخادم', { 'Content-Type': 'text/plain; charset=utf-8' }); } catch {}
  }
});
const PORT = process.env.PORT || 3000;
process.on('SIGTERM', async () => { try { await sync.flush(); } catch (e) { console.error(e); } process.exit(0); });
server.listen(PORT, () => console.log(`مصر لايف يعمل على http://localhost:${PORT}`));
