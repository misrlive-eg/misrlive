'use strict';
// حفظ نسخة من قاعدة البيانات (الأخبار والصور) في قاعدة Turso المجانية، واسترجاعها عند بدء التشغيل.
const fs = require('fs');
const path = require('path');
const URLB = (process.env.TURSO_URL || '').replace(/^libsql:\/\//, 'https://').replace(/\/$/, '');
const TOKEN = process.env.TURSO_TOKEN || '';
const enabled = !!(URLB && TOKEN);
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const DBFILE = path.join(DATA, 'misrlive.db');
const CHUNK = 600 * 1024;
let restored = !enabled;
const status = { state: 'none', at: 0, error: '' };

async function sql(stmts) {
  const body = { requests: [...stmts.map((s) => ({ type: 'execute', stmt: { sql: s[0], args: (s[1] || []).map((v) => (typeof v === 'number' ? { type: 'integer', value: String(v) } : { type: 'text', value: String(v) })) } })), { type: 'close' }] };
  const r = await fetch(URLB + '/v2/pipeline', { method: 'POST', headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error('turso ' + r.status + ' ' + (await r.text()).slice(0, 200));
  const j = await r.json();
  for (const x of j.results) if (x.type === 'error') throw new Error('turso sql: ' + JSON.stringify(x.error));
  return j.results.filter((x) => x.type === 'ok' && x.response.type === 'execute').map((x) => x.response.result.rows.map((row) => row.map((c) => c.value)));
}
async function init() {
  await sql([['CREATE TABLE IF NOT EXISTS snap_meta(k TEXT PRIMARY KEY, v TEXT)'], ['CREATE TABLE IF NOT EXISTS snap_chunks(ver INTEGER, idx INTEGER, data TEXT, PRIMARY KEY(ver, idx))']]);
}
async function restore() {
  if (!enabled) return console.log('[sync] Turso غير مضبوط: البيانات محلية فقط');
  await init();
  const [[m]] = await sql([["SELECT v FROM snap_meta WHERE k='current'"]]);
  if (!m) { restored = true; return console.log('[sync] لا توجد نسخة سابقة'); }
  const ver = +m[0]; const [rows] = await sql([['SELECT data FROM snap_chunks WHERE ver=? ORDER BY idx', [ver]]]);
  fs.mkdirSync(DATA, { recursive: true });
  for (const f of ['', '-wal', '-shm']) try { fs.unlinkSync(DBFILE + f); } catch {}
  fs.writeFileSync(DBFILE, Buffer.from(rows.map((r) => r[0]).join(''), 'base64'));
  restored = true; status.state = 'ok'; status.at = Date.now();
  console.log(`[sync] تم استرجاع النسخة ${ver} (${rows.length} جزء)`);
}
let dirty = false, inflight = null, timer = null;
function flush() {
  if (!enabled) return Promise.resolve(false);
  if (inflight) return inflight.then(() => flush());
  inflight = (async () => {
    if (!restored) { status.state = 'fail'; status.error = 'لم يتم استرجاع النسخة السابقة'; return false; }
    dirty = false;
    try {
      const { db } = require('./lib_db');
      const tmp = path.join(DATA, 'snap.tmp.db'); try { fs.unlinkSync(tmp); } catch {}
      db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
      const b64 = fs.readFileSync(tmp).toString('base64'); fs.unlinkSync(tmp);
      const ver = Date.now();
      for (let i = 0, n = 0; i < b64.length; i += CHUNK, n++) await sql([['INSERT INTO snap_chunks(ver,idx,data) VALUES(?,?,?)', [ver, n, b64.slice(i, i + CHUNK)]]]);
      await sql([["INSERT INTO snap_meta(k,v) VALUES('current',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", [String(ver)]], ['DELETE FROM snap_chunks WHERE ver<>?', [ver]]]);
      status.state = 'ok'; status.at = Date.now(); status.error = '';
      console.log('[sync] تم حفظ نسخة', ver); return true;
    } catch (e) { dirty = true; status.state = 'fail'; status.error = String(e.message).slice(0, 120); console.error('[sync] فشل الحفظ:', e.message); return false; }
  })().finally(() => { inflight = null; });
  return inflight;
}
function markDirty() { if (!enabled) return; dirty = true; if (!timer) timer = setTimeout(async () => { timer = null; await flush(); }, 8000); }
if (enabled) setInterval(() => { if (dirty && !timer) flush(); }, 120e3).unref();
module.exports = { restore, flush, markDirty, enabled, status };
