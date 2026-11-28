'use strict';
// منظف HTML بقائمة سماح: أي وسم أو خاصية غير مذكورة تُحذف. الناتج يُعاد بناؤه بالكامل.
const ALLOWED = new Set(['p', 'br', 'h2', 'h3', 'h4', 'strong', 'b', 'em', 'i', 'u', 'blockquote', 'ul', 'ol', 'li', 'a', 'img', 'figure', 'figcaption', 'hr', 'table', 'thead', 'tbody', 'tr', 'th', 'td']);
const VOID = new Set(['br', 'img', 'hr']);
const MAP = { div: 'p', h1: 'h2', h5: 'h4', h6: 'h4', span: null, font: null };
const DROP_CONTENT = new Set(['script', 'style', 'iframe', 'object', 'embed', 'form', 'svg', 'math', 'noscript', 'template', 'textarea', 'select', 'button', 'head', 'title']);
const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const decode = (s) => String(s).replace(/&#x([0-9a-f]+);?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16) || 32)).replace(/&#(\d+);?/g, (_, d) => String.fromCodePoint(+d || 32)).replace(/&colon;/gi, ':').replace(/&tab;|&newline;/gi, '');
function safeUrl(u, { img = false } = {}) {
  const v = decode(u).replace(/[\u0000-\u0020\u007f-\u009f]/g, '');
  if (!v) return null;
  if (img) return /^(\/uploads\/[\w.-]+|https:\/\/[^\s"'<>]+)$/i.test(v) ? v : null;
  if (/^(https?:\/\/|mailto:|\/(?!\/)|#)/i.test(v)) return v;
  return null;
}
function attrs(raw) {
  const out = {}; const re = /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g; let m;
  while ((m = re.exec(raw))) out[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  return out;
}
function sanitize(html) {
  const src = String(html || '').replace(/<!--[\s\S]*?(-->|$)/g, '');
  const toks = src.match(/<(?:"[^"]*"|'[^']*'|[^'">])*>|[^<]+|</g) || [];
  const stack = []; let out = ''; let skip = null;
  for (const t of toks) {
    if (t[0] !== '<' || t === '<') { if (!skip) out += t === '<' ? '&lt;' : t.replace(/>/g, '&gt;'); continue; }
    const m = t.match(/^<\s*(\/?)\s*([a-zA-Z][\w:-]*)([\s\S]*?)\/?\s*>$/);
    if (!m) continue;
    const close = !!m[1]; let name = m[2].toLowerCase();
    if (skip) { if (close && name === skip) skip = null; continue; }
    if (DROP_CONTENT.has(name)) { if (!close && !/\/\s*>$/.test(t)) skip = name; continue; }
    if (name in MAP) { if (MAP[name] === null) continue; name = MAP[name]; }
    if (!ALLOWED.has(name)) continue;
    if (close) {
      const i = stack.lastIndexOf(name); if (i < 0) continue;
      while (stack.length > i) out += `</${stack.pop()}>`;
      continue;
    }
    const a = attrs(m[3]); let s = `<${name}`;
    if (name === 'a') {
      const h = safeUrl(a.href || ''); if (!h) continue;
      s += ` href="${escAttr(h)}"` + (/^https?:/i.test(h) ? ' rel="noopener nofollow ugc" target="_blank"' : '');
    } else if (name === 'img') {
      const u = safeUrl(a.src || '', { img: true }); if (!u) continue;
      s += ` src="${escAttr(u)}" alt="${escAttr(decode(a.alt || ''))}" loading="lazy"`;
    } else if ((name === 'td' || name === 'th')) {
      if (/^\d{1,2}$/.test(a.colspan || '')) s += ` colspan="${a.colspan}"`;
    }
    s += '>'; out += s;
    if (!VOID.has(name)) stack.push(name);
  }
  while (stack.length) out += `</${stack.pop()}>`;
  return out.replace(/<p>\s*(<br\s*\/?>)?\s*<\/p>/gi, '').trim();
}
const plain = (h) => String(h).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
module.exports = { sanitize, plain, safeUrl };
