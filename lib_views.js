'use strict';
const { CATEGORIES, catName, getSetting } = require('./lib_db');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SITE = () => (process.env.SITE_URL || 'http://localhost:' + (process.env.PORT || 3000)).replace(/\/$/, '');
const NAME = 'مصر لايف';
const TZ = 'Africa/Cairo';
const fmtDate = (t) => new Date(t * 1000).toLocaleDateString('ar-EG', { timeZone: TZ, year: 'numeric', month: 'long', day: 'numeric' });
const fmtTime = (t) => new Date(t * 1000).toLocaleTimeString('ar-EG', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
const fmtFull = (t) => `${fmtDate(t)} - ${fmtTime(t)}`;
function ago(t) {
  const d = Math.max(0, Math.floor(Date.now() / 1000) - t);
  if (d < 90) return 'الآن';
  if (d < 3600) return `منذ ${Math.floor(d / 60).toLocaleString('ar-EG')} دقيقة`;
  if (d < 86400) return `منذ ${Math.floor(d / 3600).toLocaleString('ar-EG')} ساعة`;
  if (d < 86400 * 7) return `منذ ${Math.floor(d / 86400).toLocaleString('ar-EG')} يوم`;
  return fmtDate(t);
}
const url = (a) => `/news/${encodeURIComponent(a.slug)}`;
const absUrl = (a) => SITE() + url(a);
const catUrl = (s) => `/category/${s}`;
const CAT_COLORS = { politics: '#8b1a1a', economy: '#0f5c4d', governorates: '#6b4a12', world: '#1d3f72', sports: '#1b6b2f', arts: '#6a2c70', tech: '#0b5a73', health: '#a3345a', investigations: '#2b2b2b', opinion: '#4a3b8f' };
const imgOf = (a) => a.image || `/img/cat-${a.category in CAT_COLORS ? a.category : 'politics'}.svg`;

function ad(slot, cls = '') {
  const c = process.env.ADSENSE_CLIENT;
  if (c) return `<div class="ad ${cls}" aria-label="إعلان"><span class="ad-l">إعلان</span><ins class="adsbygoogle" style="display:block" data-ad-client="${esc(c)}" data-ad-slot="${esc(slot)}" data-ad-format="auto" data-full-width-responsive="true"></ins><script>(adsbygoogle=window.adsbygoogle||[]).push({});</script></div>`;
  if (process.env.ADS_PREVIEW) return `<div class="ad ad-demo ${cls}"><span class="ad-l">إعلان</span><div>مساحة إعلانية (تظهر هنا إعلانات جوجل بعد تفعيل AdSense)</div></div>`;
  return '';
}

function card(a, o = {}) {
  const size = o.big ? 'card-big' : o.row ? 'card-row' : '';
  return `<article class="card ${size}">
<a class="card-img" href="${url(a)}" tabindex="-1" aria-hidden="true"><img src="${esc(imgOf(a))}" alt="${esc(a.image_alt || a.title)}" loading="${o.eager ? 'eager' : 'lazy'}" width="800" height="450"></a>
<div class="card-body"><a class="kicker k-${esc(a.category)}" href="${catUrl(a.category)}">${esc(catName(a.category))}</a>
<h3><a href="${url(a)}">${esc(a.title)}</a></h3>${o.excerpt && a.excerpt ? `<p class="ex">${esc(a.excerpt)}</p>` : ''}
<time class="meta" datetime="${new Date(a.published_at * 1000).toISOString()}">${ago(a.published_at)}</time></div></article>`;
}

function layout({ title, desc, path = '/', body, image, type = 'website', jsonld, noindex, extraHead = '', breaking = [], active = '' }) {
  const full = title === NAME ? `${NAME} | أخبار مصر والعالم العربي لحظة بلحظة` : `${title} | ${NAME}`;
  const d = desc || 'مصر لايف: موقع إخباري مصري يقدم أخبار السياسة والاقتصاد والمحافظات والرياضة والفن والتكنولوجيا والصحة لحظة بلحظة.';
  const canon = SITE() + path;
  const img = image ? (image.startsWith('http') ? image : SITE() + image) : SITE() + '/img/og-default.svg';
  const adc = process.env.ADSENSE_CLIENT;
  const ga = process.env.GA_ID;
  const nav = CATEGORIES.map(([s, n]) => `<a href="${catUrl(s)}" class="${active === s ? 'on' : ''}">${n}</a>`).join('');
  const ticker = breaking.length ? `<div class="ticker"><div class="wrap"><span class="tk-l"><i></i>عاجل</span><div class="tk-m"><div class="tk-t">${breaking.map((b) => `<a href="${url(b)}">${esc(b.title)}</a>`).join('')}</div></div></div></div>` : '';
  return `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(full)}</title><meta name="description" content="${esc(d)}">
${noindex ? '<meta name="robots" content="noindex,nofollow">' : '<meta name="robots" content="index,follow,max-image-preview:large">'}
<link rel="canonical" href="${esc(canon)}">
<meta property="og:site_name" content="${NAME}"><meta property="og:locale" content="ar_AR"><meta property="og:type" content="${type}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(d)}"><meta property="og:url" content="${esc(canon)}"><meta property="og:image" content="${esc(img)}">
<meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#b3121f">
<link rel="alternate" type="application/rss+xml" title="${NAME}" href="/feed.xml">
<link rel="icon" href="/img/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800;900&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/css/style.css">
${adc ? `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${esc(adc)}" crossorigin="anonymous"></script>` : ''}
${ga ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${esc(ga)}"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${esc(ga)}');</script>` : ''}
${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, '\\u003c')}</script>` : ''}
${extraHead}</head><body>
<a class="skip" href="#main">تخطي إلى المحتوى</a>
<div class="topbar"><div class="wrap"><span>${new Date().toLocaleDateString('ar-EG', { timeZone: TZ, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</span>
<span class="tb-r"><a href="/page/about">من نحن</a><a href="/contact">اتصل بنا</a><a href="/feed.xml">RSS</a></span></div></div>
<header class="head"><div class="wrap head-in">
<button class="burger" aria-label="القائمة" aria-expanded="false" id="burger"><span></span><span></span><span></span></button>
<a class="logo" href="/" aria-label="${NAME}"><span class="logo-a">مصر</span><span class="logo-b"><i></i>لايف</span></a>
<form class="search" action="/search" role="search"><input type="search" name="q" placeholder="ابحث في الأخبار" aria-label="بحث" minlength="2"><button aria-label="بحث">&#128269;</button></form></div>
<nav class="nav" id="nav"><div class="wrap"><a href="/" class="${active === 'home' ? 'on' : ''}">الرئيسية</a>${nav}</div></nav></header>
${ticker}
<main id="main">${body}</main>
<footer class="foot"><div class="wrap">
<div class="foot-g"><div><a class="logo logo-f" href="/"><span class="logo-a">مصر</span><span class="logo-b"><i></i>لايف</span></a><p>موقع إخباري مصري يقدّم الخبر بدقة وسرعة ووضوح، من القاهرة إلى كل المحافظات والعالم العربي.</p></div>
<div><h4>الأقسام</h4>${CATEGORIES.slice(0, 5).map(([s, n]) => `<a href="${catUrl(s)}">${n}</a>`).join('')}</div>
<div><h4>&nbsp;</h4>${CATEGORIES.slice(5).map(([s, n]) => `<a href="${catUrl(s)}">${n}</a>`).join('')}</div>
<div><h4>عن الموقع</h4><a href="/page/about">من نحن</a><a href="/page/editorial-policy">السياسة التحريرية</a><a href="/page/privacy">سياسة الخصوصية</a><a href="/page/terms">الشروط والأحكام</a><a href="/page/advertise">أعلن معنا</a><a href="/contact">اتصل بنا</a></div></div>
<div class="copy">&copy; ${new Date().toLocaleDateString('ar-EG', { year: 'numeric', timeZone: TZ })} ${NAME}. جميع الحقوق محفوظة.</div></div></footer>
<div class="cookie" id="cookie" hidden><p>نستخدم ملفات تعريف الارتباط لتحسين تجربتك وعرض الإعلانات. بالاستمرار فإنك توافق على <a href="/page/privacy">سياسة الخصوصية</a>.</p><button id="cookie-ok">موافق</button></div>
<script src="/js/site.js" defer></script></body></html>`;
}

module.exports = { esc, SITE, NAME, fmtDate, fmtTime, fmtFull, ago, url, absUrl, catUrl, imgOf, ad, card, layout, CAT_COLORS, TZ };
