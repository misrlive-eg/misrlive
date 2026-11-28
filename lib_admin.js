'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const D = require('./lib_db');
const { esc, NAME, fmtFull, url, catUrl } = require('./lib_views');
const { db, CATEGORIES, catName, now } = D;

const SECRET = process.env.SESSION_SECRET || (() => {
  let s = D.getSetting('session_secret'); if (!s) { s = crypto.randomBytes(32).toString('hex'); D.setSetting('session_secret', s); } return s;
})();
const sign = (v) => crypto.createHmac('sha256', SECRET).update(v).digest('base64url');
const makeSession = (uid) => { const exp = now() + 86400 * 7; const v = `${uid}.${exp}`; return `${v}.${sign(v)}`; };
function getUser(req) {
  const m = (req.headers.cookie || '').match(/(?:^|;\s*)ml_s=([^;]+)/); if (!m) return null;
  const [uid, exp, sig] = m[1].split('.');
  if (!sig || sign(`${uid}.${exp}`) !== sig || now() > +exp) return null;
  return db.prepare('SELECT id, username, name, role FROM users WHERE id=?').get(+uid) || null;
}
const csrfOf = (u) => sign('csrf' + u.id);

const { sanitize: clean, plain, safeUrl } = require('./lib_sanitize');
const sync = require('./lib_sync');

const shell = (u, title, body, active = '') => `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(title)} | لوحة ${NAME}</title>
<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap" rel="stylesheet"><link rel="stylesheet" href="/css/admin.css"></head><body>
${u ? `<aside class="sb"><a class="lg" href="/admin"><b>مصر</b><span>لايف</span></a><nav>
<a href="/admin" class="${active === 'dash' ? 'on' : ''}">الرئيسية</a><a href="/admin/articles" class="${active === 'arts' ? 'on' : ''}">كل المقالات</a><a href="/admin/articles/new" class="${active === 'new' ? 'on' : ''}">+ خبر جديد</a>
<a href="/admin/pages" class="${active === 'pages' ? 'on' : ''}">الصفحات الثابتة</a><a href="/admin/messages" class="${active === 'msgs' ? 'on' : ''}">الرسائل</a><a href="/admin/settings" class="${active === 'set' ? 'on' : ''}">الإعدادات</a>
<a href="/" target="_blank">عرض الموقع &#8599;</a></nav><form method="post" action="/admin/logout"><input type="hidden" name="_csrf" value="${csrfOf(u)}"><button class="lo">خروج (${esc(u.name)})</button></form></aside>` : ''}
<main class="mn ${u ? '' : 'solo'}">${body}</main><script src="/js/admin.js" defer></script></body></html>`;

const STATUS = { draft: 'مسودة', published: 'منشور', scheduled: 'مجدول' };
function statusOf(a) { if (a.status === 'published' && a.published_at > now()) return 'scheduled'; return a.status; }
const toLocalInput = (t) => new Date((t + 2 * 3600) * 1000).toISOString().slice(0, 16); // توقيت القاهرة تقريبا (UTC+2)
const fromLocalInput = (s) => { const t = Date.parse(s + ':00Z'); return isNaN(t) ? null : Math.floor(t / 1000) - 2 * 3600; };

module.exports = (h) => async function admin(req, res, p, u, ip) {
  const { send, html, redirect, readBody, limited, notFound } = h;
  const user = getUser(req);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'");
  if (req.method === 'POST') {
    const o = req.headers.origin || req.headers.referer;
    if (o) { let ok = false; try { ok = new URL(o).host === req.headers.host; } catch {} if (!ok) return send(res, 403, 'مصدر الطلب غير مسموح', { 'Content-Type': 'text/plain; charset=utf-8' }); }
  }
  const page = (t, b, a) => html(res, shell(user, t, b, a));
  if (p === '/admin/login') {
    if (req.method === 'POST') {
      if (limited(ip, 'l', 8, 900e3)) return html(res, shell(null, 'دخول', '<div class="lgbox"><p class="err">محاولات كثيرة. حاول بعد ربع ساعة.</p></div>'), 429);
      const f = new URLSearchParams((await readBody(req, 1e4)).toString());
      const r = db.prepare('SELECT * FROM users WHERE username=?').get((f.get('username') || '').trim());
      if (r && D.checkPass(f.get('password') || '', r.pass)) return redirect(res, '/admin', { 'Set-Cookie': `ml_s=${makeSession(r.id)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800${process.env.SITE_URL?.startsWith('https') ? '; Secure' : ''}` });
      return html(res, loginForm('بيانات الدخول غير صحيحة'), 401);
    }
    return html(res, loginForm());
  }
  function loginForm(err = '') {
    return shell(null, 'دخول', `<form class="lgbox" method="post" action="/admin/login"><h1>لوحة تحكم <span>مصر لايف</span></h1>${err ? `<p class="err">${err}</p>` : ''}
<label>اسم المستخدم<input name="username" required autofocus autocomplete="username"></label><label>كلمة المرور<input type="password" name="password" required autocomplete="current-password"></label><button class="btn">دخول</button></form>`);
  }
  if (!user) return redirect(res, '/admin/login');
  const csrf = csrfOf(user);
  let form = null;
  if (req.method === 'POST' && p !== '/admin/upload') {
    const raw = (await readBody(req, 3e6)).toString();
    form = new URLSearchParams(raw);
    if (form.get('_csrf') !== csrf) return send(res, 403, 'طلب غير صالح (CSRF)', { 'Content-Type': 'text/plain; charset=utf-8' });
  }
  const isAdmin = user.role === 'admin';
  const bk = async () => (!sync.enabled ? 'off' : (await sync.flush()) ? 'ok' : 'fail');

  if (p === '/admin/logout' && form) return redirect(res, '/admin/login', { 'Set-Cookie': 'ml_s=; Path=/; Max-Age=0' });

  if (p === '/admin/upload' && req.method === 'POST') {
    if (req.headers['x-csrf'] !== csrf) return send(res, 403, '{"error":"csrf"}', { 'Content-Type': 'application/json' });
    let buf; try { buf = await readBody(req, 3e6); } catch { return send(res, 413, '{"error":"الصورة أكبر من 3 ميجا"}', { 'Content-Type': 'application/json' }); }
    const t = buf.slice(0, 12); let ext = null;
    if (t[0] === 0xff && t[1] === 0xd8) ext = 'jpg'; else if (t.slice(0, 4).toString('latin1') === '\x89PNG') ext = 'png';
    else if (t.slice(0, 4).toString('latin1') === 'RIFF' && t.slice(8, 12).toString('latin1') === 'WEBP') ext = 'webp'; else if (t.slice(0, 3).toString('latin1') === 'GIF') ext = 'gif';
    if (!ext) return send(res, 400, '{"error":"نوع الملف غير مدعوم (jpg, png, webp, gif)"}', { 'Content-Type': 'application/json' });
    const name = crypto.randomBytes(10).toString('hex') + '.' + ext;
    db.prepare('INSERT INTO files(name,mime,data,created_at) VALUES(?,?,?,?)').run(name, { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' }[ext], buf, now());
    return send(res, 200, JSON.stringify({ url: '/uploads/' + name }), { 'Content-Type': 'application/json' });
  }

  if (p === '/admin') {
    const c = (w) => db.prepare(`SELECT COUNT(*) c FROM articles WHERE ${w}`).get().c;
    const stats = { pub: c(`status='published' AND published_at<=strftime('%s','now')`), draft: c(`status='draft'`), sched: c(`status='published' AND published_at>strftime('%s','now')`), views: db.prepare('SELECT COALESCE(SUM(views),0) v FROM articles').get().v, msgs: db.prepare('SELECT COUNT(*) c FROM messages WHERE read=0').get().c };
    const recent = db.prepare('SELECT * FROM articles ORDER BY updated_at DESC LIMIT 8').all();
    const top = db.prepare("SELECT * FROM articles WHERE status='published' ORDER BY views DESC LIMIT 5").all();
    const demo = c('demo=1');
    const pubN = stats.pub - 0;
    const checks = [
      [pubN >= 30, `عدد المقالات المنشورة: ${pubN} (يُفضّل 30 مقالاً أصلياً على الأقل قبل التقديم لأدسنس)`],
      [!!process.env.SITE_URL && !/localhost|example\.com/.test(process.env.SITE_URL), 'ربط دومين خاص وضبط SITE_URL'],
      [sync.enabled && sync.status.state !== 'fail', 'النسخ الاحتياطي الخارجي (Turso) يعمل'],
      [!!process.env.ADSENSE_CLIENT, 'إضافة كود أدسنس (ADSENSE_CLIENT) بعد القبول'],
      [!!process.env.ADSENSE_PUB, 'إضافة رقم الناشر لملف ads.txt (ADSENSE_PUB)'],
      [!!process.env.CONTACT_EMAIL && !/example\.com/.test(process.env.CONTACT_EMAIL), 'ضبط بريد التواصل الحقيقي CONTACT_EMAIL'],
      [demo === 0, `حذف المحتوى التجريبي (${demo} مقال تجريبي حالياً)`],
    ];
    return page('الرئيسية', `<h1>مرحباً ${esc(user.name)}</h1>
<div class="stats"><div><b>${stats.pub}</b>منشور</div><div><b>${stats.sched}</b>مجدول</div><div><b>${stats.draft}</b>مسودات</div><div><b>${stats.views.toLocaleString('ar-EG')}</b>مشاهدة</div><div><b>${stats.msgs}</b>رسائل جديدة</div></div>
<a class="btn" href="/admin/articles/new">+ خبر جديد</a>
<div class="two"><section class="pn"><h2>آخر التعديلات</h2><table>${recent.map((a) => `<tr><td><a href="/admin/articles/${a.id}">${esc(a.title)}</a></td><td><span class="st st-${statusOf(a)}">${STATUS[statusOf(a)]}</span></td></tr>`).join('') || '<tr><td>لا توجد مقالات</td></tr>'}</table></section>
<section class="pn"><h2>الأكثر قراءة</h2><table>${top.map((a) => `<tr><td>${esc(a.title)}</td><td>${a.views.toLocaleString('ar-EG')}</td></tr>`).join('') || '<tr><td>-</td></tr>'}</table></section></div>
<section class="pn"><h2>النسخ الاحتياطي</h2><p class="${sync.status.state === 'ok' ? '' : 'err'}">${sync.enabled ? (sync.status.state === 'ok' ? 'آخر نسخة ناجحة: ' + new Date(sync.status.at).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' }) : sync.status.state === 'fail' ? 'آخر محاولة فشلت: ' + esc(sync.status.error) : 'لم تتم أول نسخة بعد') : 'غير مفعّل (TURSO_URL / TURSO_TOKEN غير مضبوطين): المحتوى قد يضيع عند إعادة التشغيل'}</p></section>
<section class="pn"><h2>قائمة الجاهزية لأدسنس</h2><ul class="ck">${checks.map(([ok, t]) => `<li class="${ok ? 'ok' : 'no'}">${ok ? '&#10003;' : '&#9675;'} ${t}</li>`).join('')}</ul></section>`, 'dash');
  }

  if (p === '/admin/articles' && req.method === 'GET') {
    const st = u.searchParams.get('status') || ''; const q = (u.searchParams.get('q') || '').trim();
    const w = []; const pr = [];
    if (st === 'draft') w.push("status='draft'"); else if (st === 'published') w.push("status='published' AND published_at<=strftime('%s','now')"); else if (st === 'scheduled') w.push("status='published' AND published_at>strftime('%s','now')");
    if (q) { w.push('title LIKE ?'); pr.push('%' + q.replace(/[%_]/g, '') + '%'); }
    const rows = db.prepare(`SELECT a.*, u.name author FROM articles a LEFT JOIN users u ON u.id=a.author_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY COALESCE(published_at, created_at) DESC LIMIT 200`).all(...pr);
    return page('المقالات', `<div class="hd"><h1>المقالات</h1><a class="btn" href="/admin/articles/new">+ خبر جديد</a></div>
<form class="flt"><input name="q" value="${esc(q)}" placeholder="بحث بالعنوان"><select name="status"><option value="">كل الحالات</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${st === k ? 'selected' : ''}>${v}</option>`).join('')}</select><button class="btn s">تصفية</button></form>
<table class="tb"><thead><tr><th>العنوان</th><th>القسم</th><th>الكاتب</th><th>الحالة</th><th>التاريخ</th><th>مشاهدات</th><th></th></tr></thead><tbody>${rows.map((a) => `<tr><td><a href="/admin/articles/${a.id}">${a.breaking ? '<b class="br">عاجل</b> ' : ''}${esc(a.title)}</a>${a.demo ? ' <i class="dm">تجريبي</i>' : ''}</td><td>${esc(catName(a.category))}</td><td>${esc(a.author || '')}</td><td><span class="st st-${statusOf(a)}">${STATUS[statusOf(a)]}</span></td><td>${a.published_at ? fmtFull(a.published_at) : '-'}</td><td>${a.views}</td><td>${statusOf(a) === 'published' ? `<a href="${url(a)}" target="_blank">عرض</a>` : ''}</td></tr>`).join('') || '<tr><td colspan="7">لا توجد نتائج</td></tr>'}</tbody></table>`, 'arts');
  }

  let m;
  if (p === '/admin/articles/new' || (m = p.match(/^\/admin\/articles\/(\d+)$/))) {
    const id = m ? +m[1] : null;
    if (form) { // حفظ
      const g = (k) => (form.get(k) || '').trim();
      const title = g('title'); if (!title) return redirect(res, req.url);
      const body = clean(form.get('body')); const cat = CATEGORIES.find((c) => c[0] === g('category')) ? g('category') : 'politics';
      let status = g('status') === 'draft' ? 'draft' : 'published';
      let pub = fromLocalInput(g('published_at')) || now();
      if (status === 'published' && pub > now() + 86400 * 365) pub = now();
      let excerpt = g('excerpt') || plain(body).slice(0, 180);
      const tags = g('tags').replace(/،/g, ',').split(',').map((x) => x.trim()).filter(Boolean).join(',');
      const img = g('image'); const f = { title, subtitle: g('subtitle'), excerpt, body, image: img && safeUrl(img, { img: true }) ? img : '', image_alt: g('image_alt'), image_credit: g('image_credit'), category: cat, tags, status, breaking: form.get('breaking') ? 1 : 0, featured: form.get('featured') ? 1 : 0, meta_title: g('meta_title'), meta_desc: g('meta_desc') };
      if (id) {
        const old = db.prepare('SELECT * FROM articles WHERE id=?').get(id); if (!old) return notFound(res);
        const slug = g('slug') ? D.uniqueSlug(g('slug'), id) : old.slug;
        db.prepare('UPDATE articles SET title=?,slug=?,subtitle=?,excerpt=?,body=?,image=?,image_alt=?,image_credit=?,category=?,tags=?,status=?,breaking=?,featured=?,meta_title=?,meta_desc=?,published_at=?,updated_at=?,demo=0 WHERE id=?')
          .run(f.title, slug, f.subtitle, f.excerpt, f.body, f.image, f.image_alt, f.image_credit, f.category, f.tags, f.status, f.breaking, f.featured, f.meta_title, f.meta_desc, pub, now(), id);
        return redirect(res, `/admin/articles/${id}?saved=${await bk()}`);
      }
      const slug = D.uniqueSlug(g('slug') || title, null);
      const r = db.prepare('INSERT INTO articles(title,slug,subtitle,excerpt,body,image,image_alt,image_credit,category,tags,author_id,status,breaking,featured,meta_title,meta_desc,published_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(f.title, slug, f.subtitle, f.excerpt, f.body, f.image, f.image_alt, f.image_credit, f.category, f.tags, user.id, f.status, f.breaking, f.featured, f.meta_title, f.meta_desc, pub, now(), now());
      return redirect(res, `/admin/articles/${r.lastInsertRowid}?saved=${await bk()}`);
    }
    const a = id ? db.prepare('SELECT * FROM articles WHERE id=?').get(id) : { title: '', subtitle: '', excerpt: '', body: '', image: '', image_alt: '', image_credit: '', category: 'politics', tags: '', status: 'published', breaking: 0, featured: 0, meta_title: '', meta_desc: '', slug: '', published_at: now() };
    if (!a) return notFound(res);
    const sv = u.searchParams.get('saved');
    const saved = !sv ? '' : sv === 'fail' ? '<p class="flash err">تم الحفظ على الخادم لكن فشل حفظ النسخة الاحتياطية. قد يضيع هذا التعديل إذا أُعيد تشغيل الموقع. أعد الحفظ بعد قليل.</p>' : sv === 'off' ? '<p class="flash err">تم الحفظ، لكن النسخ الاحتياطي الخارجي غير مفعّل، فالمحتوى قد يضيع عند إعادة تشغيل الاستضافة المجانية.</p>' : '<p class="flash">تم الحفظ والنسخة الاحتياطية.</p>';
    return page(id ? 'تعديل خبر' : 'خبر جديد', `<div class="hd"><h1>${id ? 'تعديل خبر' : 'خبر جديد'}</h1>${id && a.status === 'published' ? `<a class="btn s" target="_blank" href="${url(a)}">عرض على الموقع</a>` : ''}</div>${saved}
<form method="post" id="ef" class="ef"><input type="hidden" name="_csrf" value="${csrf}">
<div class="ef-main"><label>العنوان<input name="title" id="t" value="${esc(a.title)}" required maxlength="200"><small id="tc"></small></label>
<label>عنوان فرعي (اختياري)<input name="subtitle" value="${esc(a.subtitle)}" maxlength="250"></label>
<label>مقدمة قصيرة (تظهر في القوائم وجوجل)<textarea name="excerpt" rows="2" maxlength="300">${esc(a.excerpt)}</textarea></label>
<div class="tbx"><button type="button" data-c="bold"><b>B</b></button><button type="button" data-c="italic"><i>I</i></button><button type="button" data-c="formatBlock:h2">عنوان</button><button type="button" data-c="formatBlock:h3">عنوان صغير</button><button type="button" data-c="formatBlock:p">فقرة</button><button type="button" data-c="formatBlock:blockquote">اقتباس</button><button type="button" data-c="insertUnorderedList">قائمة</button><button type="button" data-c="link">رابط</button><button type="button" data-c="img">صورة</button><button type="button" data-c="removeFormat">مسح التنسيق</button></div>
<div id="ed" class="ed" contenteditable="true" dir="rtl">${a.body}</div><textarea name="body" id="bd" hidden></textarea>
<details class="seo"><summary>تحسين محركات البحث (SEO)</summary><label>الرابط (اختياري، يُنشأ تلقائياً من العنوان)<input name="slug" value="${esc(a.slug || '')}" dir="auto"></label>
<label>عنوان جوجل (أقل من 60 حرفاً)<input name="meta_title" value="${esc(a.meta_title)}" maxlength="120"></label><label>وصف جوجل (أقل من 160 حرفاً)<textarea name="meta_desc" rows="2" maxlength="300">${esc(a.meta_desc)}</textarea></label>
<label>الوسوم (مفصولة بفاصلة)<input name="tags" value="${esc(a.tags)}"></label></details></div>
<aside class="ef-side"><div class="pn"><h3>النشر</h3><label>الحالة<select name="status"><option value="published" ${a.status === 'published' ? 'selected' : ''}>نشر</option><option value="draft" ${a.status === 'draft' ? 'selected' : ''}>مسودة</option></select></label>
<label>وقت النشر (بتوقيت القاهرة، مستقبلي = جدولة)<input type="datetime-local" name="published_at" value="${toLocalInput(a.published_at || now())}"></label>
<label class="chk"><input type="checkbox" name="breaking" ${a.breaking ? 'checked' : ''}> خبر عاجل (شريط عاجل 48 ساعة)</label><label class="chk"><input type="checkbox" name="featured" ${a.featured ? 'checked' : ''}> خبر رئيسي في الصفحة الأولى</label><button class="btn">حفظ</button></div>
<div class="pn"><h3>القسم</h3><select name="category">${CATEGORIES.map(([s, n]) => `<option value="${s}" ${a.category === s ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
<div class="pn"><h3>الصورة الرئيسية</h3><img id="pv" class="pv" src="${esc(a.image)}" ${a.image ? '' : 'hidden'} alt=""><input type="hidden" name="image" id="im" value="${esc(a.image)}"><input type="file" id="fi" accept="image/*"><small id="us"></small>
<label>وصف الصورة (Alt)<input name="image_alt" value="${esc(a.image_alt)}"></label><label>مصدر الصورة / حقوقها<input name="image_credit" value="${esc(a.image_credit)}" placeholder="مثال: تصوير - مصر لايف"></label></div>
${id ? `<div class="pn"><button class="btn danger" formaction="/admin/articles/${id}/delete" formnovalidate data-confirm="حذف المقال نهائياً؟">حذف المقال</button></div>` : ''}</aside></form>`, id ? 'arts' : 'new');
  }
  if ((m = p.match(/^\/admin\/articles\/(\d+)\/delete$/)) && form) { db.prepare('DELETE FROM articles WHERE id=?').run(+m[1]); return redirect(res, '/admin/articles'); }

  if (p === '/admin/messages') {
    if (form && form.get('del')) db.prepare('DELETE FROM messages WHERE id=?').run(+form.get('del'));
    const ms = db.prepare('SELECT * FROM messages ORDER BY id DESC LIMIT 100').all();
    db.prepare('UPDATE messages SET read=1').run();
    return page('الرسائل', `<h1>رسائل الزوار</h1>${ms.map((x) => `<div class="pn msg"><b>${esc(x.subject)}</b><small>${esc(x.name)} &lt;<a href="mailto:${esc(x.email)}">${esc(x.email)}</a>&gt; - ${fmtFull(x.created_at)}</small><p>${esc(x.body).replace(/\n/g, '<br>')}</p><form method="post"><input type="hidden" name="_csrf" value="${csrf}"><button class="btn s danger" name="del" value="${x.id}">حذف</button></form></div>`).join('') || '<p>لا توجد رسائل.</p>'}`, 'msgs');
  }

  if (p === '/admin/pages') {
    if (form) {
      const slug = form.get('slug');
      if (db.prepare('SELECT 1 FROM pages WHERE slug=?').get(slug)) db.prepare('UPDATE pages SET title=?, body=?, updated_at=? WHERE slug=?').run((form.get('title') || '').trim(), clean(form.get('body')), now(), slug);
      return redirect(res, '/admin/pages?saved=' + encodeURIComponent(slug));
    }
    const ps = db.prepare('SELECT * FROM pages').all();
    return page('الصفحات', `<h1>الصفحات الثابتة</h1><p>عدّل نصوص الصفحات (من نحن، الخصوصية...) بما يناسب موقعك. صيغة HTML بسيطة.</p>${u.searchParams.get('saved') ? '<p class="flash">تم الحفظ.</p>' : ''}${ps.map((x) => `<details class="pn"><summary>${esc(x.title)} <small>/page/${esc(x.slug)}</small></summary><form method="post"><input type="hidden" name="_csrf" value="${csrf}"><input type="hidden" name="slug" value="${esc(x.slug)}"><label>العنوان<input name="title" value="${esc(x.title)}"></label><label>المحتوى (HTML)<textarea name="body" rows="14" class="code">${esc(x.body)}</textarea></label><button class="btn">حفظ</button></form></details>`).join('')}`, 'pages');
  }

  if (p === '/admin/settings') {
    let flash = '';
    if (form) {
      const a = form.get('act');
      if (a === 'pass') {
        const r = db.prepare('SELECT * FROM users WHERE id=?').get(user.id);
        if (!D.checkPass(form.get('old') || '', r.pass)) flash = '<p class="flash err">كلمة المرور الحالية غير صحيحة.</p>';
        else if ((form.get('new') || '').length < 10) flash = '<p class="flash err">كلمة المرور الجديدة يجب ألا تقل عن 10 أحرف.</p>';
        else { db.prepare('UPDATE users SET pass=? WHERE id=?').run(D.hashPass(form.get('new')), user.id); flash = '<p class="flash">تم تغيير كلمة المرور.</p>'; }
      } else if (a === 'adduser' && isAdmin) {
        const un = (form.get('username') || '').trim(), pw = form.get('password') || '';
        if (!/^[\w.-]{3,30}$/.test(un) || pw.length < 10) flash = '<p class="flash err">اسم المستخدم 3-30 حرفاً لاتينياً وكلمة المرور 10 أحرف على الأقل.</p>';
        else try { db.prepare('INSERT INTO users(username,name,role,pass,created_at) VALUES(?,?,?,?,?)').run(un, (form.get('name') || un).trim(), form.get('role') === 'admin' ? 'admin' : 'editor', D.hashPass(pw), now()); flash = '<p class="flash">تمت إضافة المستخدم.</p>'; } catch { flash = '<p class="flash err">اسم المستخدم موجود.</p>'; }
      } else if (a === 'rmdemo' && isAdmin) { const r = db.prepare('DELETE FROM articles WHERE demo=1').run(); flash = `<p class="flash">تم حذف ${r.changes} مقالاً تجريبياً.</p>`; }
      else if (a === 'profile') { db.prepare('UPDATE users SET name=? WHERE id=?').run((form.get('name') || '').trim() || user.name, user.id); flash = '<p class="flash">تم الحفظ.</p>'; }
    }
    const us = db.prepare('SELECT username,name,role FROM users').all();
    const env = (k) => (process.env[k] ? '<span class="st st-published">مضبوط</span>' : '<span class="st st-draft">غير مضبوط</span>');
    return page('الإعدادات', `<h1>الإعدادات</h1>${flash}
<div class="two"><section class="pn"><h2>اسمي الظاهر كاتباً</h2><form method="post"><input type="hidden" name="_csrf" value="${csrf}"><input type="hidden" name="act" value="profile"><label>الاسم<input name="name" value="${esc(user.name)}"></label><button class="btn s">حفظ</button></form>
<h2>تغيير كلمة المرور</h2><form method="post"><input type="hidden" name="_csrf" value="${csrf}"><input type="hidden" name="act" value="pass"><label>الحالية<input type="password" name="old" required></label><label>الجديدة (10 أحرف+)<input type="password" name="new" required minlength="10"></label><button class="btn s">تغيير</button></form></section>
<section class="pn"><h2>إعدادات الموقع (من متغيرات البيئة)</h2><ul class="env"><li>SITE_URL ${env('SITE_URL')} <code>${esc(process.env.SITE_URL || '')}</code></li><li>ADSENSE_CLIENT ${env('ADSENSE_CLIENT')}</li><li>ADSENSE_PUB ${env('ADSENSE_PUB')}</li><li>CONTACT_EMAIL ${env('CONTACT_EMAIL')}</li><li>GA_ID ${env('GA_ID')}</li></ul></section></div>
${isAdmin ? `<div class="two"><section class="pn"><h2>المستخدمون</h2><table>${us.map((x) => `<tr><td>${esc(x.name)}</td><td>${esc(x.username)}</td><td>${x.role === 'admin' ? 'مدير' : 'محرر'}</td></tr>`).join('')}</table>
<h3>إضافة محرر</h3><form method="post"><input type="hidden" name="_csrf" value="${csrf}"><input type="hidden" name="act" value="adduser"><label>الاسم<input name="name"></label><label>اسم المستخدم<input name="username" required></label><label>كلمة المرور<input type="password" name="password" required minlength="10"></label><label>الصلاحية<select name="role"><option value="editor">محرر</option><option value="admin">مدير</option></select></label><button class="btn s">إضافة</button></form></section>
<section class="pn"><h2>المحتوى التجريبي</h2><p>المقالات التجريبية موجودة لعرض التصميم فقط. احذفها قبل التقديم على أدسنس وانشر مواد أصلية.</p><form method="post" data-confirm="حذف كل المقالات التجريبية؟"><input type="hidden" name="_csrf" value="${csrf}"><input type="hidden" name="act" value="rmdemo"><button class="btn danger">حذف كل المحتوى التجريبي</button></form></section></div>` : ''}`, 'set');
  }
  notFound(res);
};
