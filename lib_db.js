'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA, { recursive: true });
const db = new DatabaseSync(path.join(DATA, 'misrlive.db'));
db.exec(`
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT UNIQUE, name TEXT, role TEXT DEFAULT 'editor', pass TEXT, bio TEXT DEFAULT '', created_at INTEGER);
CREATE TABLE IF NOT EXISTS articles(
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, slug TEXT UNIQUE, subtitle TEXT DEFAULT '', excerpt TEXT DEFAULT '',
  body TEXT DEFAULT '', image TEXT DEFAULT '', image_alt TEXT DEFAULT '', image_credit TEXT DEFAULT '',
  category TEXT, tags TEXT DEFAULT '', author_id INTEGER, status TEXT DEFAULT 'draft',
  breaking INTEGER DEFAULT 0, featured INTEGER DEFAULT 0, demo INTEGER DEFAULT 0,
  meta_title TEXT DEFAULT '', meta_desc TEXT DEFAULT '', views INTEGER DEFAULT 0,
  published_at INTEGER, created_at INTEGER, updated_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_art_pub ON articles(status, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_art_cat ON articles(category, status, published_at DESC);
CREATE TABLE IF NOT EXISTS pages(slug TEXT PRIMARY KEY, title TEXT, body TEXT, updated_at INTEGER);
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, name TEXT, email TEXT, subject TEXT, body TEXT, created_at INTEGER, read INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS files(name TEXT PRIMARY KEY, mime TEXT, data BLOB, created_at INTEGER);
`);

const CATEGORIES = [
  ['politics', 'سياسة'], ['economy', 'اقتصاد'], ['governorates', 'محافظات'], ['world', 'عرب وعالم'],
  ['sports', 'رياضة'], ['arts', 'فن وثقافة'], ['tech', 'تكنولوجيا'], ['health', 'صحة'],
  ['investigations', 'تحقيقات'], ['opinion', 'رأي'],
];
const catName = (s) => (CATEGORIES.find((c) => c[0] === s) || [0, s])[1];

function hashPass(p) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(p, salt, 64).toString('hex');
}
function checkPass(p, stored) {
  const [salt, h] = String(stored).split(':');
  if (!salt || !h) return false;
  const x = crypto.scryptSync(p, salt, 64);
  const y = Buffer.from(h, 'hex');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
const now = () => Math.floor(Date.now() / 1000);

function getSetting(k, d = '') { const r = db.prepare('SELECT v FROM settings WHERE k=?').get(k); return r ? r.v : d; }
function setSetting(k, v) { db.prepare('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, String(v)); }

function slugify(t) {
  let s = String(t).trim().toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  s = s.split('-').slice(0, 10).join('-');
  return s || 'news';
}
function uniqueSlug(base, selfId) {
  let s = slugify(base), n = 1;
  for (;;) {
    const r = db.prepare('SELECT id FROM articles WHERE slug=?').get(s);
    if (!r || r.id === selfId) return s;
    n++; s = slugify(base) + '-' + n;
  }
}

const DEFAULT_PAGES = {
  about: ['من نحن', `<p><strong>مصر لايف</strong> موقع إخباري مصري يقدّم تغطية سريعة ومتوازنة لأهم الأحداث في مصر والعالم العربي، في السياسة والاقتصاد والمحافظات والرياضة والفن والتكنولوجيا والصحة.</p>
<h2>رسالتنا</h2><p>نؤمن بأن القارئ يستحق خبراً دقيقاً وواضحاً ومكتوباً بلغة سليمة. نلتزم بنقل الخبر من مصدره، وبالتمييز الواضح بين الخبر والرأي، وبتصحيح أي خطأ فور اكتشافه.</p>
<h2>كيف نعمل</h2><p>يعمل في مصر لايف فريق تحرير يراجع كل مادة قبل نشرها. نذكر مصدر المعلومة كلما أمكن، ولا ننشر الشائعات أو المواد غير المؤكدة. تفاصيل التزاماتنا المهنية موجودة في <a href="/page/editorial-policy">السياسة التحريرية</a>.</p>
<h2>تواصل معنا</h2><p>للتواصل أو إرسال الأخبار والملاحظات استخدم صفحة <a href="/contact">اتصل بنا</a>.</p>`],
  'editorial-policy': ['السياسة التحريرية', `<p>تحكم هذه المبادئ عمل فريق التحرير في مصر لايف.</p>
<h2>الدقة والتحقق</h2><p>لا ننشر خبراً قبل التأكد من مصدره. عند الاعتماد على مصدر واحد نذكر ذلك صراحة، وعندما تكون المعلومة غير مؤكدة نوضح ذلك للقارئ.</p>
<h2>الفصل بين الخبر والرأي</h2><p>مقالات الرأي تحمل اسم كاتبها وتُصنَّف في قسم مستقل، وتعبّر عن وجهة نظر أصحابها فقط.</p>
<h2>الاستقلال</h2><p>المحتوى التحريري مستقل عن الإعلانات. نوضح أي محتوى مدفوع أو برعاية بشكل ظاهر.</p>
<h2>حقوق النشر</h2><p>نحترم حقوق الملكية الفكرية. نذكر المصدر عند الاقتباس، ونستخدم صوراً مرخّصة أو مملوكة لنا مع ذكر مصدرها.</p>
<h2>التصحيحات</h2><p>إذا وجدت خطأً في أي مادة راسلنا عبر <a href="/contact">اتصل بنا</a>. نصحح الأخطاء بسرعة ونضع ملاحظة تصحيح في أسفل المادة المعدّلة.</p>`],
  privacy: ['سياسة الخصوصية', `<p>آخر تحديث: {{date}}</p>
<p>نحترم خصوصية زوار موقع مصر لايف. توضح هذه الصفحة البيانات التي نجمعها وكيف نستخدمها.</p>
<h2>البيانات التي نجمعها</h2><p>نجمع بيانات تقنية عامة مثل نوع المتصفح والصفحات التي تزورها، لتحسين الموقع. وإذا راسلتنا عبر نموذج الاتصال نحتفظ بالاسم والبريد والرسالة للرد عليك فقط.</p>
<h2>ملفات تعريف الارتباط (الكوكيز)</h2><p>نستخدم ملفات تعريف الارتباط لتشغيل الموقع وقياس الاستخدام وعرض الإعلانات.</p>
<h2>إعلانات جوجل (AdSense)</h2><p>نستخدم خدمة Google AdSense لعرض الإعلانات. تستخدم جوجل وشركاؤها ملفات تعريف الارتباط لعرض إعلانات بناءً على زياراتك السابقة لهذا الموقع ومواقع أخرى. يمكنك إلغاء الإعلانات المخصصة من <a href="https://adssettings.google.com" rel="noopener nofollow" target="_blank">إعدادات إعلانات جوجل</a>، أو زيارة <a href="https://www.aboutads.info" rel="noopener nofollow" target="_blank">aboutads.info</a>.</p>
<h2>الروابط الخارجية</h2><p>قد يحتوي الموقع على روابط لمواقع أخرى لا نتحكم في سياساتها.</p>
<h2>حقوقك</h2><p>يمكنك طلب حذف بياناتك التي أرسلتها لنا عبر صفحة <a href="/contact">اتصل بنا</a>.</p>`],
  terms: ['الشروط والأحكام', `<p>باستخدامك موقع مصر لايف فإنك توافق على الشروط التالية.</p>
<h2>استخدام المحتوى</h2><p>جميع المواد المنشورة محمية بحقوق النشر. يُسمح بالاقتباس المحدود مع ذكر "مصر لايف" كمصدر ووضع رابط للمادة الأصلية. لا يجوز نسخ المواد كاملة دون إذن كتابي.</p>
<h2>التعليقات والمشاركات</h2><p>نحتفظ بحق رفض أي مشاركة تتضمن سباً أو تحريضاً أو انتهاكاً للقانون.</p>
<h2>إخلاء المسؤولية</h2><p>نبذل جهدنا في دقة المعلومات، لكن المحتوى مقدّم للمعرفة العامة ولا يُعد نصيحة قانونية أو مالية أو طبية. المواد الصحية للتوعية فقط، ويجب استشارة الطبيب.</p>
<h2>التعديل</h2><p>قد نعدّل هذه الشروط من وقت لآخر، واستمرار استخدامك للموقع يعني موافقتك على التعديلات.</p>`],
  advertise: ['أعلن معنا', `<p>لعرض فرص الإعلان والرعاية على مصر لايف تواصل معنا عبر صفحة <a href="/contact">اتصل بنا</a> وسنرد عليك في أقرب وقت.</p>`],
};
function ensurePages() {
  const d = new Date().toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo', year: 'numeric', month: 'long', day: 'numeric' });
  for (const [slug, [title, body]] of Object.entries(DEFAULT_PAGES)) {
    if (!db.prepare('SELECT 1 FROM pages WHERE slug=?').get(slug))
      db.prepare('INSERT INTO pages(slug,title,body,updated_at) VALUES(?,?,?,?)').run(slug, title, body.replace('{{date}}', d), now());
  }
}
function ensureAdmin() {
  if (db.prepare('SELECT COUNT(*) c FROM users').get().c) return;
  const u = process.env.ADMIN_USER || 'admin';
  let p = process.env.ADMIN_PASSWORD;
  let generated = false;
  if (!p) { p = crypto.randomBytes(9).toString('base64url'); generated = true; }
  db.prepare("INSERT INTO users(username,name,role,pass,created_at) VALUES(?,?,?,?,?)").run(u, 'هيئة التحرير', 'admin', hashPass(p), now());
  if (generated) console.log(`\n[مصر لايف] تم إنشاء مدير جديد\n  المستخدم: ${u}\n  كلمة المرور: ${p}\n  (غيّرها من لوحة التحكم)\n`);
}
ensurePages(); ensureAdmin();
module.exports = { db, CATEGORIES, catName, hashPass, checkPass, now, getSetting, setSetting, slugify, uniqueSlug, DATA };
