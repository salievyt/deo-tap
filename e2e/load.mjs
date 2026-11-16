// Local load check against scripts/dev-server.mjs (NOT production).
// node e2e/load.mjs [baseUrl] [seconds] [panels] [guests]
// Local SQLite, no storage bridge: real bridge round-trip latency is not measured here.
const base = process.argv[2] || 'http://127.0.0.1:8787';
const seconds = Number(process.argv[3] || 60), panels = Number(process.argv[4] || 30), guests = Number(process.argv[5] || 50);
const stats = new Map();
function record(kind, ms, ok) { const s = stats.get(kind) || { lat: [], errors: 0, count: 0 }; s.count++; s.lat.push(ms); if (!ok) s.errors++; stats.set(kind, s); }
class Jar {
  constructor() { this.c = new Map(); }
  header() { return [...this.c].map(([k, v]) => `${k}=${v}`).join('; '); }
  take(res) { for (const line of res.headers.getSetCookie()) { const [kv] = line.split(';'); const i = kv.indexOf('='); this.c.set(kv.slice(0, i), kv.slice(i + 1)); } }
}
async function call(jar, path, { method = 'GET', body, guest = false, kind = path } = {}) {
  const headers = { 'Content-Type': 'application/json', Origin: base, Cookie: jar.header() };
  if (guest) headers['X-Deo-Guest'] = '1'; else if (jar.c.get('csrftoken')) headers['X-CSRFToken'] = jar.c.get('csrftoken');
  const t = performance.now();
  let res, data = null;
  try { res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' }); jar.take(res); data = await res.json().catch(() => null); }
  catch { record(kind, performance.now() - t, false); return { status: 0 }; }
  record(kind, performance.now() - t, res.status < 500);
  return { status: res.status, data };
}
async function loginJar(user) { const jar = new Jar(); const r = await fetch(`${base}/__dev/login?user=${user}&email=${user}@example.net&next=/app`, { redirect: 'manual' }); jar.take(r); await call(jar, '/api/v1/auth/session', { kind: 'setup' }); return jar; }
const owner = await loginJar(`load-owner-${Date.now()}`);
const org = (await call(owner, '/api/v1/organizations', { method: 'POST', body: { name: 'Нагрузка', business_type: 'cafe', modules: ['menu'] }, kind: 'setup' })).data;
let setup = (await call(owner, `/api/v1/venue/${org.id}/zones`, { method: 'POST', body: { name: 'Зал' }, kind: 'setup' })).data;
if (!setup?.zones) throw new Error('zone setup failed: ' + JSON.stringify(setup));
const zone = setup.zones[0].id;
const tablesRes = (await call(owner, `/api/v1/venue/${org.id}/tables`, { method: 'POST', body: { zone_id: zone, names: Array.from({ length: 48 }, (_, i) => `Стол ${i + 1}`) }, kind: 'setup' }));
if (tablesRes.status !== 200) throw new Error('tables failed: ' + JSON.stringify(tablesRes));
setup = tablesRes.data;
const staff = [];
for (let i = 0; i < panels; i++) {
  const inv = (await call(owner, `/api/v1/venue/${org.id}/invitations`, { method: 'POST', body: { role: 'waiter', zone_ids: [zone] }, kind: 'setup' })).data;
  const jar = await loginJar(`load-w${i}-${Date.now()}`);
  await call(jar, '/api/v1/venue/invitations/accept', { method: 'POST', body: { token: inv.url.split('/invite/')[1] }, kind: 'setup' });
  await call(jar, `/api/v1/venue/${org.id}/shift/start`, { method: 'POST', body: {}, kind: 'setup' });
  staff.push(jar);
}
const callType = (await call(owner, `/api/v1/venue/${org.id}/board`, { kind: 'setup' })).data.call_types[0].id;
const end = Date.now() + seconds * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function panel(jar) {
  let version = 0;
  while (Date.now() < end) {
    const r = await call(jar, `/api/v1/venue/${org.id}/board?since=${version}`, { kind: 'board poll' });
    if (r.data?.version) version = r.data.version;
    const waiting = r.data?.visits?.find((v) => v.status === 'waiting');
    if (waiting && Math.random() < 0.3 && (await call(jar, `/api/v1/venue/${org.id}/visits/${waiting.id}/claim`, { method: 'POST', body: {}, kind: 'claim (409 ok)' })).status === 200) claimWins++;
    await sleep(4000);
  }
}
async function guest(i) {
  const jar = new Jar(), token = new URL(setup.tables[i % setup.tables.length].guest_url).pathname.split('/g/')[1];
  await call(jar, `/api/v1/guest/${token}/visit`, { method: 'POST', body: {}, guest: true, kind: 'guest visit' });
  while (Date.now() < end) {
    await call(jar, `/api/v1/guest/${token}/state`, { kind: 'guest state' });
    if (Math.random() < 0.15) await call(jar, `/api/v1/guest/${token}/calls`, { method: 'POST', body: { call_type_id: callType }, guest: true, kind: 'guest call' });
    await sleep(6000);
  }
}
let claimWins = 0;
const t0 = Date.now();
await Promise.all([...staff.map(panel), ...Array.from({ length: guests }, (_, i) => guest(i))]);
const pct = (a, q) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] : 0; };
const out = { seconds: (Date.now() - t0) / 1000, panels, guests, kinds: {} };
for (const [k, s] of stats) if (k !== 'setup') out.kinds[k] = { requests: s.count, errors_5xx_or_network: s.errors, p50_ms: +pct(s.lat, 0.5).toFixed(1), p95_ms: +pct(s.lat, 0.95).toFixed(1), max_ms: +Math.max(...s.lat).toFixed(1) };
out.total_requests = Object.values(out.kinds).reduce((s, k) => s + k.requests, 0);
out.rps = +(out.total_requests / out.seconds).toFixed(1);
const board = (await call(owner, `/api/v1/venue/${org.id}/board`, { kind: 'setup' })).data;
out.final = { open_visits: board.visits.length, serving: board.visits.filter((v) => v.status === 'serving').length, successful_claims: claimWins, claims_match_serving: claimWins === board.visits.filter((v) => v.status === 'serving').length };
console.log(JSON.stringify(out, null, 2));
