// Local full-stack server for development and E2E ONLY. Never deployed:
// vercel.json routes only api/server.js; worker/index.js is the Sites entry.
//
//   node scripts/dev-server.mjs [db-file] [--port 8787]
//   open http://127.0.0.1:8787/__dev/login?user=owner-1&email=owner@example.net&next=/app
//
// - File-backed SQLite through the D1-compatible test adapter; migrations from
//   drizzle/ are applied once and tracked in _dev_migrations.
// - Dev login: /__dev/login sets a dev_user cookie that this script turns into the
//   trusted dispatch identity headers. Incoming oai-*/cf-* headers are discarded.
// - Plain HTTP: browsers reject __Host-/Secure cookies over http on 127.0.0.1 in
//   some engines, so Set-Cookie is rewritten (drop Secure, __Host- → __devhost-)
//   and the Cookie header is mapped back before the request reaches the app.
import {createServer} from 'node:http';
import {readFile, stat} from 'node:fs/promises';
import {readFileSync, readdirSync} from 'node:fs';
import {resolve, extname, join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {TestD1} from '../worker/test-d1.mjs';
import {handleApi} from '../worker/api.js';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = process.argv.slice(2);
const portIndex = args.indexOf('--port');
const port = portIndex >= 0 ? Number(args[portIndex + 1]) : Number(process.env.PORT || 8787);
const dbPath = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--port') || join(tmpdir(), 'deo-tap-dev.sqlite');
const dist = process.env.DEO_DEV_STATIC ? resolve(process.env.DEO_DEV_STATIC) : resolve(root, 'client/dist');

const db = new TestD1(dbPath, {migrate: false});
db.sqlite.exec('CREATE TABLE IF NOT EXISTS _dev_migrations (name TEXT PRIMARY KEY)');
for (const name of readdirSync(resolve(root, 'drizzle')).filter(n => n.endsWith('.sql')).sort()) {
  if (db.sqlite.prepare('SELECT 1 FROM _dev_migrations WHERE name=?').get(name)) continue;
  db.sqlite.exec(readFileSync(resolve(root, 'drizzle', name), 'utf8'));
  db.sqlite.prepare('INSERT INTO _dev_migrations (name) VALUES (?)').run(name);
}
const env = {DB: db, ...Object.fromEntries(['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'].filter(k => process.env[k]).map(k => [k, process.env[k]]))};

const types = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json'};
const spa = p => p === '/' || p === '/privacy' || p === '/app' || p.startsWith('/app/') || p === '/staff' || p === '/wiki' || p.startsWith('/wiki/') || /^\/(g|invite)\/[A-Za-z0-9_-]+$/.test(p);
const apiPath = p => /^\/(api|internal)\/v1\//.test(p) || /^\/(p|m|t)\/[^/]+$/.test(p) || p.startsWith('/media/') || p === '/healthz' || p === '/readyz';

function devUser(cookieHeader) {
  const raw = (cookieHeader || '').split(';').map(c => c.trim()).find(c => c.startsWith('dev_user='))?.slice(9);
  if (!raw) return null;
  try { const v = JSON.parse(Buffer.from(raw, 'base64url').toString()); return typeof v.user === 'string' && typeof v.email === 'string' ? v : null; } catch { return null; }
}
const toApp = cookie => (cookie || '').replace(/(^|;\s*)__devhost-/g, '$1__Host-');
const toBrowser = line => line.replace(/^__Host-/, '__devhost-').replace(/;\s*Secure/gi, '');

async function body(req) { const chunks = []; for await (const c of req) chunks.push(c); return chunks.length ? Buffer.concat(chunks) : undefined; }

const server = createServer(async (req, res) => {
  try {
    const origin = `http://${req.headers.host || `127.0.0.1:${port}`}`;
    const url = new URL(req.url, origin);
    if (url.pathname === '/__dev/login') {
      const user = url.searchParams.get('user'), email = url.searchParams.get('email');
      if (!user || !email) { res.writeHead(400).end('user and email are required'); return; }
      const next = url.searchParams.get('next') || '/app';
      res.writeHead(302, {Location: next.startsWith('/') ? next : '/app', 'Set-Cookie': `dev_user=${Buffer.from(JSON.stringify({user, email})).toString('base64url')}; Path=/; HttpOnly; SameSite=Lax`}).end();
      return;
    }
    if (url.pathname === '/__dev/logout') { res.writeHead(302, {Location: '/', 'Set-Cookie': 'dev_user=; Path=/; Max-Age=0'}).end(); return; }
    if (apiPath(url.pathname)) {
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        const name = k.toLowerCase();
        if (name.startsWith('oai-') || name.startsWith('cf-') || name === 'host' || name === 'connection') continue;
        headers.set(k, Array.isArray(v) ? v.join(', ') : v);
      }
      headers.set('cookie', toApp(req.headers.cookie));
      headers.set('cf-connecting-ip', req.socket.remoteAddress || '127.0.0.1');
      const identity = devUser(req.headers.cookie);
      if (identity) { headers.set('oai-authenticated-user-id', identity.user); headers.set('oai-authenticated-user-email', identity.email); }
      const data = ['GET', 'HEAD'].includes(req.method) ? undefined : await body(req);
      const response = (await handleApi(new Request(url, {method: req.method, headers, body: data}), env)) || new Response('Not found', {status: 404});
      const out = {};
      response.headers.forEach((value, key) => { if (key !== 'set-cookie') out[key] = value; });
      const cookies = response.headers.getSetCookie().map(toBrowser);
      if (cookies.length) out['set-cookie'] = cookies;
      res.writeHead(response.status, out);
      res.end(req.method === 'HEAD' ? undefined : Buffer.from(await response.arrayBuffer()));
      return;
    }
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405).end(); return; }
    let file = resolve(dist, '.' + decodeURIComponent(url.pathname));
    if (!file.startsWith(dist)) { res.writeHead(400).end(); return; }
    let exists = false;
    try { exists = (await stat(file)).isFile(); } catch { exists = false; }
    if (!exists && spa(url.pathname)) { file = resolve(dist, 'index.html'); exists = true; }
    if (!exists) { res.writeHead(404, {'Content-Type': 'text/plain; charset=utf-8'}).end('Страница не найдена'); return; }
    const isHtml = file.endsWith('.html');
    res.writeHead(200, {'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': isHtml ? 'no-cache' : 'public, max-age=60', 'X-Content-Type-Options': 'nosniff'});
    res.end(req.method === 'HEAD' ? undefined : await readFile(file));
  } catch (error) {
    console.error('dev-server error', error?.message);
    if (!res.headersSent) res.writeHead(500);
    res.end('dev-server error');
  }
});
server.listen(port, '127.0.0.1', () => console.log(`DEO TAP dev server: http://127.0.0.1:${port}  db=${dbPath}`));
