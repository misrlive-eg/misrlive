'use strict';
const fs = require('fs'), path = require('path');
try { for (const l of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split('\n')) { const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/); if (m && !l.trim().startsWith('#') && !(m[1] in process.env)) process.env[m[1]] = m[2]; } } catch {}
(async () => { // لا نبدأ بقاعدة فارغة إذا كان Turso مضبوطاً وفشل الاسترجاع، حتى لا نكتب فوق النسخة الجيدة
  const sync = require('./lib_sync');
  for (let k = 1; ; k++) {
    try { await sync.restore(); break; } catch (e) { console.error(`[sync] فشل الاسترجاع (محاولة ${k}):`, e.message); if (k >= 5) { console.error('[sync] إيقاف التشغيل لحماية البيانات'); process.exit(1); } await new Promise((r) => setTimeout(r, 3000 * k)); }
  }
  require('./server');
})();
