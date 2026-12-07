/* Сервер «Нить»: раздаёт приложение, принимает отзывы, публикует одобренные.
   Без зависимостей. Запуск:  ADMIN_TOKEN=придумай-длинный-пароль node server.js
   Порт: PORT (по умолчанию 3000). Данные: папка data/ (резервируй её). */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = __dirname, DATA = path.join(ROOT, 'data');
const PORT = +process.env.PORT || 3000;
let TOKEN = process.env.ADMIN_TOKEN;
if (!TOKEN) { TOKEN = crypto.randomBytes(12).toString('hex'); console.log('ADMIN_TOKEN не задан. Временный пароль админки:', TOKEN); }
fs.mkdirSync(DATA, { recursive: true });

const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); } catch (e) { return d; } };
const wr = (f, v) => { const p = path.join(DATA, f), t = p + '.tmp'; fs.writeFileSync(t, JSON.stringify(v, null, 2)); fs.renameSync(t, p); };
const baseCfg = () => (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8')); } catch (e) { return {}; } })();
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.css': 'text/css', '.svg': 'image/svg+xml' };

const hits = new Map();
function limited(ip) { const now = Date.now(), a = (hits.get(ip) || []).filter(t => now - t < 3600e3); a.push(now); hits.set(ip, a); return a.length > 10; }
const send = (res, code, obj, extra = {}) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra }); res.end(JSON.stringify(obj)); };
const body = (req) => new Promise((ok, no) => { let s = ''; req.on('data', c => { s += c; if (s.length > 20000) { no(new Error('big')); req.destroy(); } }); req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch (e) { no(e); } }); });
const authed = (req, url) => {
  const t = req.headers['x-admin-token'] || url.searchParams.get('token') || '';
  const a = Buffer.from(String(t)), b = Buffer.from(TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
const clean = (s, n) => String(s || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);


/* ---------- Анонимная статистика использования ---------- */
const TABS = ['labyrinth','map','balance','boundaries','atlas','kitchen','bridge'];
let A = rd('analytics.json', { devices: {}, sessions: {}, tabs: {}, blocks: {}, themes: {}, days: {} });
let dirty = false;
setInterval(() => { if (!dirty) return; dirty = false; const cut = new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10);
  for (const k of Object.keys(A.days)) if (k < cut) delete A.days[k];
  const sc = Date.now() - 60 * 864e5; for (const [k, v] of Object.entries(A.sessions)) if (v.last < sc) delete A.sessions[k];
  wr('analytics.json', A); }, 10000);
const dayKey = (t) => new Date(t).toISOString().slice(0, 10);
function ping(b) {
  const d = String(b.d || ''), s = String(b.s || ''), tab = String(b.tab || '');
  if (!/^d_[a-z0-9]{6,40}$/.test(d) || !/^s_[a-z0-9]{4,20}$/.test(s) || !TABS.includes(tab)) return false;
  const sec = Math.max(0, Math.min(20, Math.round(+b.sec || 0))), now = Date.now();
  const theme = /^[a-z_]{2,24}$/.test(b.theme || '') ? b.theme : 'unknown', block = clean(b.block, 40), v = clean(b.v, 12);
  const dv = A.devices[d] || (A.devices[d] = { first: now, last: now, sec: 0, sessions: 0, theme, v });
  dv.last = now; dv.theme = theme; dv.v = v; dv.sec += sec;
  let ss = A.sessions[s]; if (!ss) { ss = A.sessions[s] = { d, start: now, last: now, sec: 0 }; dv.sessions++; }
  ss.last = now; ss.sec += sec;
  A.tabs[tab] = (A.tabs[tab] || 0) + sec;
  A.themes[theme] = A.themes[theme] || { sec: 0, users: {} }; A.themes[theme].sec += sec; A.themes[theme].users[d] = 1;
  if (block) { const k = tab + ' · ' + block; if (A.blocks[k] !== undefined || Object.keys(A.blocks).length < 300) A.blocks[k] = (A.blocks[k] || 0) + sec; }
  const day = A.days[dayKey(now)] || (A.days[dayKey(now)] = { u: {} }); day.u[d] = (day.u[d] || 0) + sec;
  dirty = true; return true;
}
function statsOut() {
  const now = Date.now(), devs = Object.values(A.devices), today = dayKey(now);
  const list = (o, f) => Object.entries(o).map(([k, v]) => f(k, v)).sort((a, b) => b.sec - a.sec);
  const tabs = list(A.tabs, (k, v) => ({ k, sec: v })), blocks = list(A.blocks, (k, v) => ({ k, sec: v })).slice(0, 15);
  const themes = list(A.themes, (k, v) => ({ k, sec: v.sec, users: Object.keys(v.users).length }));
  const sum = (a) => a.reduce((x, y) => x + y.sec, 0);
  const wau = new Set(); for (let i = 0; i < 7; i++) { const day = A.days[dayKey(now - i * 864e5)]; if (day) Object.keys(day.u).forEach(x => wau.add(x)); }
  const ses = Object.values(A.sessions).filter(x => x.sec >= 5);
  const totalSec = devs.reduce((x, y) => x + y.sec, 0);
  const activeDays = Object.values(A.days).reduce((x, y) => x + Object.keys(y.u).length, 0);
  const vc = {}; devs.forEach(d => { vc[d.v || '?'] = (vc[d.v || '?'] || 0) + 1; });
  return {
    online: devs.filter(d => now - d.last < 60000).length, total: devs.length,
    dau: A.days[today] ? Object.keys(A.days[today].u).length : 0, wau: wau.size, newToday: devs.filter(d => dayKey(d.first) === today).length,
    avgSession: ses.length ? ses.reduce((x, y) => x + y.sec, 0) / ses.length : 0, sessions: Object.keys(A.sessions).length,
    avgPerUser: devs.length ? totalSec / devs.length : 0, avgPerUserDay: activeDays ? totalSec / activeDays : 0,
    tabs, tabsTotal: sum(tabs), blocks, blocksTotal: sum(list(A.blocks, (k, v) => ({ k, sec: v }))), themes, themesTotal: sum(themes),
    versions: Object.entries(vc).map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n)
  };
}


http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = decodeURIComponent(url.pathname);
  try {
    if (p === '/api/public' && req.method === 'GET') {
      const cfg = baseCfg(), s = rd('settings.json', {});
      const reviews = rd('reviews.json', []).filter(r => r.status === 'approved').sort((a, b) => b.createdAt - a.createdAt)
        .map(r => ({ id: r.id, rating: r.rating, text: r.text, name: r.name, date: new Date(r.createdAt).toLocaleDateString('ru-RU') }));
      return send(res, 200, { stats: { ...cfg.stats, ...(s.stats || {}) }, links: { ...cfg.links, ...(s.links || {}) }, reviews });
    }
    if (p === '/api/review' && req.method === 'POST') {
      const ip = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress;
      if (limited(ip)) return send(res, 429, { error: 'too many' });
      const b = await body(req);
      const id = clean(b.id, 40), rating = Math.round(+b.rating), text = clean(b.text, 800);
      if (!/^r_[a-z0-9]+$/.test(id) || !(rating >= 1 && rating <= 5) || text.length < 10) return send(res, 400, { error: 'bad' });
      const all = rd('reviews.json', []);
      if (all.some(r => r.id === id)) return send(res, 409, { ok: true });
      all.push({ id, rating, text, name: clean(b.name, 40), deviceId: clean(b.deviceId, 40), version: clean(b.version, 12), createdAt: Date.now(), status: 'pending' });
      wr('reviews.json', all);
      return send(res, 200, { ok: true });
    }
    if (p === '/api/ping' && req.method === 'POST') { const b = await body(req).catch(() => null); return send(res, b && ping(b) ? 200 : 400, { ok: true }); }
    if (p === '/admin') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(fs.readFileSync(path.join(ROOT, 'admin.html'))); }
    if (p.startsWith('/api/admin/')) {
      if (!authed(req, url)) return send(res, 401, { error: 'auth' });
      if (p === '/api/admin/stats') return send(res, 200, statsOut());
      if (p === '/api/admin/state') { const c = baseCfg(), s = rd('settings.json', {}); return send(res, 200, { reviews: rd('reviews.json', []), settings: { stats: { ...c.stats, ...(s.stats || {}) }, links: { ...c.links, ...(s.links || {}) } } }); }
      if (p === '/api/admin/review' && req.method === 'POST') {
        const b = await body(req), all = rd('reviews.json', []), r = all.find(x => x.id === b.id);
        if (!r) return send(res, 404, {});
        if (b.action === 'approve') r.status = 'approved'; else if (b.action === 'reject') r.status = 'rejected';
        else if (b.action === 'delete') all.splice(all.indexOf(r), 1); else return send(res, 400, {});
        wr('reviews.json', all); return send(res, 200, { ok: true });
      }
      if (p === '/api/admin/settings' && req.method === 'POST') {
        const b = await body(req), st = {};
        if (b.stats) st.stats = { base: Math.max(0, +b.stats.base || 0), launchDate: /^\d{4}-\d{2}-\d{2}$/.test(b.stats.launchDate) ? b.stats.launchDate : undefined, overrides: b.stats.overrides || {} };
        if (b.links) st.links = Object.fromEntries(Object.entries(b.links).filter(([k, v]) => /^(booking|roman|circle|about|welcomeVideo)$/.test(k) && (v === '' || /^https:\/\//.test(v))));
        if (st.stats && !st.stats.launchDate) delete st.stats.launchDate;
        wr('settings.json', st); return send(res, 200, { ok: true });
      }
      return send(res, 404, {});
    }
    // статика
    let f = path.normalize(path.join(ROOT, p === '/' ? 'index.html' : p));
    const rel = path.relative(ROOT, f);
    if (rel.startsWith('..') || rel.startsWith('data') || rel === 'admin.html' || /^(server\.js|tools)/.test(rel)) { res.writeHead(404); return res.end('Not found'); }
    fs.readFile(f, (err, buf) => {
      if (err) { res.writeHead(404); return res.end('Not found'); }
      const ext = path.extname(f);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': /\.(html|json)$/.test(ext) || ext === '.js' ? 'no-cache' : 'public, max-age=86400' });
      res.end(buf);
    });
  } catch (e) { send(res, 500, { error: 'server' }); }
}).listen(PORT, () => console.log('Нить запущена: http://localhost:' + PORT + '  админка: /admin'));
