import test from 'node:test';
import assert from 'node:assert/strict';
import {TestD1} from './test-d1.mjs';
import {handleApi} from './api.js';
import {splitEqual, formatSom, lineTotal, assertCents} from '../shared/venue-money.js';
import {venueSettings, VENUE_DEFAULTS, VENUE_LIMITS} from '../shared/venue-config.js';
import {b64urlEncode} from './webpush.js';

const ORIGIN = 'https://deo.test';
const GUEST = {'X-Deo-Guest': '1'};
// All fixtures are fictional: example.net addresses, invented names.
class Actor {
  constructor(env, user, email, ip = '203.0.113.10') { this.env = env; this.user = user; this.email = email; this.jar = new Map(); this.ip = ip; }
  async call(path, method = 'GET', body, extra = {}) {
    const headers = {'Content-Type': 'application/json', Origin: ORIGIN, 'cf-connecting-ip': this.ip, ...extra};
    if (this.user) { headers['oai-authenticated-user-id'] = this.user; headers['oai-authenticated-user-email'] = this.email; }
    if (this.jar.size) headers.Cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
    if (this.jar.has('csrftoken')) headers['X-CSRFToken'] = this.jar.get('csrftoken');
    for (const [k, v] of Object.entries(headers)) if (v === null) delete headers[k];
    const response = await handleApi(new Request(ORIGIN + path, {method, headers, ...(body !== undefined ? {body: JSON.stringify(body)} : {})}), this.env);
    for (const line of response.headers.getSetCookie()) { const [kv] = line.split(';'); const i = kv.indexOf('='); this.jar.set(kv.slice(0, i), kv.slice(i + 1)); }
    const text = await response.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    return {status: response.status, data, headers: response.headers};
  }
  get(p) { return this.call(p); }
  post(p, b = {}, extra) { return this.call(p, 'POST', b, extra); }
  patch(p, b = {}) { return this.call(p, 'PATCH', b); }
}
const ok = (r, status = 200) => { assert.equal(r.status, status, JSON.stringify(r.data)); return r.data; };

async function venue() {
  const db = new TestD1(), env = {DB: db};
  const owner = new Actor(env, 'owner-1', 'owner@example.net'), waiter = new Actor(env, 'waiter-1', 'waiter@example.net'), waiter2 = new Actor(env, 'waiter-2', 'waiter2@example.net');
  for (const a of [owner, waiter, waiter2]) await a.get('/api/v1/auth/session');
  const org = ok(await owner.post('/api/v1/organizations', {name: 'Кафе «Тестовое»'}), 201);
  const menu = ok(await owner.post('/api/v1/menus', {organization: org.id, title: 'Меню', categories: [{title: 'Еда', items: [
    {title: 'Плов', price: '333.67', image_url: '', available: true},
    {title: 'Чай', price: '50', image_url: '', available: true},
    {title: 'Самса', price: '80', image_url: '', available: false},
  ]}]}), 201);
  ok(await owner.post(`/api/v1/menus/${menu.id}/publish`));
  const base = `/api/v1/venue/${org.id}`;
  ok(await owner.get(`${base}/setup`));
  ok(await owner.post(`${base}/zones`, {name: 'Зал'}));
  let setup = ok(await owner.post(`${base}/zones`, {name: 'Терраса'}));
  const [hall, terrace] = setup.zones.map(z => z.id);
  ok(await owner.post(`${base}/tables`, {zone_id: hall, names: ['Стол 1', 'Стол 2']}));
  setup = ok(await owner.post(`${base}/tables`, {zone_id: terrace, name: 'Терраса 1'}));
  setup = ok(await owner.patch(`${base}/settings`, {menu_id: menu.id}));
  const token = name => setup.tables.find(t => t.name === name).guest_url.split('/g/')[1];
  const invite = async (actor, zones, role = 'waiter', name = '') => {
    const inv = ok(await owner.post(`${base}/invitations`, {role, display_name: name, zone_ids: zones}), 201);
    return ok(await actor.post('/api/v1/venue/invitations/accept', {token: inv.url.split('/invite/')[1]}));
  };
  await invite(waiter, [hall], 'waiter', 'Айбек');
  await invite(waiter2, [hall, terrace], 'waiter', 'Нурлан');
  const guest = (ip) => new Actor(env, null, null, ip);
  return {db, env, owner, waiter, waiter2, org, menu, base, hall, terrace, token, setup, guest, invite, sql: (q, ...v) => db.sqlite.prepare(q).run(...v), one: (q, ...v) => db.sqlite.prepare(q).get(...v), all: (q, ...v) => db.sqlite.prepare(q).all(...v)};
}
async function seat(v, tableName = 'Стол 1', g = v.guest()) {
  const state = await g.post(`/api/v1/guest/${v.token(tableName)}/visit`, {}, GUEST);
  assert.ok([200, 201].includes(state.status), JSON.stringify(state.data));
  const visit = v.one("SELECT v.* FROM venue_visits v JOIN venue_tables t ON t.id=v.table_id WHERE t.name=? AND v.closed_at IS NULL", tableName);
  return {g, state: state.data, visit};
}
const typeId = (state, kind) => state.call_types.find(t => t.kind === kind).id;

/* ---------------------------------------------------------------- unit */

test('money: equal split distributes the remainder deterministically and exactly', () => {
  assert.deepEqual(splitEqual(120000, 4), [30000, 30000, 30000, 30000]);
  assert.deepEqual(splitEqual(100100, 3), [33367, 33367, 33366]);
  assert.deepEqual(splitEqual(1, 3), [1, 0, 0]);
  assert.deepEqual(splitEqual(0, 2), [0, 0]);
  assert.deepEqual(splitEqual(999, 1), [999]);
  for (const [total, n] of [[100101, 7], [1, 50], [987654321, 13]]) assert.equal(splitEqual(total, n).reduce((a, b) => a + b, 0), total);
  for (const bad of [0, 51, 2.5, -1]) assert.throws(() => splitEqual(100, bad), RangeError);
  assert.throws(() => splitEqual(1.5, 2), RangeError);
  assert.throws(() => splitEqual(-1, 2), RangeError);
  assert.throws(() => assertCents(Number.MAX_SAFE_INTEGER + 1), RangeError);
});
test('money: formatting and line totals avoid floating point', () => {
  assert.equal(formatSom(100100), '1 001 сом');
  assert.equal(formatSom(33367), '333,67 сом');
  assert.equal(formatSom(5), '0,05 сом');
  assert.equal(formatSom(123456789), '1 234 567,89 сом');
  assert.equal(lineTotal(33367, 3), 100101);
  assert.throws(() => lineTotal(100, 0), RangeError);
  assert.throws(() => lineTotal(10.5, 1), RangeError);
});
test('settings: owner overrides are bounded, unknown or invalid values fall back', () => {
  assert.deepEqual(venueSettings(null), {...VENUE_DEFAULTS});
  assert.equal(venueSettings({abandon_after_min: 30}).abandon_after_min, 30);
  assert.equal(venueSettings({abandon_after_min: 1}).abandon_after_min, VENUE_DEFAULTS.abandon_after_min);
  assert.equal(venueSettings({call_renotify_sec: '60'}).call_renotify_sec, VENUE_DEFAULTS.call_renotify_sec);
  assert.equal(venueSettings({timezone: 'Europe/Moscow'}).timezone, 'Asia/Bishkek');
});

/* --------------------------------------------------------- integration */

test('full service cycle: scan → claim → call → order → split → close → history and analytics', async () => {
  const v = await venue();
  ok(await v.waiter.post(`${v.base}/shift/start`));
  const {g, state} = await seat(v);
  assert.equal(state.visit.status, 'waiting');
  assert.equal(state.organization.name, 'Кафе «Тестовое»');
  assert.match(g.jar.get('__Host-deo_guest'), /^[A-Za-z0-9_-]{43}$/);
  let board = ok(await v.waiter.get(`${v.base}/board`));
  assert.equal(board.visits.length, 1);
  const visit = board.visits[0];
  assert.equal(board.tables.find(t => t.id === visit.table_id).visit_id, visit.id);
  // Unchanged poll is cheap and says so.
  assert.equal(ok(await v.waiter.get(`${v.base}/board?since=${board.version}`)).unchanged, true);
  ok(await v.waiter.post(`${v.base}/visits/${visit.id}/claim`));
  const call = ok(await g.post(`/api/v1/guest/${v.token('Стол 1')}/calls`, {call_type_id: typeId(state, 'waiter')}, GUEST), 201);
  assert.equal(call.calls[0].status, 'sent');
  assert.equal(call.visit.waiter_name, 'Айбек');
  board = ok(await v.waiter.get(`${v.base}/board`));
  const callId = board.visits[0].calls[0].id;
  ok(await v.waiter.post(`${v.base}/calls/${callId}/accept`));
  assert.equal(ok(await g.get(`/api/v1/guest/${v.token('Стол 1')}/state`)).calls[0].status, 'accepted');
  ok(await v.waiter.post(`${v.base}/calls/${callId}/done`));
  assert.equal(ok(await g.get(`/api/v1/guest/${v.token('Стол 1')}/state`)).calls[0].status, 'done');
  const menu = ok(await v.waiter.get(`${v.base}/menu`)).menu;
  assert.equal(menu.categories[0].items[0].price_cents, 33367);
  let detail = ok(await v.waiter.post(`${v.base}/visits/${visit.id}/items`, {category: 0, item: 0, quantity: 3, expect_title: 'Плов', expect_price_cents: 33367}), 201);
  assert.equal(detail.bill.total_cents, 100101);
  // Menu price change after adding must not alter the stored line.
  const draft = ok(await v.owner.get(`/api/v1/menus/${v.menu.id}`));
  draft.categories[0].items[0].price = '999.00';
  ok(await v.owner.patch(`/api/v1/menus/${v.menu.id}`, {categories: draft.categories, if_updated_at: draft.updated_at}));
  ok(await v.owner.post(`/api/v1/menus/${v.menu.id}/publish`));
  detail = ok(await v.waiter.patch(`${v.base}/visits/${visit.id}`, {guest_count: 3}));
  assert.equal(detail.bill.total_cents, 100101);
  assert.deepEqual(detail.bill.shares, [33367, 33367, 33367]);
  const guestView = ok(await g.get(`/api/v1/guest/${v.token('Стол 1')}/state?guests=4`));
  assert.deepEqual(guestView.bill.shares, [25026, 25025, 25025, 25025]);
  assert.equal(guestView.bill.items[0].title, 'Плов');
  // Stale index after a price change is refused rather than guessed.
  assert.equal((await v.waiter.post(`${v.base}/visits/${visit.id}/items`, {category: 0, item: 0, expect_title: 'Плов', expect_price_cents: 33367})).status, 409);
  assert.equal((await v.waiter.post(`${v.base}/visits/${visit.id}/items`, {category: 0, item: 2})).status, 409, 'unavailable item');
  ok(await g.post(`/api/v1/guest/${v.token('Стол 1')}/calls`, {call_type_id: typeId(state, 'bill')}, GUEST), 201);
  ok(await v.waiter.post(`${v.base}/visits/${visit.id}/close`));
  assert.equal(v.one("SELECT status FROM venue_calls c JOIN venue_call_types t ON t.id=c.call_type_id WHERE t.kind='bill'").status, 'done');
  const after = ok(await g.get(`/api/v1/guest/${v.token('Стол 1')}/state`));
  assert.equal(after.visit.status, 'closed');
  assert.equal((await g.post(`/api/v1/guest/${v.token('Стол 1')}/calls`, {call_type_id: typeId(state, 'waiter')}, GUEST)).status, 410);
  board = ok(await v.owner.get(`${v.base}/board`));
  assert.equal(board.visits.length, 0);
  assert.equal(board.tables.find(t => t.name === 'Стол 1').visit_id, null);
  const history = ok(await v.owner.get(`${v.base}/history`));
  assert.equal(history.results.length, 1);
  assert.equal(history.results[0].total_cents, 100101);
  assert.equal(history.results[0].waiter_name, 'Айбек');
  const stats = ok(await v.owner.get(`${v.base}/analytics?days=1`));
  assert.deepEqual(stats.visits, {opened: 1, served: 1, abandoned: 0, open_now: 0});
  assert.equal(stats.bill_total_cents, 100101);
  assert.equal(stats.calls.total, 2);
  // The bill request was settled by closing the visit: done, but never separately accepted.
  assert.equal(stats.accept_time.count, 1);
  assert.equal(stats.done_time.count, 2);
  assert.equal(stats.by_waiter[0].name, 'Айбек');
  assert.equal(stats.by_zone[0].name, 'Зал');
  const events = ok(await v.owner.get(`${v.base}/visits/${visit.id}`)).events.map(e => e.kind);
  for (const kind of ['visit_opened', 'visit_claimed', 'call_created', 'call_accepted', 'call_done', 'item_added', 'guest_count_set', 'visit_closed']) assert.ok(events.includes(kind), kind);
});

test('analytics formulas: medians, cancelled calls excluded from timings, abandoned counted separately', async () => {
  const v = await venue();
  ok(await v.waiter.post(`${v.base}/shift/start`));
  const a = await seat(v, 'Стол 1'), b = await seat(v, 'Стол 2');
  v.sql("UPDATE venue_visits SET opened_at=? WHERE id=?", new Date(Date.now() - 60000).toISOString(), a.visit.id);
  ok(await v.waiter.post(`${v.base}/visits/${a.visit.id}/claim`));
  const call = ok(await a.g.post(`/api/v1/guest/${v.token('Стол 1')}/calls`, {call_type_id: typeId(a.state, 'waiter')}, GUEST), 201).calls[0];
  v.sql('UPDATE venue_calls SET created_at=? WHERE id=?', new Date(Date.now() - 30000).toISOString(), call.id);
  ok(await v.waiter.post(`${v.base}/calls/${call.id}/accept`));
  const cancelled = ok(await b.g.post(`/api/v1/guest/${v.token('Стол 2')}/calls`, {call_type_id: typeId(b.state, 'bill')}, GUEST), 201).calls[0];
  ok(await b.g.post(`/api/v1/guest/${v.token('Стол 2')}/calls/${cancelled.id}/cancel`, {}, GUEST));
  ok(await v.waiter.post(`${v.base}/visits/${b.visit.id}/close`));
  const stats = ok(await v.owner.get(`${v.base}/analytics?days=7`));
  assert.equal(stats.visits.abandoned, 1);
  assert.equal(stats.visits.open_now, 1);
  assert.equal(stats.calls.cancelled, 1);
  assert.equal(stats.accept_time.count, 1);
  assert.ok(stats.accept_time.avg_sec >= 29 && stats.accept_time.avg_sec <= 32, String(stats.accept_time.avg_sec));
  assert.ok(stats.claim_time.median_sec >= 59 && stats.claim_time.median_sec <= 62);
  assert.equal((await v.owner.get(`${v.base}/analytics?days=3`)).status, 400);
});

test('invitations: one-time, expiring, revocable; manager invites only by owner; owners cannot join as staff', async () => {
  const v = await venue(), base = v.base;
  const newcomer = new Actor(v.env, 'new-1', 'new@example.net'), other = new Actor(v.env, 'new-2', 'other@example.net');
  for (const a of [newcomer, other]) await a.get('/api/v1/auth/session');
  const inv = ok(await v.owner.post(`${base}/invitations`, {role: 'waiter', zone_ids: [v.hall]}), 201);
  const token = inv.url.split('/invite/')[1];
  assert.equal(v.one('SELECT COUNT(*) AS n FROM venue_invitations WHERE token_hash=?', token).n, 0, 'raw token is not stored');
  assert.equal(ok(await newcomer.post('/api/v1/venue/invitations/preview', {token})).status, 'pending');
  ok(await newcomer.post('/api/v1/venue/invitations/accept', {token}));
  assert.equal((await other.post('/api/v1/venue/invitations/accept', {token})).status, 410, 'one-time');
  assert.equal(ok(await other.post('/api/v1/venue/invitations/preview', {token})).status, 'accepted');
  // Expired
  const expired = ok(await v.owner.post(`${base}/invitations`, {role: 'waiter', zone_ids: []}), 201);
  v.sql('UPDATE venue_invitations SET expires_at=? WHERE id=?', new Date(Date.now() - 1000).toISOString(), expired.id);
  assert.equal((await other.post('/api/v1/venue/invitations/accept', {token: expired.url.split('/invite/')[1]})).status, 410);
  // Revoked
  const revoked = ok(await v.owner.post(`${base}/invitations`, {role: 'waiter', zone_ids: []}), 201);
  ok(await v.owner.post(`${base}/invitations/${revoked.id}/revoke`));
  assert.equal((await v.owner.post(`${base}/invitations/${revoked.id}/revoke`)).status, 409);
  assert.equal((await other.post('/api/v1/venue/invitations/accept', {token: revoked.url.split('/invite/')[1]})).status, 410);
  // Owner cannot accept into own venue
  const self = ok(await v.owner.post(`${base}/invitations`, {role: 'waiter', zone_ids: []}), 201);
  assert.equal((await v.owner.post('/api/v1/venue/invitations/accept', {token: self.url.split('/invite/')[1]})).status, 409);
  // Malformed and unknown tokens
  assert.equal((await other.post('/api/v1/venue/invitations/accept', {token: 'short'})).status, 400);
  assert.equal((await other.post('/api/v1/venue/invitations/accept', {token: 'A'.repeat(43)})).status, 404);
  // Admin may invite waiters but not managers
  const admin = new Actor(v.env, 'admin-1', 'admin@example.net');
  await admin.get('/api/v1/auth/session');
  v.sql("INSERT INTO memberships (organization_id,user_id,role) VALUES (?,?,'admin')", v.org.id, 'admin-1');
  assert.equal((await admin.post(`${base}/invitations`, {role: 'manager', zone_ids: []})).status, 403);
  ok(await admin.post(`${base}/invitations`, {role: 'waiter', zone_ids: []}), 201);
  assert.equal((await v.owner.post(`${base}/invitations`, {role: 'owner', zone_ids: []})).status, 400);
  assert.equal((await v.owner.post(`${base}/invitations`, {role: 'waiter', zone_ids: [123456]})).status, 400);
  // Accepting without an account is impossible
  assert.equal((await new Actor(v.env, null, null).post('/api/v1/venue/invitations/accept', {token})).status, 401);
  // A user in several venues picks the workspace explicitly
  const workspaces = ok(await v.waiter.get('/api/v1/venue/workspaces'));
  assert.deepEqual(workspaces.map(w => [w.id, w.role]), [[v.org.id, 'waiter']]);
});

test('shifts, transfer and release keep visits, calls and history', async () => {
  const v = await venue();
  assert.equal((await v.waiter.post(`${v.base}/visits/1/claim`)).status, 404);
  const {g, state, visit} = await seat(v);
  assert.equal((await v.waiter.post(`${v.base}/visits/${visit.id}/claim`)).status, 409, 'claim requires a shift');
  ok(await v.waiter.post(`${v.base}/shift/start`));
  ok(await v.waiter.post(`${v.base}/shift/start`), 200);
  assert.equal(v.one('SELECT COUNT(*) AS n FROM venue_shifts WHERE user_id=? AND ended_at IS NULL', 'waiter-1').n, 1, 'idempotent start');
  ok(await v.waiter.post(`${v.base}/visits/${visit.id}/claim`));
  ok(await v.waiter.post(`${v.base}/visits/${visit.id}/items`, {category: 0, item: 1, quantity: 2}), 201);
  const call = ok(await g.post(`/api/v1/guest/${v.token('Стол 1')}/calls`, {call_type_id: typeId(state, 'waiter')}, GUEST), 201).calls[0];
  ok(await v.waiter.post(`${v.base}/calls/${call.id}/accept`));
  // Transfer to a colleague who is not on shift fails; on shift succeeds.
  assert.equal((await v.waiter.post(`${v.base}/visits/${visit.id}/transfer`, {to: 'waiter-2'})).status, 409);
  ok(await v.waiter2.post(`${v.base}/shift/start`));
  ok(await v.waiter.post(`${v.base}/visits/${visit.id}/transfer`, {to: 'waiter-2'}));
  assert.equal(v.one('SELECT waiter_id FROM venue_visits WHERE id=?', visit.id).waiter_id, 'waiter-2');
  assert.equal((await v.waiter.post(`${v.base}/visits/${visit.id}/items`, {category: 0, item: 1})).status, 403, 'former waiter loses operations');
  // Ending a shift with active visits requires a decision.
  const blocked = await v.waiter2.post(`${v.base}/shift/end`);
  assert.equal(blocked.status, 409);
  assert.equal(blocked.data.code, 'active_visits');
  assert.equal(blocked.data.count, 1);
  ok(await v.waiter2.post(`${v.base}/shift/end`, {mode: 'release'}));
  const row = v.one('SELECT status,waiter_id FROM venue_visits WHERE id=?', visit.id);
  assert.deepEqual({...row}, {status: 'waiting', waiter_id: null});
  assert.equal(v.one('SELECT status FROM venue_calls WHERE id=?', call.id).status, 'sent', 'accepted call returns to the queue');
  assert.equal(v.one("SELECT COUNT(*) AS n FROM venue_order_items WHERE visit_id=? AND status='active'", visit.id).n, 1, 'order kept');
  // Shift end with transfer: target must cover the zone.
  ok(await v.waiter.post(`${v.base}/visits/${visit.id}/claim`));
  assert.equal((await v.waiter.post(`${v.base}/shift/end`, {mode: 'transfer', to: 'owner-1'})).status, 409, 'target off shift');
  ok(await v.owner.post(`${v.base}/shift/start`));
  ok(await v.waiter.post(`${v.base}/shift/end`, {mode: 'transfer', to: 'owner-1'}));
  assert.equal(v.one('SELECT waiter_id FROM venue_visits WHERE id=?', visit.id).waiter_id, 'owner-1');
  // Release by the current waiter
  ok(await v.owner.post(`${v.base}/visits/${visit.id}/release`));
  assert.equal(v.one('SELECT status FROM venue_visits WHERE id=?', visit.id).status, 'waiting');
  const kinds = v.all('SELECT kind FROM venue_events WHERE visit_id=? ORDER BY id', visit.id).map(e => e.kind);
  assert.ok(kinds.includes('visit_transferred') && kinds.includes('visit_released'));
  // Waiters cannot start a shift without an assigned zone.
  const lonely = new Actor(v.env, 'waiter-3', 'w3@example.net');
  await lonely.get('/api/v1/auth/session');
  await v.invite(lonely, []);
  assert.equal((await lonely.post(`${v.base}/shift/start`)).status, 409);
});

test('closing: open non-bill calls block unless forced; waiting visits can be dismissed', async () => {
  const v = await venue();
  ok(await v.waiter.post(`${v.base}/shift/start`));
  const {g, state, visit} = await seat(v);
  ok(await v.waiter.post(`${v.base}/visits/${visit.id}/claim`));
  ok(await g.post(`/api/v1/guest/${v.token('Стол 1')}/calls`, {call_type_id: typeId(state, 'waiter')}, GUEST), 201);
  const blocked = await v.waiter.post(`${v.base}/visits/${visit.id}/close`);
  assert.equal(blocked.status, 409);
  assert.equal(blocked.data.code, 'open_calls');
  ok(await v.waiter.post(`${v.base}/visits/${visit.id}/close`, {force: true}));
  assert.equal(v.one("SELECT status,cancel_reason FROM venue_calls WHERE visit_id=?", visit.id).cancel_reason, 'visit_closed');
  assert.equal((await v.waiter.post(`${v.base}/visits/${visit.id}/close`)).status, 409);
  // Dismiss a false scan
  const second = await seat(v, 'Стол 2');
  ok(await v.waiter.post(`${v.base}/visits/${second.visit.id}/close`));
  const row = v.one('SELECT status,close_reason FROM venue_visits WHERE id=?', second.visit.id);
  assert.deepEqual({...row}, {status: 'abandoned', close_reason: 'dismissed'});
  // A waiter from another zone cannot dismiss a terrace scan
  const terrace = await seat(v, 'Терраса 1');
  assert.equal((await v.waiter.post(`${v.base}/visits/${terrace.visit.id}/close`)).status, 404);
});

test('order corrections: quantity with optimistic version, void with reason, audit events', async () => {
  const v = await venue();
  ok(await v.waiter.post(`${v.base}/shift/start`));
  const {visit} = await seat(v);
  ok(await v.waiter.post(`${v.base}/visits/${visit.id}/claim`));
  const item = ok(await v.waiter.post(`${v.base}/visits/${visit.id}/items`, {category: 0, item: 1, quantity: 2}), 201).items[0];
  assert.equal(item.total_cents, 10000);
  assert.equal((await v.waiter.patch(`${v.base}/items/${item.id}`, {quantity: 3, if_updated_at: 'stale'})).status, 409);
  assert.equal((await v.waiter.patch(`${v.base}/items/${item.id}`, {quantity: 0, if_updated_at: item.updated_at})).status, 400);
  const changed = ok(await v.waiter.patch(`${v.base}/items/${item.id}`, {quantity: 3, if_updated_at: item.updated_at}));
  assert.equal(changed.bill.total_cents, 15000);
  const voided = ok(await v.waiter.post(`${v.base}/items/${item.id}/void`, {reason: 'Гость передумал'}));
  assert.equal(voided.bill.total_cents, 0);
  assert.equal(voided.items[0].status, 'void');
  assert.equal((await v.waiter.post(`${v.base}/items/${item.id}/void`, {})).status, 409);
  const events = v.all("SELECT kind,data_json FROM venue_events WHERE visit_id=? AND kind LIKE 'item_%' ORDER BY id", visit.id);
  assert.deepEqual(events.map(e => e.kind), ['item_added', 'item_quantity_changed', 'item_voided']);
  assert.equal(JSON.parse(events[1].data_json).before, 2);
  assert.equal(JSON.parse(events[2].data_json).reason, 'Гость передумал');
});

test('guest: stale tab cannot reopen a closed table; explicit restart can; join shares the visit', async () => {
  const v = await venue();
  ok(await v.waiter.post(`${v.base}/shift/start`));
  const first = await seat(v);
  const companion = await seat(v, 'Стол 1', v.guest('203.0.113.11'));
  assert.equal(companion.visit.id, first.visit.id, 'second phone joins the open visit');
  assert.notEqual(companion.g.jar.get('__Host-deo_guest'), first.g.jar.get('__Host-deo_guest'));
  ok(await v.waiter.post(`${v.base}/visits/${first.visit.id}/claim`));
  ok(await v.waiter.post(`${v.base}/visits/${first.visit.id}/close`));
  const stale = ok(await first.g.post(`/api/v1/guest/${v.token('Стол 1')}/visit`, {}, GUEST));
  assert.equal(stale.visit.status, 'closed');
  assert.equal(v.one('SELECT COUNT(*) AS n FROM venue_visits WHERE closed_at IS NULL').n, 0);
  const fresh = ok(await first.g.post(`/api/v1/guest/${v.token('Стол 1')}/visit`, {restart: true}, GUEST), 201);
  assert.equal(fresh.visit.status, 'waiting');
  assert.equal(v.one('SELECT COUNT(*) AS n FROM venue_visits WHERE closed_at IS NULL').n, 1);
  // Without a cookie the guest only sees the table, never someone else's visit.
  const stranger = ok(await v.guest('198.51.100.1').get(`/api/v1/guest/${v.token('Стол 1')}/state`));
  assert.equal(stranger.visit, null);
  assert.equal(stranger.bill, null);
  // Guest menu exposes public menu data only.
  const menu = ok(await first.g.get(`/api/v1/guest/${v.token('Стол 1')}/menu`)).menu;
  assert.equal(menu.categories[0].items[0].price, '333.67');
  assert.equal('price_cents' in menu.categories[0].items[0], false);
});

test('maintenance: abandoned scans free the table; unaccepted calls re-notify and escalate', async () => {
  const v = await venue();
  const lost = await seat(v, 'Стол 2');
  const past = ms => new Date(Date.now() - ms).toISOString();
  v.sql('UPDATE venue_visits SET last_activity_at=? WHERE id=?', past(25 * 60000), lost.visit.id);
  v.sql('UPDATE venue_state SET maintained_at=NULL');
  let board = ok(await v.owner.get(`${v.base}/board`));
  assert.equal(board.visits.length, 0);
  assert.deepEqual({...v.one('SELECT status,close_reason FROM venue_visits WHERE id=?', lost.visit.id)}, {status: 'abandoned', close_reason: 'timeout'});
  assert.equal(v.one("SELECT COUNT(*) AS n FROM venue_events WHERE kind='visit_abandoned'").n, 1);
  // A visit with a guest heartbeat or a call is not abandoned.
  const kept = await seat(v, 'Стол 1');
  const call = ok(await kept.g.post(`/api/v1/guest/${v.token('Стол 1')}/calls`, {call_type_id: typeId(kept.state, 'waiter')}, GUEST), 201).calls[0];
  v.sql('UPDATE venue_visits SET last_activity_at=? WHERE id=?', past(60 * 60000), kept.visit.id);
  v.sql('UPDATE venue_calls SET created_at=?,notified_at=? WHERE id=?', past(200000), past(100000), call.id);
  v.sql('UPDATE venue_state SET maintained_at=NULL');
  const before = board.version;
  board = ok(await v.owner.get(`${v.base}/board`));
  assert.equal(board.visits.length, 1, 'visit with an active call stays open');
  assert.ok(board.version > before);
  const row = v.one('SELECT notify_count,escalated_at FROM venue_calls WHERE id=?', call.id);
  assert.equal(row.notify_count, 2);
  assert.ok(row.escalated_at);
  assert.ok(board.alerts.some(a => a.kind === 'call_escalated'));
  assert.ok(board.alerts.some(a => a.kind === 'zone_unstaffed' && a.zone_id === v.hall));
  assert.equal(v.one("SELECT COUNT(*) AS n FROM venue_events WHERE kind='call_escalated'").n, 1);
  // Throttle: an immediate second poll does not re-notify again.
  ok(await v.owner.get(`${v.base}/board`));
  assert.equal(v.one('SELECT notify_count FROM venue_calls WHERE id=?', call.id).notify_count, 2);
  // Guest sees an honest delay flag, no ETA.
  const guestState = ok(await kept.g.get(`/api/v1/guest/${v.token('Стол 1')}/state`));
  assert.equal(guestState.calls[0].delayed, true);
  assert.equal(guestState.visit.status, 'waiting');
  // Notify cap
  v.sql('UPDATE venue_calls SET notify_count=?,notified_at=? WHERE id=?', VENUE_DEFAULTS.call_max_notify, past(1000000), call.id);
  v.sql('UPDATE venue_state SET maintained_at=NULL');
  ok(await v.owner.get(`${v.base}/board`));
  assert.equal(v.one('SELECT notify_count FROM venue_calls WHERE id=?', call.id).notify_count, VENUE_DEFAULTS.call_max_notify);
  // Stale serving visit is flagged, never auto-closed.
  ok(await v.owner.post(`${v.base}/shift/start`));
  ok(await v.owner.post(`${v.base}/visits/${kept.visit.id}/claim`));
  v.sql('UPDATE venue_visits SET last_activity_at=? WHERE id=?', past(4 * 3600000), kept.visit.id);
  v.sql('UPDATE venue_state SET maintained_at=NULL');
  board = ok(await v.owner.get(`${v.base}/board`));
  assert.equal(board.visits[0].stale, true);
  assert.equal(board.visits[0].status, 'serving');
  assert.ok(board.alerts.some(a => a.kind === 'visit_stale'));
});

test('zone visibility: waiters see only their zones and their own tables', async () => {
  const v = await venue();
  await seat(v, 'Стол 1');
  const terrace = await seat(v, 'Терраса 1');
  const hallBoard = ok(await v.waiter.get(`${v.base}/board`));
  assert.deepEqual(hallBoard.zones.map(z => z.name), ['Зал']);
  assert.deepEqual(hallBoard.tables.map(t => t.name).sort(), ['Стол 1', 'Стол 2']);
  assert.equal(hallBoard.visits.length, 1);
  assert.equal(hallBoard.alerts.length, 0, 'alerts are for supervisors');
  assert.equal((await v.waiter.get(`${v.base}/visits/${terrace.visit.id}`)).status, 404);
  ok(await v.waiter.post(`${v.base}/shift/start`));
  assert.equal((await v.waiter.post(`${v.base}/visits/${terrace.visit.id}/claim`)).status, 404);
  const both = ok(await v.waiter2.get(`${v.base}/board`));
  assert.equal(both.visits.length, 2);
  assert.equal(ok(await v.owner.get(`${v.base}/board`)).visits.length, 2);
});

test('push: new visit notifies on-shift zone staff; gone subscriptions are removed', async () => {
  const v = await venue();
  const pair = await crypto.subtle.generateKey({name: 'ECDSA', namedCurve: 'P-256'}, true, ['sign']);
  v.env.VAPID_PUBLIC_KEY = b64urlEncode(await crypto.subtle.exportKey('raw', pair.publicKey));
  v.env.VAPID_PRIVATE_KEY = (await crypto.subtle.exportKey('jwk', pair.privateKey)).d;
  v.env.VAPID_SUBJECT = 'mailto:ops@example.net';
  const ua = await crypto.subtle.generateKey({name: 'ECDH', namedCurve: 'P-256'}, true, ['deriveBits']);
  const keys = {p256dh: b64urlEncode(await crypto.subtle.exportKey('raw', ua.publicKey)), auth: b64urlEncode(crypto.getRandomValues(new Uint8Array(16)))};
  ok(await v.waiter.post(`${v.base}/shift/start`));
  ok(await v.waiter.post(`${v.base}/push/subscribe`, {subscription: {endpoint: 'https://fcm.googleapis.com/fcm/send/w1', keys}}), 201);
  ok(await v.waiter2.post(`${v.base}/push/subscribe`, {subscription: {endpoint: 'https://fcm.googleapis.com/fcm/send/w2', keys}}), 201);
  assert.equal((await v.waiter.post(`${v.base}/push/subscribe`, {subscription: {endpoint: 'http://insecure.example.net', keys}})).status, 400);
  const sent = [], original = globalThis.fetch;
  globalThis.fetch = async url => { sent.push(String(url)); return new Response(null, {status: String(url).endsWith('w1') ? 201 : 410}); };
  try {
    await seat(v, 'Стол 1');
    assert.deepEqual(sent, ['https://fcm.googleapis.com/fcm/send/w1'], 'only on-shift zone staff (waiter-2 is off shift)');
    ok(await v.waiter2.post(`${v.base}/shift/start`));
    sent.length = 0;
    await seat(v, 'Стол 2');
    assert.deepEqual(sent.sort(), ['https://fcm.googleapis.com/fcm/send/w1', 'https://fcm.googleapis.com/fcm/send/w2']);
    assert.equal(v.one('SELECT COUNT(*) AS n FROM venue_push_subscriptions WHERE endpoint=?', 'https://fcm.googleapis.com/fcm/send/w2').n, 0, '410 removes subscription');
    assert.equal(ok(await v.owner.get('/api/v1/venue/push-key')).public_key, v.env.VAPID_PUBLIC_KEY);
  } finally { globalThis.fetch = original; }
});

/* --------------------------------------------------------- concurrency */

test('concurrency: two waiters claim one table → exactly one wins', async () => {
  const v = await venue();
  ok(await v.waiter.post(`${v.base}/shift/start`));
  ok(await v.waiter2.post(`${v.base}/shift/start`));
  const {visit} = await seat(v);
  const results = await Promise.all([v.waiter.post(`${v.base}/visits/${visit.id}/claim`), v.waiter2.post(`${v.base}/visits/${visit.id}/claim`)]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  assert.equal(v.one("SELECT COUNT(*) AS n FROM venue_events WHERE kind='visit_claimed'").n, 1);
});
test('concurrency: parallel scans create one visit; repeated calls create one active call', async () => {
  const v = await venue();
  const guests = [v.guest('203.0.113.1'), v.guest('203.0.113.2'), v.guest('203.0.113.3')];
  const results = await Promise.all(guests.map(g => g.post(`/api/v1/guest/${v.token('Стол 1')}/visit`, {}, GUEST)));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 200, 201]);
  assert.equal(v.one('SELECT COUNT(*) AS n FROM venue_visits').n, 1);
  assert.equal(v.one("SELECT COUNT(*) AS n FROM venue_events WHERE kind='visit_opened'").n, 1);
  const type = typeId(results[0].data, 'waiter');
  const calls = await Promise.all(guests.map(g => g.post(`/api/v1/guest/${v.token('Стол 1')}/calls`, {call_type_id: type}, GUEST)));
  assert.deepEqual(calls.map(r => r.status).sort(), [200, 200, 201]);
  assert.equal(v.one("SELECT COUNT(*) AS n FROM venue_calls WHERE status='sent'").n, 1);
  // A different call type coexists.
  ok(await guests[0].post(`/api/v1/guest/${v.token('Стол 1')}/calls`, {call_type_id: typeId(results[0].data, 'bill')}, GUEST), 201);
  assert.equal(v.one("SELECT COUNT(*) AS n FROM venue_calls WHERE status='sent'").n, 2);
});
test('concurrency: two edits of one item with the same version → one succeeds', async () => {
  const v = await venue();
  ok(await v.waiter.post(`${v.base}/shift/start`));
  const {visit} = await seat(v);
  ok(await v.waiter.post(`${v.base}/visits/${visit.id}/claim`));
  const item = ok(await v.waiter.post(`${v.base}/visits/${visit.id}/items`, {category: 0, item: 1}), 201).items[0];
  await new Promise(r => setTimeout(r, 2));
  const results = await Promise.all([4, 7].map(q => v.waiter.patch(`${v.base}/items/${item.id}`, {quantity: q, if_updated_at: item.updated_at})));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  assert.equal(v.one("SELECT COUNT(*) AS n FROM venue_events WHERE kind='item_quantity_changed'").n, 1);
});
test('concurrency: close vs add item and shift end vs call accept stay consistent', async () => {
  const v = await venue();
  ok(await v.waiter.post(`${v.base}/shift/start`));
  const {g, state, visit} = await seat(v);
  ok(await v.waiter.post(`${v.base}/visits/${visit.id}/claim`));
  const [closed, added] = await Promise.all([
    v.waiter.post(`${v.base}/visits/${visit.id}/close`, {force: true}),
    v.waiter.post(`${v.base}/visits/${visit.id}/items`, {category: 0, item: 1}),
  ]);
  assert.equal(closed.status, 200);
  const items = v.one("SELECT COUNT(*) AS n FROM venue_order_items WHERE visit_id=?", visit.id).n;
  assert.ok((added.status === 201 && items === 1) || (added.status === 409 && items === 0), `${added.status}/${items}`);
  assert.equal(v.one('SELECT status FROM venue_visits WHERE id=?', visit.id).status, 'closed');
  // Shift end racing a call accept: never an accepted call on a visit without a waiter.
  const second = await seat(v, 'Стол 2');
  ok(await v.waiter.post(`${v.base}/visits/${second.visit.id}/claim`));
  const call = ok(await second.g.post(`/api/v1/guest/${v.token('Стол 2')}/calls`, {call_type_id: typeId(state, 'waiter')}, GUEST), 201).calls[0];
  await Promise.all([v.waiter.post(`${v.base}/shift/end`, {mode: 'release'}), v.waiter.post(`${v.base}/calls/${call.id}/accept`)]);
  const row = v.one('SELECT v.status,v.waiter_id,c.status AS call_status FROM venue_visits v JOIN venue_calls c ON c.visit_id=v.id WHERE v.id=?', second.visit.id);
  if (row.waiter_id === null) assert.equal(row.call_status, 'sent', JSON.stringify(row));
  assert.equal(v.one("SELECT COUNT(*) AS n FROM venue_shifts WHERE user_id='waiter-1' AND ended_at IS NULL").n, 0);
  void g;
});
test('concurrency: claim racing shift end never leaves an off-shift waiter holding a table', async () => {
  for (let round = 0; round < 5; round++) {
    const v = await venue();
    ok(await v.waiter.post(`${v.base}/shift/start`));
    const {visit} = await seat(v);
    const order = round % 2 ? [v.waiter.post(`${v.base}/visits/${visit.id}/claim`), v.waiter.post(`${v.base}/shift/end`)] : [v.waiter.post(`${v.base}/shift/end`), v.waiter.post(`${v.base}/visits/${visit.id}/claim`)];
    await Promise.all(order);
    const row = v.one('SELECT status,waiter_id FROM venue_visits WHERE id=?', visit.id);
    const open = v.one("SELECT COUNT(*) AS n FROM venue_shifts WHERE user_id='waiter-1' AND ended_at IS NULL").n;
    assert.ok(!(row.status === 'serving' && open === 0), `round ${round}: ${JSON.stringify(row)} open=${open}`);
  }
});

/* ------------------------------------------------------------ security */

test('security: organization isolation for board, visits, items, calls, setup and QR', async () => {
  const a = await venue();
  // Second organization in the same database
  const intruder = new Actor(a.env, 'intruder', 'intruder@example.net');
  await intruder.get('/api/v1/auth/session');
  const otherOrg = ok(await intruder.post('/api/v1/organizations', {name: 'Чужое кафе'}), 201);
  ok(await intruder.get(`/api/v1/venue/${otherOrg.id}/setup`));
  ok(await a.waiter.post(`${a.base}/shift/start`));
  const {visit} = await seat(a);
  ok(await a.waiter.post(`${a.base}/visits/${visit.id}/claim`));
  const item = ok(await a.waiter.post(`${a.base}/visits/${visit.id}/items`, {category: 0, item: 1}), 201).items[0];
  const table = a.setup.tables[0];
  for (const [method, path] of [
    ['GET', `${a.base}/board`], ['GET', `${a.base}/setup`], ['GET', `${a.base}/visits/${visit.id}`], ['GET', `${a.base}/tables/${table.id}/qr`],
    ['GET', `${a.base}/history`], ['GET', `${a.base}/analytics`], ['POST', `${a.base}/visits/${visit.id}/close`], ['POST', `${a.base}/zones`],
  ]) assert.equal((await intruder.call(path, method, method === 'POST' ? {name: 'x', force: true} : undefined)).status, 404, `${method} ${path}`);
  // Cross-org object ids through the intruder's own org
  const own = `/api/v1/venue/${otherOrg.id}`;
  ok(await intruder.post(`${own}/shift/start`));
  for (const [method, path, body] of [
    ['GET', `${own}/visits/${visit.id}`], ['POST', `${own}/visits/${visit.id}/claim`, {}], ['PATCH', `${own}/items/${item.id}`, {quantity: 9, if_updated_at: item.updated_at}],
    ['POST', `${own}/items/${item.id}/void`, {}], ['POST', `${own}/calls/1/accept`, {}], ['PATCH', `${own}/tables/${table.id}`, {name: 'Взлом'}], ['GET', `${own}/tables/${table.id}/qr`],
    ['PATCH', `${own}/staff/waiter-1`, {status: 'disabled'}], ['PATCH', `${own}/zones/${a.hall}`, {name: 'x'}], ['POST', `${own}/visits/${visit.id}/items`, {category: 0, item: 1}],
  ]) assert.ok([400, 404, 409].includes((await intruder.call(path, method, body)).status), `${method} ${path}`);
  assert.equal(a.one('SELECT quantity FROM venue_order_items WHERE id=?', item.id).quantity, 1);
  assert.equal(a.one('SELECT name FROM venue_tables WHERE id=?', table.id).name, table.name);
  assert.equal(a.one("SELECT status FROM venue_staff WHERE user_id='waiter-1'").status, 'active');
  // Intruder cannot link a foreign menu to own venue
  assert.equal((await intruder.patch(`${own}/settings`, {menu_id: a.menu.id})).status, 400);
});

test('security: waiter role cannot reach management; editor without staff role has no venue access', async () => {
  const v = await venue();
  for (const [method, path, body] of [
    ['GET', `${v.base}/setup`], ['POST', `${v.base}/zones`, {name: 'x'}], ['POST', `${v.base}/tables`, {zone_id: v.hall, name: 'x'}],
    ['PATCH', `${v.base}/staff/waiter-2`, {status: 'disabled'}], ['POST', `${v.base}/invitations`, {role: 'waiter', zone_ids: []}],
    ['PATCH', `${v.base}/settings`, {menu_id: null}], ['GET', `${v.base}/history`], ['GET', `${v.base}/analytics`], ['POST', `${v.base}/call-types`, {name: 'x'}],
  ]) assert.equal((await v.waiter.call(path, method, body)).status, 403, `${method} ${path}`);
  // Waiter accounts never see the organization in the cabinet
  assert.equal(ok(await v.waiter.get('/api/v1/organizations')).length, 0);
  assert.equal((await v.waiter.get(`/api/v1/organizations/${v.org.id}`)).status, 404);
  assert.equal((await v.waiter.get(`/api/v1/menus/${v.menu.id}`)).status, 404);
  const editor = new Actor(v.env, 'editor-1', 'editor@example.net');
  await editor.get('/api/v1/auth/session');
  v.sql("INSERT INTO memberships (organization_id,user_id,role) VALUES (?,?,'editor')", v.org.id, 'editor-1');
  assert.equal((await editor.get(`${v.base}/board`)).status, 404);
  // Manager supervises but does not configure
  const manager = new Actor(v.env, 'manager-1', 'manager@example.net');
  await manager.get('/api/v1/auth/session');
  await v.invite(manager, [], 'manager');
  ok(await manager.get(`${v.base}/history`));
  ok(await manager.get(`${v.base}/analytics`));
  assert.equal((await manager.get(`${v.base}/setup`)).status, 403);
  // Unauthenticated
  assert.equal((await new Actor(v.env, null, null).get(`${v.base}/board`)).status, 401);
  // CSRF still enforced on staff writes
  const raw = new Actor(v.env, 'waiter-1', 'waiter@example.net');
  assert.equal((await raw.post(`${v.base}/shift/start`)).status, 403);
});

test('security: disabling a staff member revokes access immediately and frees their tables', async () => {
  const v = await venue();
  ok(await v.waiter.post(`${v.base}/shift/start`));
  const {visit} = await seat(v);
  ok(await v.waiter.post(`${v.base}/visits/${visit.id}/claim`));
  ok(await v.owner.patch(`${v.base}/staff/waiter-1`, {status: 'disabled'}));
  assert.equal((await v.waiter.get(`${v.base}/board`)).status, 403);
  assert.equal((await v.waiter.post(`${v.base}/visits/${visit.id}/items`, {category: 0, item: 1})).status, 403);
  assert.deepEqual({...v.one('SELECT status,waiter_id FROM venue_visits WHERE id=?', visit.id)}, {status: 'waiting', waiter_id: null});
  assert.equal(v.one("SELECT COUNT(*) AS n FROM venue_shifts WHERE user_id='waiter-1' AND ended_at IS NULL").n, 0);
  assert.equal(ok(await v.waiter.get('/api/v1/venue/workspaces')).length, 0);
  // Re-enabling restores access
  ok(await v.owner.patch(`${v.base}/staff/waiter-1`, {status: 'active'}));
  ok(await v.waiter.get(`${v.base}/board`));
  // Zone reassignment
  ok(await v.owner.patch(`${v.base}/staff/waiter-1`, {zone_ids: [v.terrace]}));
  assert.deepEqual(ok(await v.waiter.get(`${v.base}/board`)).zones.map(z => z.name), ['Терраса']);
  assert.equal((await v.owner.patch(`${v.base}/staff/waiter-1`, {zone_ids: [999]})).status, 400);
});

test('security: guest tokens, cookies, origin checks and rate limits', async () => {
  const v = await venue();
  const {g, state, visit} = await seat(v, 'Стол 1');
  // Guest cookie of table 1 gives nothing on table 2
  const other = ok(await g.get(`/api/v1/guest/${v.token('Стол 2')}/state`));
  assert.equal(other.visit, null);
  assert.equal((await g.post(`/api/v1/guest/${v.token('Стол 2')}/calls`, {call_type_id: typeId(state, 'waiter')}, GUEST)).status, 401);
  // Forged cookie
  const forger = v.guest('198.51.100.9');
  forger.jar.set('__Host-deo_guest', 'A'.repeat(43));
  assert.equal((await forger.post(`/api/v1/guest/${v.token('Стол 1')}/calls`, {call_type_id: typeId(state, 'waiter')}, GUEST)).status, 401);
  // Missing custom header or foreign origin
  assert.equal((await g.post(`/api/v1/guest/${v.token('Стол 1')}/calls`, {call_type_id: typeId(state, 'waiter')})).status, 403);
  assert.equal((await g.post(`/api/v1/guest/${v.token('Стол 1')}/calls`, {call_type_id: typeId(state, 'waiter')}, {...GUEST, Origin: 'https://evil.example'})).status, 403);
  // Token guessing
  assert.equal((await g.get('/api/v1/guest/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/state')).status, 404);
  assert.equal((await g.get('/api/v1/guest/short/state')).status, 404);
  assert.equal((await g.get(`/api/v1/guest/${v.token('Стол 1')}x/state`)).status, 404);
  // Rotated link stops working
  const table = v.setup.tables.find(t => t.name === 'Стол 2');
  const oldToken = v.token('Стол 2');
  ok(await v.owner.post(`${v.base}/tables/${table.id}/rotate`));
  assert.equal((await g.get(`/api/v1/guest/${oldToken}/state`)).status, 404);
  // Calls of a foreign call type id
  assert.equal((await g.post(`/api/v1/guest/${v.token('Стол 1')}/calls`, {call_type_id: 12345}, GUEST)).status, 400);
  // Cancel only own sent call
  assert.equal((await g.post(`/api/v1/guest/${v.token('Стол 1')}/calls/999/cancel`, {}, GUEST)).status, 409);
  // Rate limit on calls per guest token (a created call materialises the counter row)
  await g.post(`/api/v1/guest/${v.token('Стол 1')}/calls`, {call_type_id: typeId(state, 'waiter')}, GUEST);
  v.sql("UPDATE rate_limits SET attempts=? WHERE 1", VENUE_LIMITS.guest_calls_per_token_hour);
  assert.equal((await g.post(`/api/v1/guest/${v.token('Стол 1')}/calls`, {call_type_id: typeId(state, 'bill')}, GUEST)).status, 429);
  // Guest view never contains staff emails or other tables
  const view = JSON.stringify(ok(await g.get(`/api/v1/guest/${v.token('Стол 1')}/state`)));
  assert.equal(/example\.net|Стол 2|Терраса/.test(view), false, view);
  void visit;
});

test('security: subscriptions — waiter plan irrelevant, owner plan gates the venue', async () => {
  const v = await venue();
  const past = new Date(Date.now() - 86400000).toISOString();
  v.sql("UPDATE subscriptions SET expires_at=?,status='trial' WHERE user_id='waiter-1'", past);
  ok(await v.waiter.post(`${v.base}/shift/start`));
  const {visit} = await seat(v);
  ok(await v.waiter.post(`${v.base}/visits/${visit.id}/claim`));
  v.sql("UPDATE subscriptions SET status='suspended' WHERE user_id='owner-1'");
  assert.equal((await v.waiter.post(`${v.base}/visits/${visit.id}/items`, {category: 0, item: 1})).status, 402);
  ok(await v.waiter.get(`${v.base}/board`), 200);
  assert.equal((await v.guest('198.51.100.5').post(`/api/v1/guest/${v.token('Стол 2')}/visit`, {}, GUEST)).status, 402);
});

test('setup validation: limits, deactivation guards, QR and call types', async () => {
  const v = await venue();
  const {visit} = await seat(v);
  const table = v.setup.tables.find(t => t.name === 'Стол 1');
  assert.equal((await v.owner.patch(`${v.base}/tables/${table.id}`, {active: false})).status, 409);
  assert.equal((await v.owner.patch(`${v.base}/zones/${v.hall}`, {active: false})).status, 409);
  ok(await v.owner.patch(`${v.base}/tables/${v.setup.tables.find(t => t.name === 'Стол 2').id}`, {active: false}));
  const qr = await v.owner.get(`${v.base}/tables/${table.id}/qr`);
  assert.equal(qr.status, 200);
  assert.match(qr.headers.get('content-type'), /image\/svg\+xml/);
  assert.equal((await v.owner.post(`${v.base}/tables`, {zone_id: v.hall, names: []})).status, 400);
  assert.equal((await v.owner.post(`${v.base}/tables`, {zone_id: v.hall, name: ''})).status, 400);
  const setup = ok(await v.owner.post(`${v.base}/call-types`, {name: 'Принести воды', icon: 'droplet'}));
  const water = setup.call_types.find(c => c.name === 'Принести воды');
  assert.equal(water.kind, 'custom');
  assert.equal((await v.owner.post(`${v.base}/call-types`, {name: 'x', icon: 'skull'})).status, 400);
  ok(await v.owner.patch(`${v.base}/call-types/${water.id}`, {active: false, name: 'Вода'}));
  const guestTypes = ok(await v.guest().get(`/api/v1/guest/${v.token('Стол 1')}/state`)).call_types.map(c => c.name);
  assert.deepEqual(guestTypes, ['Позвать официанта', 'Попросить счёт']);
  assert.equal((await v.owner.patch(`${v.base}/settings`, {abandon_after_min: 1})).status, 400);
  assert.equal(ok(await v.owner.patch(`${v.base}/settings`, {abandon_after_min: 30})).settings.abandon_after_min, 30);
  void visit;
});

test('concurrency (deterministic): a claim committed just before the shift-end batch makes the end fail', async () => {
  const v = await venue();
  ok(await v.waiter.post(`${v.base}/shift/start`));
  const {visit} = await seat(v);
  const batch = v.db.batch.bind(v.db);
  let injected = false;
  v.db.batch = async statements => {
    if (!injected && statements.some(s => s.sql.includes('UPDATE venue_shifts SET ended_at'))) {
      injected = true;
      v.sql("UPDATE venue_visits SET status='serving',waiter_id='waiter-1',claimed_at=? WHERE id=?", new Date().toISOString(), visit.id);
    }
    return batch(statements);
  };
  const result = await v.waiter.post(`${v.base}/shift/end`);
  assert.equal(result.status, 409, JSON.stringify(result.data));
  assert.equal(result.data.code, 'active_visits');
  assert.equal(v.one("SELECT COUNT(*) AS n FROM venue_shifts WHERE user_id='waiter-1' AND ended_at IS NULL").n, 1, 'shift stays open');
  v.db.batch = batch;
  ok(await v.waiter.post(`${v.base}/shift/end`, {mode: 'release'}));
});

test('maintenance: guest tokens of visits closed over a day ago are removed', async () => {
  const v = await venue();
  const {visit} = await seat(v);
  ok(await v.owner.post(`${v.base}/visits/${visit.id}/close`));
  v.sql('UPDATE venue_visits SET closed_at=? WHERE id=?', new Date(Date.now() - 2 * 86400000).toISOString(), visit.id);
  v.sql('UPDATE venue_state SET maintained_at=NULL');
  ok(await v.owner.get(`${v.base}/board`));
  assert.equal(v.one('SELECT COUNT(*) AS n FROM venue_guest_tokens WHERE visit_id=?', visit.id).n, 0);
});

test('audit fixes: disabled staff cannot self-revive, admins cannot edit managers, staff PATCH is optimistic', async () => {
  const v = await venue();
  // A spare invitation cannot bring back an account the owner disabled.
  const spare = ok(await v.owner.post(`${v.base}/invitations`, {role: 'waiter', zone_ids: [v.hall]}), 201);
  ok(await v.owner.patch(`${v.base}/staff/waiter-1`, {status: 'disabled'}));
  assert.equal((await v.waiter.post('/api/v1/venue/invitations/accept', {token: spare.url.split('/invite/')[1]})).status, 403);
  assert.equal(v.one("SELECT status FROM venue_staff WHERE user_id='waiter-1'").status, 'disabled');
  // Admin may not touch a manager row.
  const admin = new Actor(v.env, 'admin-1', 'admin@example.net');
  await admin.get('/api/v1/auth/session');
  v.sql("INSERT INTO memberships (organization_id,user_id,role) VALUES (?,?,'admin')", v.org.id, 'admin-1');
  const managerInvite = ok(await v.owner.post(`${v.base}/invitations`, {role: 'manager', zone_ids: []}), 201);
  const manager = new Actor(v.env, 'manager-1', 'manager@example.net');
  await manager.get('/api/v1/auth/session');
  ok(await manager.post('/api/v1/venue/invitations/accept', {token: managerInvite.url.split('/invite/')[1]}));
  assert.equal((await admin.patch(`${v.base}/staff/manager-1`, {status: 'disabled'})).status, 403);
  // A manager cannot be demoted by a waiter invitation.
  const waiterInvite = ok(await v.owner.post(`${v.base}/invitations`, {role: 'waiter', zone_ids: [v.hall]}), 201);
  assert.equal((await manager.post('/api/v1/venue/invitations/accept', {token: waiterInvite.url.split('/invite/')[1]})).status, 409);
  // Stale read: if_updated_at mismatch is a conflict and nothing changes.
  const before = v.one("SELECT * FROM venue_staff WHERE user_id='waiter-2'");
  assert.equal((await v.owner.patch(`${v.base}/staff/waiter-2`, {display_name: 'X', if_updated_at: '2000-01-01T00:00:00.000Z'})).status, 409);
  assert.deepEqual(v.one("SELECT * FROM venue_staff WHERE user_id='waiter-2'"), before);
  // Names shown to staff never expose full emails.
  ok(await v.waiter2.post(`${v.base}/shift/start`));
  const board = ok(await v.waiter2.get(`${v.base}/board`));
  assert.ok(!JSON.stringify(board.staff_on_shift).includes('@'));
});

test('audit fixes: guest resume costs no quota; a stale closed tab never reopens the table', async () => {
  const v = await venue();
  ok(await v.waiter.post(`${v.base}/shift/start`));
  const {g, visit} = await seat(v);
  // Exhaust the table and IP quota: a seated guest still resumes.
  v.sql('UPDATE rate_limits SET attempts=100000');
  assert.equal((await g.post(`/api/v1/guest/${v.token('Стол 1')}/visit`, {}, GUEST)).status, 200);
  v.sql('DELETE FROM rate_limits');
  // Close the visit and age it far beyond the old 30-minute window.
  ok(await v.waiter.post(`${v.base}/visits/${visit.id}/claim`));
  ok(await v.waiter.post(`${v.base}/visits/${visit.id}/close`));
  v.sql("UPDATE venue_visits SET closed_at='2000-01-01T00:00:00.000Z' WHERE id=?", visit.id);
  const again = ok(await g.post(`/api/v1/guest/${v.token('Стол 1')}/visit`, {}, GUEST));
  assert.equal(again.visit.open, false);
  assert.equal(v.one('SELECT COUNT(*) AS n FROM venue_visits WHERE closed_at IS NULL').n, 0, 'no automatic reopen');
  assert.equal((await g.post(`/api/v1/guest/${v.token('Стол 1')}/visit`, {restart: true}, GUEST)).status, 201);
  // Hidden tabs do not count as presence.
  const aged = new Date(Date.now() - 5 * 60000).toISOString();
  v.sql('UPDATE venue_visits SET last_activity_at=? WHERE closed_at IS NULL', aged);
  ok(await g.get(`/api/v1/guest/${v.token('Стол 1')}/state?visible=0`));
  assert.equal(v.one('SELECT last_activity_at FROM venue_visits WHERE closed_at IS NULL').last_activity_at, aged);
  ok(await g.get(`/api/v1/guest/${v.token('Стол 1')}/state?visible=1`));
  assert.notEqual(v.one('SELECT last_activity_at FROM venue_visits WHERE closed_at IS NULL').last_activity_at, aged);
});

test('before migration 0008 is applied, venue routes say the module is not enabled (rest keeps working)', async () => {
  const db = new TestD1(), env = {DB: db};
  for (const t of db.sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'venue_%'").all()) db.sqlite.exec('PRAGMA foreign_keys=OFF; DROP TABLE ' + t.name);
  const owner = new Actor(env, 'owner-x', 'owner@example.net');
  await owner.get('/api/v1/auth/session');
  const org = ok(await owner.post('/api/v1/organizations', {name: 'Кафе'}), 201);
  const r = await owner.get(`/api/v1/venue/${org.id}/setup`);
  assert.equal(r.status, 503); assert.equal(r.data.code, 'venue_not_enabled');
  const g = await new Actor(env, null).get('/api/v1/guest/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/state');
  assert.equal(g.data.code, 'venue_not_enabled');
  ok(await owner.get('/api/v1/organizations'));
});
