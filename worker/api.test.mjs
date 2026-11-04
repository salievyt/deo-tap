import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { handleApi, priceToCents } from './api.js';

// Explicit local test adapter. No such fallback is enabled in the hosted Worker.
class LocalD1 {
  constructor() {
    this.sqlite = new DatabaseSync(':memory:');
    this.sqlite.exec('PRAGMA foreign_keys=ON;');
    for (const migration of readdirSync(new URL('../drizzle/', import.meta.url)).filter(name => name.endsWith('.sql')).sort()) this.sqlite.exec(readFileSync(new URL(`../drizzle/${migration}`, import.meta.url), 'utf8'));
  }
  prepare(sql) {
    const db = this;
    return {
      sql, values: [],
      bind(...values) { this.values = values; return this; },
      async first() { return db.sqlite.prepare(sql).get(...this.values) ?? null; },
      async all() { return {results: db.sqlite.prepare(sql).all(...this.values), success: true}; },
      async run() { const result = db.sqlite.prepare(sql).run(...this.values); return {success: true, meta: {changes: result.changes}}; },
    };
  }
  async batch(statements) {
    this.sqlite.exec('BEGIN');
    try {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      this.sqlite.exec('COMMIT');
      return results;
    } catch (error) { this.sqlite.exec('ROLLBACK'); throw error; }
  }
}
class Client {
  constructor(db, user = 'business-one', email = 'business@example.net') { this.env = {DB: db}; this.user = user; this.email = email; this.cookie = ''; }
  async request(path, method = 'GET', body, extra = {}) {
    const headers = {'Content-Type': 'application/json', ...(this.user ? {'oai-authenticated-user-id': this.user, 'oai-authenticated-user-email': this.email} : {}), ...(this.cookie ? {'Cookie': this.cookie, 'X-CSRFToken': this.cookie.split('=')[1]} : {}), 'Origin': 'https://deo.test', ...extra};
    for (const [name, value] of Object.entries(headers)) if (value === null) delete headers[name];
    const response = await handleApi(new Request(`https://deo.test${path}`, {method, headers, ...(body !== undefined ? {body: JSON.stringify(body)} : {})}), this.env);
    if (response?.headers.has('set-cookie')) this.cookie = response.headers.get('set-cookie').split(';')[0];
    return response;
  }
  async session() { return (await this.request('/api/v1/auth/session')).json(); }
  async createOrg(name = 'Пилотное кафе') {
    await this.session();
    const result = await this.request('/api/v1/organizations', 'POST', {name});
    assert.equal(result.status, 201, await result.clone().text());
    return result.json();
  }
  async createPage(org, title = 'Кафе') {
    const response = await this.request('/api/v1/pages', 'POST', {organization: org.id, title, blocks: [{kind: 'link', title: 'Сайт', value: 'https://example.net'}]});
    assert.equal(response.status, 201, await response.clone().text());
    return response.json();
  }
}
const dish = (price = '199.29') => ({title: 'Блюдо', title_kg: 'Тамак', title_en: 'Dish', description: 'Описание', price, image_url: '', available: true});
const menuData = org => ({organization: org.id, title: 'Меню', title_en: 'Menu', categories: [{title: 'Основное', title_en: 'Main', items: [dish()]}]});
const SERVICE_TEST_KEY = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
class ServiceClient extends Client {
  constructor(db) { super(db, null); this.env.DEO_SERVICE_API_KEY = SERVICE_TEST_KEY; }
  async request(path, method = 'GET', body, extra = {}) {
    const headers = {'Content-Type': 'application/json', 'Authorization': `Bearer ${SERVICE_TEST_KEY}`, ...extra};
    for (const [name, value] of Object.entries(headers)) if (value === null) delete headers[name];
    const internalPath = path.replace(/^\/api\/v1\//, '/internal/v1/');
    return handleApi(new Request(`https://deo.test${internalPath}`, {method, headers, ...(body !== undefined ? {body: JSON.stringify(body)} : {})}), this.env);
  }
  async session() { return (await this.request('/internal/v1/session')).json(); }
}

test('only dispatch identity authenticates; old passwords do not fake authentication', async () => {
  const db = new LocalD1(), anonymous = new Client(db, null);
  assert.equal((await anonymous.session()).authenticated, false);
  assert.equal((await anonymous.request('/api/v1/organizations?user_id=business-one', 'GET', undefined, {'x-user-id': 'business-one'})).status, 401);
  assert.equal((await anonymous.request('/api/v1/auth/login', 'POST', {username: 'admin', password: 'anything'})).status, 409);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
  const owner = new Client(db, 'owner', 'salievyt@gmail.com');
  const session = await owner.session();
  assert.equal(session.auth_mode, 'chatgpt');
  assert.equal(session.is_staff, true);
  assert.match(session.sign_in_url, /return_to=/);
  assert.equal((await new Client(db, 'pretender', '').session()).authenticated, false);
});

test('CSRF requires both same-origin and matching server-issued cookie/header', async () => {
  const db = new LocalD1(), user = new Client(db);
  await user.session();
  const data = {name: 'Организация'};
  for (const headers of [{'Origin': null}, {'Origin': 'https://evil.example'}, {'X-CSRFToken': null}, {'Cookie': null}, {'X-CSRFToken': 'x'.repeat(43)}]) {
    assert.equal((await user.request('/api/v1/organizations', 'POST', data, headers)).status, 403);
  }
  assert.equal((await user.request('/api/v1/organizations', 'POST', data)).status, 201);
  const response = await user.request('/api/v1/auth/session');
  assert.match(response.headers.get('set-cookie'), /Secure; SameSite=Strict/);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
});

test('tenant isolation applies to listing, resources, mutation and QR', async () => {
  const db = new LocalD1(), one = new Client(db), two = new Client(db, 'other', 'other@example.net');
  const org = await one.createOrg(), page = await one.createPage(org);
  await two.session();
  assert.deepEqual(await (await two.request('/api/v1/organizations')).json(), []);
  assert.deepEqual(await (await two.request('/api/v1/pages')).json(), []);
  for (const [path, method, body] of [[`/api/v1/pages/${page.id}`, 'GET'], [`/api/v1/pages/${page.id}`, 'PATCH', {title: 'stolen'}], [`/api/v1/pages/${page.id}/publish`, 'POST'], [`/api/v1/organizations/${org.id}`, 'GET']]) {
    assert.equal((await two.request(path, method, body)).status, 404);
  }
  assert.equal((await two.request('/api/v1/pages', 'POST', {organization: org.id, title: 'stolen'})).status, 404);
});

test('roles enforce editor restrictions and protect owner/admin grants', async () => {
  const db = new LocalD1(), owner = new Client(db), editor = new Client(db, 'editor', 'editor@example.net'), admin = new Client(db, 'admin', 'admin@example.net');
  const org = await owner.createOrg(), page = await owner.createPage(org);
  await editor.session(); await admin.session();
  const members = `/api/v1/organizations/${org.id}/members`;
  assert.equal((await owner.request(members, 'POST', {email: editor.email, role: 'editor'})).status, 201);
  assert.equal((await owner.request(members, 'POST', {email: admin.email, role: 'admin'})).status, 201);
  assert.equal((await editor.request(`/api/v1/pages/${page.id}`, 'PATCH', {title: 'Редактор изменил'})).status, 200);
  assert.equal((await editor.request(`/api/v1/pages/${page.id}/publish`, 'POST')).status, 403);
  assert.equal((await editor.request('/api/v1/pages', 'POST', {organization: org.id, title: 'Новая'})).status, 403);
  assert.equal((await admin.request(`/api/v1/pages/${page.id}/publish`, 'POST')).status, 200);
  assert.equal((await admin.request(members, 'POST', {email: owner.email, role: 'editor'})).status, 403);
  assert.equal((await admin.request(members, 'POST', {email: editor.email, role: 'admin'})).status, 403);
});

test('page publishing freezes a safe public snapshot until republished', async () => {
  const db = new LocalD1(), user = new Client(db), visitor = new Client(db, null);
  const org = await user.createOrg(), page = await user.createPage(org, '<script>alert("x")</script>');
  assert.equal((await visitor.request(`/p/${page.slug}`)).status, 404);
  assert.equal((await user.request(`/api/v1/pages/${page.id}/publish`, 'POST')).status, 200);
  const response = await visitor.request(`/p/${page.slug}`), original = await response.text();
  assert.match(original, /&lt;script&gt;/);
  assert.doesNotMatch(original, /<script>/);
  assert.match(response.headers.get('content-security-policy'), /default-src 'none'/);
  await user.request(`/api/v1/pages/${page.id}`, 'PATCH', {title: 'Черновик'});
  assert.equal(await (await visitor.request(`/p/${page.slug}`)).text(), original);
  await user.request(`/api/v1/pages/${page.id}/publish`, 'POST');
  assert.match(await (await visitor.request(`/p/${page.slug}`)).text(), /Черновик/);
  assert.equal((await user.request(`/api/v1/pages/${page.id}`, 'PATCH', {blocks: [{kind: 'link', title: 'XSS', value: 'javascript:alert(1)'}]})).status, 400);
  assert.equal((await user.request(`/api/v1/pages/${page.id}`, 'PATCH', {logo_url: 'data:image/svg+xml,test'})).status, 400);
  await user.request(`/api/v1/pages/${page.id}/unpublish`, 'POST');
  assert.equal((await visitor.request(`/p/${page.slug}`)).status, 404);
});

test('menu stores exact cents, localizes, validates limits and preserves snapshots', async () => {
  const db = new LocalD1(), user = new Client(db), visitor = new Client(db, null), org = await user.createOrg();
  const response = await user.request('/api/v1/menus', 'POST', menuData(org));
  assert.equal(response.status, 201, await response.clone().text());
  const menu = await response.json();
  assert.equal(menu.categories[0].items[0].price, '199.29');
  assert.equal(JSON.parse(db.sqlite.prepare('SELECT draft_json FROM menus WHERE id=?').get(menu.id).draft_json).categories[0].items[0].price_cents, 19929);
  assert.equal((await user.request(`/api/v1/menus/${menu.id}/publish`, 'POST')).status, 200);
  let publicResponse = await visitor.request(`/m/${menu.slug}?lang=en`);
  assert.match(await publicResponse.text(), /<html lang="en">.*Menu.*Dish.*199.29 KGS/s);
  await user.request(`/api/v1/menus/${menu.id}`, 'PATCH', {categories: [{title: 'Новое', items: [dish('0.29')]}]});
  assert.match(await (await visitor.request(`/m/${menu.slug}`)).text(), /199.29/);
  assert.equal((await user.request(`/api/v1/menus/${menu.id}/publish`, 'POST')).status, 200);
  assert.match(await (await visitor.request(`/m/${menu.slug}?lang=kg`)).text(), /<html lang="ky">.*0.29/s);
  const invalid = {...menuData(org), categories: [{title: 'Ошибка', items: [dish('12.123')]}]};
  assert.equal((await user.request('/api/v1/menus', 'POST', invalid)).status, 400);
  assert.equal((await user.request(`/api/v1/menus/${menu.id}`, 'PATCH', {categories: Array.from({length: 4}, () => ({title: 'Большое', items: Array.from({length: 100}, () => dish())}))})).status, 400);
  for (const value of ['-1', 'NaN', '1e3', '10000000000', '0.001', '', null]) assert.throws(() => priceToCents(value));
  assert.equal(priceToCents('9999999999.99'), 999999999999);
  assert.equal(priceToCents('0.29'), 29);
});

test('physical tags require staff and valid own target; lifecycle and QR work', async () => {
  const db = new LocalD1(), owner = new Client(db), staff = new Client(db, 'deo-owner', 'salievyt@gmail.com'), foreign = new Client(db, 'foreign', 'foreign@example.net'), visitor = new Client(db, null);
  const org = await owner.createOrg(), page = await owner.createPage(org);
  await staff.session();
  await owner.request(`/api/v1/organizations/${org.id}/members`, 'POST', {email: staff.email, role: 'admin'});
  const data = {organization: org.id, name: 'Стойка', target_page: page.id};
  assert.equal((await owner.request('/api/v1/tags', 'POST', {...data, is_staff: true})).status, 403);
  assert.equal((await staff.request('/api/v1/tags', 'POST', data)).status, 400);
  await owner.request(`/api/v1/pages/${page.id}/publish`, 'POST');
  const response = await staff.request('/api/v1/tags', 'POST', data);
  assert.equal(response.status, 201, await response.clone().text());
  const tag = await response.json(), route = `/t/${tag.public_code}`;
  assert.equal((await visitor.request(route)).status, 404);
  await owner.request(`/api/v1/tags/${tag.id}/activate`, 'POST');
  let redirect = await visitor.request(route);
  assert.equal(redirect.status, 302); assert.equal(redirect.headers.get('location'), `/p/${page.slug}`);
  assert.equal(redirect.headers.get('cache-control'), 'no-store');
  const qr = await owner.request(`/api/v1/tags/${tag.id}/qr`);
  assert.match(qr.headers.get('content-type'), /image\/svg\+xml/); assert.match(await qr.text(), /<svg/);
  await foreign.session();
  assert.equal((await foreign.request(`/api/v1/tags/${tag.id}/qr`)).status, 404);
  assert.equal((await foreign.request(`/api/v1/tags/${tag.id}`, 'PATCH', {name: 'stolen'})).status, 404);
  await owner.request(`/api/v1/tags/${tag.id}`, 'PATCH', {target_page: null, target_url: 'https://example.net/next'});
  redirect = await visitor.request(route); assert.equal(redirect.headers.get('location'), 'https://example.net/next');
  await owner.request(`/api/v1/tags/${tag.id}/suspend`, 'POST');
  assert.equal((await visitor.request(route)).status, 404);
  assert.ok(db.sqlite.prepare('SELECT COUNT(*) AS n FROM audit_logs WHERE organization_id=?').get(org.id).n >= 7);
});

test('cross-organization targets and transfers are rejected even for the same owner', async () => {
  const db = new LocalD1(), staff = new Client(db, 'deo-owner', 'salievyt@gmail.com');
  const one = await staff.createOrg('One'), two = await staff.createOrg('Two'), page = await staff.createPage(two);
  await staff.request(`/api/v1/pages/${page.id}/publish`, 'POST');
  assert.equal((await staff.request('/api/v1/tags', 'POST', {organization: one.id, name: 'Cross target', target_page: page.id})).status, 400);
  const tag = await (await staff.request('/api/v1/tags', 'POST', {organization: one.id, name: 'Tag', target_url: 'https://example.net'})).json();
  assert.equal((await staff.request(`/api/v1/tags/${tag.id}`, 'PATCH', {organization: two.id})).status, 400);
  assert.equal((await staff.request(`/api/v1/pages/${page.id}`, 'PATCH', {organization: one.id})).status, 400);
  assert.throws(() => db.sqlite.prepare('UPDATE tags SET target_page=? WHERE id=?').run(page.id, tag.id), /constraint/i);
});

test('database rate limit survives new clients and rejects writes before mutation', async () => {
  const db = new LocalD1(), user = new Client(db);
  await user.createOrg();
  db.sqlite.exec('UPDATE rate_limits SET attempts=600');
  const fresh = new Client(db); await fresh.session();
  const response = await fresh.request('/api/v1/organizations', 'POST', {name: 'Rejected'});
  assert.equal(response.status, 429);
  assert.ok(Number(response.headers.get('retry-after')) > 0);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM organizations').get().n, 1);
});

test('health checks fail closed without exposing storage details', async () => {
  const request = path => new Request(`https://deo.test${path}`);
  assert.equal((await handleApi(request('/healthz'), {})).status, 200);
  assert.equal((await handleApi(request('/readyz'), {})).status, 503);
  const broken = {DB: {prepare() { throw new Error('private storage connection token'); }}};
  const response = await handleApi(request('/readyz'), broken);
  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /private storage/);
  assert.equal(await handleApi(request('/'), {}), null);
});

test('service API requires a configured strong bearer, never cookies or dispatch identity', async () => {
  const db = new LocalD1();
  const request = (headers = {}, query = '') => new Request(`https://deo.test/internal/v1/organizations${query}`, {headers});
  const runtime = {DB: db, DEO_SERVICE_API_KEY: SERVICE_TEST_KEY};
  for (const headers of [{}, {'Authorization': 'Bearer wrong'}, {'Authorization': `Bearer ${'x'.repeat(64)}`}, {'Cookie': `service_api_key=${SERVICE_TEST_KEY}`, 'Origin': 'https://deo.test'}, {'oai-authenticated-user-id': 'real-owner', 'oai-authenticated-user-email': 'salievyt@gmail.com'}]) {
    const response = await handleApi(request(headers), runtime);
    assert.equal(response.status, 401);
    assert.match(response.headers.get('www-authenticate'), /^Bearer/);
  }
  assert.equal((await handleApi(request({}, `?api_key=${SERVICE_TEST_KEY}`), runtime)).status, 401);
  assert.equal((await handleApi(request({'Authorization': `Bearer ${SERVICE_TEST_KEY}`}), {DB: db})).status, 401);
  assert.equal((await handleApi(request({'Authorization': 'Bearer short'}), {DB: db, DEO_SERVICE_API_KEY: 'short'})).status, 401);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
  const sessionResponse = await new ServiceClient(db).request('/internal/v1/session');
  assert.deepEqual(await sessionResponse.json(), {authenticated: true, principal: 'deo-managed-service', is_staff: false, auth_mode: 'service'});
  assert.equal(sessionResponse.headers.get('set-cookie'), null);
  assert.equal((await handleApi(new Request('https://deo.test/api/v1/organizations', {headers: {'Authorization': `Bearer ${SERVICE_TEST_KEY}`}}), runtime)).status, 401);
  assert.equal((await handleApi(new Request('https://deo.test/api/v1/organizations', {headers: {'oai-authenticated-user-id': 'deo-managed-service', 'oai-authenticated-user-email': 'salievyt@gmail.com'}}), runtime)).status, 401);
});

test('service channel creates, edits, publishes and exports page/menu QR without cookie auth', async () => {
  const db = new LocalD1(), service = new ServiceClient(db), visitor = new Client(db, null);
  const org = await service.createOrg('Управляемый пилот'), page = await service.createPage(org, 'Пилотная страница');
  assert.equal((await service.request(`/internal/v1/pages/${page.id}/qr`)).status, 409);
  assert.equal((await service.request(`/internal/v1/pages/${page.id}/publish`, 'POST')).status, 200);
  const qr = await service.request(`/internal/v1/pages/${page.id}/qr`);
  assert.equal(qr.status, 200); assert.match(await qr.text(), /<svg/);
  assert.match(await (await visitor.request(`/p/${page.slug}`)).text(), /Пилотная страница/);
  const before = await (await visitor.request(`/p/${page.slug}`)).text();
  assert.equal((await service.request(`/internal/v1/pages/${page.id}`, 'PATCH', {title: 'Новый черновик'})).status, 200);
  assert.equal(await (await visitor.request(`/p/${page.slug}`)).text(), before);
  const menuResponse = await service.request('/internal/v1/menus', 'POST', menuData(org));
  assert.equal(menuResponse.status, 201);
  const menu = await menuResponse.json();
  assert.equal((await service.request(`/internal/v1/menus/${menu.id}/publish`, 'POST')).status, 200);
  assert.equal((await service.request(`/internal/v1/menus/${menu.id}/qr`)).status, 200);
  assert.match(await (await visitor.request(`/m/${menu.slug}`)).text(), /199.29/);
  assert.equal((await service.request(`/internal/v1/menus/${menu.id}/unpublish`, 'POST')).status, 200);
  assert.equal((await visitor.request(`/m/${menu.slug}`)).status, 404);
});

test('service principal cannot impersonate or access ordinary tenant data or grant membership', async () => {
  const db = new LocalD1(), customer = new Client(db), service = new ServiceClient(db);
  const org = await customer.createOrg(), page = await customer.createPage(org);
  const originalUsers = db.sqlite.prepare('SELECT * FROM users').all();
  const spoof = {'oai-authenticated-user-id': customer.user, 'oai-authenticated-user-email': 'salievyt@gmail.com', 'Cookie': customer.cookie};
  assert.deepEqual(await (await service.request('/internal/v1/organizations?user_id=business-one', 'GET', undefined, spoof)).json(), []);
  assert.equal((await service.request(`/internal/v1/pages/${page.id}`, 'GET', undefined, spoof)).status, 404);
  assert.equal((await service.request(`/internal/v1/pages/${page.id}`, 'PATCH', {title: 'stolen', user_id: customer.user}, spoof)).status, 404);
  assert.equal((await service.request(`/internal/v1/pages/${page.id}/publish`, 'POST', undefined, spoof)).status, 404);
  assert.equal((await service.request(`/internal/v1/pages/${page.id}/qr`, 'GET', undefined, spoof)).status, 404);
  assert.equal((await service.request('/internal/v1/pages', 'POST', {organization: org.id, title: 'stolen', user_id: customer.user}, spoof)).status, 404);
  assert.equal((await service.request(`/internal/v1/organizations/${org.id}/members`, 'POST', {email: 'someone@example.net', role: 'admin'})).status, 403);
  assert.equal((await service.request('/internal/v1/tags', 'GET')).status, 403);
  assert.equal((await service.request('/internal/v1/tags', 'POST', {organization: org.id, name: 'Tag', target_url: 'https://example.net', is_staff: true}, spoof)).status, 403);
  assert.equal((await customer.request(`/api/v1/organizations/${org.id}/members`, 'POST', {email: 'managed-service@deo-tap.invalid', role: 'admin'})).status, 403);
  assert.deepEqual(db.sqlite.prepare('SELECT * FROM users WHERE id!=?').all('deo-managed-service'), originalUsers);
  const serviceOrg = await service.createOrg();
  assert.equal((await customer.request(`/api/v1/organizations/${serviceOrg.id}`)).status, 404);
  assert.equal(db.sqlite.prepare('SELECT role FROM memberships WHERE organization_id=?').get(serviceOrg.id).role, 'owner');
});

test('service API keeps database rate limits across requests and never adopts a colliding user', async () => {
  const db = new LocalD1(), service = new ServiceClient(db);
  await service.createOrg();
  db.sqlite.exec('UPDATE rate_limits SET attempts=1200');
  assert.equal((await new ServiceClient(db).request('/internal/v1/organizations')).status, 429);
  assert.equal((await new ServiceClient(db).request('/internal/v1/organizations', 'POST', {name: 'Rejected'})).status, 429);
  const separate = new LocalD1();
  separate.sqlite.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').run('deo-managed-service', 'existing@example.net', '2026-10-23T00:00:00.000Z');
  const response = await new ServiceClient(separate).request('/internal/v1/session');
  assert.equal(response.status, 503);
  assert.equal(separate.sqlite.prepare('SELECT email FROM users WHERE id=?').get('deo-managed-service').email, 'existing@example.net');
});

test('menu statistics count GET only, stay tenant isolated and tolerate analytics outage', async () => {
  const db = new LocalD1(), owner = new Client(db), visitor = new Client(db, null), stranger = new Client(db, 'stranger', 'stranger@example.net');
  const org = await owner.createOrg();
  const menu = await (await owner.request('/api/v1/menus', 'POST', menuData(org))).json();
  await owner.request(`/api/v1/menus/${menu.id}/publish`, 'POST');
  assert.equal((await visitor.request(`/m/${menu.slug}`)).status, 200);
  assert.equal((await visitor.request(`/m/${menu.slug}`, 'HEAD')).status, 200);
  const stats = await (await owner.request(`/api/v1/menus/${menu.id}/stats`)).json();
  assert.equal(stats.total, 1);
  assert.equal((await stranger.request(`/api/v1/menus/${menu.id}/stats`)).status, 404);
  assert.equal((await visitor.request(`/api/v1/menus/${menu.id}/stats`)).status, 401);
  db.sqlite.exec('DROP TABLE menu_views');
  const result = await visitor.request(`/m/${menu.slug}`);
  assert.equal(result.status, 200);
  const html = await result.text();
  assert.match(html, /id="menu-search"/);
  assert.match(html, /id="stock-only"/);
  const {createHash} = await import('node:crypto');
  const script = html.match(/<script>(.*?)<\/script>/s)[1];
  assert.ok(result.headers.get('content-security-policy').includes(`sha256-${createHash('sha256').update(script).digest('base64')}`));
});

test('quick availability updates only the published snapshot and rejects stale or foreign writes', async () => {
  const db = new LocalD1(), owner = new Client(db), other = new Client(db, 'other', 'other@example.net');
  const org = await owner.createOrg();
  const menu = await (await owner.request('/api/v1/menus', 'POST', menuData(org))).json();
  assert.equal((await owner.request(`/api/v1/menus/${menu.id}/availability`)).status, 409);
  await owner.request(`/api/v1/menus/${menu.id}/publish`, 'POST');
  await owner.request(`/api/v1/menus/${menu.id}`, 'PATCH', {title:'Unpublished title'});
  const stock = await (await owner.request(`/api/v1/menus/${menu.id}/availability`)).json();
  const body = {category:0,item:0,available:false,version:stock.version};
  await other.session();
  assert.equal((await other.request(`/api/v1/menus/${menu.id}/availability`, 'PATCH', body)).status, 404);
  assert.equal((await owner.request(`/api/v1/menus/${menu.id}/availability`, 'PATCH', body)).status, 200);
  assert.equal((await owner.request(`/api/v1/menus/${menu.id}/availability`, 'PATCH', body)).status, 409);
  const updated = await (await owner.request(`/api/v1/menus/${menu.id}`)).json();
  assert.equal(updated.title, 'Unpublished title');
  const publicHtml = await (await new Client(db, null).request(`/m/${menu.slug}`)).text();
  assert.match(publicHtml, /Нет в наличии/);
  assert.ok(!publicHtml.includes('Unpublished title'));
  const current = await (await owner.request(`/api/v1/menus/${menu.id}/availability`)).json();
  assert.equal((await owner.request(`/api/v1/menus/${menu.id}/availability`, 'PATCH', {...body,version:current.version,item:99})).status, 400);
});

test('draft saves reject a stale version without overwriting content', async () => {
  const db = new LocalD1(), client = new Client(db), org = await client.createOrg();
  const menu = await (await client.request('/api/v1/menus', 'POST', menuData(org))).json();
  assert.equal((await client.request(`/api/v1/menus/${menu.id}`, 'PATCH', {title:'Latest',if_updated_at:menu.updated_at})).status, 200);
  assert.equal((await client.request(`/api/v1/menus/${menu.id}`, 'PATCH', {title:'Stale',if_updated_at:'2000-01-01'})).status, 409);
  assert.equal((await (await client.request(`/api/v1/menus/${menu.id}`)).json()).title, 'Latest');
});

test('photo upload enforces auth, CSRF, organization, type and size and serves stored bytes', async () => {
  const db = new LocalD1(), owner = new Client(db), org = await owner.createOrg();
  const objects = new Map();
  owner.env.BUCKET = {async put(key, value) {objects.set(key, value);}, async get(key) {const value=objects.get(key);return value ? {body:value} : null;}};
  const upload = async (body, type='image/jpeg', overrides={}) => handleApi(new Request(`https://deo.test/api/v1/uploads?organization=${org.id}`, {method:'POST',headers:{'Content-Type':type,'Origin':'https://deo.test','Cookie':owner.cookie,'X-CSRFToken':owner.cookie.split('=')[1],'oai-authenticated-user-id':owner.user,'oai-authenticated-user-email':owner.email,...overrides},body}),owner.env);
  assert.equal((await upload(new Uint8Array([255,216,255,0]),'image/jpeg',{'X-CSRFToken':'bad'})).status,403);
  assert.equal((await upload(new Uint8Array([255,216,255,0]),'image/jpeg',{'oai-authenticated-user-id':'foreign'})).status,404);
  assert.equal((await upload('not a photo')).status,400);
  assert.equal((await upload('<svg/>','image/svg+xml')).status,415);
  assert.equal((await upload(new Uint8Array(2*1024*1024+1))).status,413);
  const result = await upload(new Uint8Array([255,216,255,0]));
  assert.equal(result.status,201,await result.clone().text());
  const {url} = await result.json();
  const image = await handleApi(new Request(url),owner.env);
  assert.equal(image.status,200);
  assert.equal(image.headers.get('content-type'),'image/jpeg');
  assert.deepEqual(new Uint8Array(await image.arrayBuffer()),new Uint8Array([255,216,255,0]));
  assert.equal((await handleApi(new Request('https://deo.test/media/photos/unknown.jpg'),owner.env)).status,404);
});

test('stores validate checkout phone and publish frozen catalog with available-only cart controls', async () => {
  const db = new LocalD1(), owner = new Client(db), visitor = new Client(db, null);
  const org = await owner.createOrg();
  const data = {...menuData(org), kind:'store', order_phone:'996700123456'};
  for (const order_phone of ['', '+996700123456', '<script>', '123']) {
    assert.equal((await owner.request('/api/v1/menus', 'POST', {...data, order_phone})).status, 400);
  }
  const response = await owner.request('/api/v1/menus', 'POST', data);
  assert.equal(response.status, 201);
  const store = await response.json();
  assert.equal(store.kind, 'store');
  await owner.request(`/api/v1/menus/${store.id}/publish`, 'POST');
  const page = await visitor.request(`/m/${store.slug}`);
  const body = await page.text();
  assert.match(body, /МАГАЗИН/);
  assert.match(body, /data-phone="996700123456"/);
  assert.match(body, /data-cents="19929"/);
  const {createHash} = await import('node:crypto');
  for (const [,code] of body.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
    assert.ok(page.headers.get('Content-Security-Policy').includes(createHash('sha256').update(code).digest('base64')));
  }
  await owner.request(`/api/v1/menus/${store.id}`, 'PATCH', {order_phone:'996555123456'});
  assert.match(await (await visitor.request(`/m/${store.slug}`)).text(), /data-phone="996700123456"/);
  await owner.request(`/api/v1/menus/${store.id}/unpublish`, 'POST');
  assert.equal((await visitor.request(`/m/${store.slug}`)).status, 404);
});

test('system admin has cross-tenant lists and audited controls without changing ordinary tenant access', async () => {
  const db=new LocalD1(), customer=new Client(db), owner=new Client(db,'platform-owner','salievyt@gmail.com'), outsider=new Client(db,'outsider','outsider@example.net'), anonymous=new Client(db,null);
  const org=await customer.createOrg('Чужая организация');
  const page=await customer.createPage(org,'Чужая страница');
  const menuResponse=await customer.request('/api/v1/menus','POST',menuData(org));
  const menu=await menuResponse.json();
  const session=await owner.session();
  db.sqlite.prepare('INSERT INTO tags(id,organization_id,public_code,name,status,target_url,chip_type,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run(9901,org.id,'admin-tag-preview','Метка клиента','active','https://example.net','','2026-11-02','2026-11-02');
  assert.equal((await owner.request('/api/v1/admin/tags/9901/suspend','POST')).status,200);
  assert.equal((await anonymous.request('/t/admin-tag-preview')).status,404);
  assert.equal((await owner.request('/api/v1/admin/tags/9901/activate','POST')).status,200);
  assert.equal((await anonymous.request('/t/admin-tag-preview')).status,302);
  assert.equal(session.is_system_admin,true);
  assert.equal((await outsider.session()).is_system_admin,undefined);
  assert.equal((await anonymous.request('/api/v1/admin/overview')).status,401);
  assert.equal((await outsider.request('/api/v1/admin/overview')).status,403);
  assert.equal((await outsider.request('/api/v1/admin/users?is_system_admin=true')).status,403);
  assert.deepEqual(await (await owner.request('/api/v1/organizations')).json(),[]);
  assert.equal((await owner.request(`/api/v1/pages/${page.id}`)).status,404);
  const summary=await (await owner.request('/api/v1/admin/overview')).json();
  assert.equal(summary.organizations,1);assert.equal(summary.pages,1);assert.equal(summary.menus,1);
  const list=await (await owner.request('/api/v1/admin/pages?q=Чужая')).json();
  assert.equal(list.total,1);assert.equal(list.results[0].id,page.id);
  assert.equal((await (await owner.request('/api/v1/admin/organizations?q=%25')).json()).total,0);
  assert.equal((await owner.request('/api/v1/admin/users?offset=-1')).status,400);
  for(let i=0;i<55;i++)db.sqlite.prepare('INSERT INTO users(id,email,created_at) VALUES(?,?,?)').run('paging-'+i,'paging-'+i+'@example.net',new Date().toISOString());
  const first=await (await owner.request('/api/v1/admin/users?q=paging-')).json();
  const second=await (await owner.request('/api/v1/admin/users?q=paging-&offset=50')).json();
  assert.equal(first.total,55);assert.equal(first.results.length,50);assert.equal(second.results.length,5);
  assert.ok(!first.results.some(a=>second.results.some(b=>a.id===b.id)));
  assert.equal((await owner.request(`/api/v1/admin/pages/${page.id}/publish`,'POST',{}, {'X-CSRFToken':'wrong'})).status,403);
  assert.equal((await outsider.request(`/api/v1/admin/pages/${page.id}/publish`,'POST',{is_system_admin:true})).status,403);
  assert.equal((await owner.request(`/api/v1/admin/pages/${page.id}/publish`,'POST')).status,200);
  assert.equal((await anonymous.request(`/p/${page.slug}`)).status,200);
  assert.equal((await owner.request(`/api/v1/admin/pages/${page.id}/unpublish`,'POST')).status,200);
  assert.equal((await anonymous.request(`/p/${page.slug}`)).status,404);
  assert.equal((await owner.request(`/api/v1/admin/menus/${menu.id}/publish`,'POST')).status,200);
  assert.equal((await owner.request(`/api/v1/admin/organizations/${org.id}`,'PATCH',{name:'Новое имя'})).status,200);
  const members=await (await owner.request(`/api/v1/admin/organizations/${org.id}/members`)).json();
  assert.equal(members.members[0].role,'owner');
  assert.equal((await owner.request(`/api/v1/admin/organizations/${org.id}/members`,'POST',{user_id:customer.user,role:'editor'})).status,409);
  assert.equal((await owner.request(`/api/v1/admin/organizations/${org.id}/members`,'POST',{user_id:outsider.user,role:'admin'})).status,200);
  assert.equal((await outsider.request('/api/v1/admin/overview')).status,403);
  const events=await (await owner.request('/api/v1/admin/audit?q=system_')).json();
  assert.ok(events.results.some(e=>e.action==='system_unpublish' && e.actor==='salievyt@gmail.com'));
  assert.ok(events.results.some(e=>e.action==='system_member_role_changed'));
  // Staff has no implicit global authority if its verified email is not the owner's.
  const service=new ServiceClient(db);
  assert.equal((await service.request('/api/v1/admin/overview')).status,403);
});

test('account subscriptions expire without deleting snapshots and restore every public route exactly', async () => {
  const db=new LocalD1(),customer=new Client(db),admin=new Client(db,'platform-owner','salievyt@gmail.com'),visitor=new Client(db,null);
  const org=await customer.createOrg(),page=await customer.createPage(org);
  const menu=await (await customer.request('/api/v1/menus','POST',menuData(org))).json();
  await customer.request(`/api/v1/pages/${page.id}/publish`,'POST');await customer.request(`/api/v1/menus/${menu.id}/publish`,'POST');
  db.sqlite.prepare('INSERT INTO tags(id,organization_id,public_code,name,status,target_url,chip_type,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run(9951,org.id,'subscription-tag-123','Метка','active','https://example.net','','2026-11-02','2026-11-02');
  const beforePage=db.sqlite.prepare('SELECT * FROM pages WHERE id=?').get(page.id),beforeMenu=db.sqlite.prepare('SELECT * FROM menus WHERE id=?').get(menu.id);
  const originalPage=await (await visitor.request(`/p/${page.slug}`)).text(),originalMenu=await (await visitor.request(`/m/${menu.slug}`)).text();
  const first=await (await customer.request('/api/v1/subscription')).json();
  assert.equal(first.subscription.status,'trial');
  assert.equal((await customer.request('/api/v1/subscription','PATCH',{status:'active'})).status,405);
  db.sqlite.prepare("UPDATE subscriptions SET expires_at='2000-01-01T00:00:00.000Z' WHERE user_id=?").run(customer.user);
  await customer.session();
  const expired=await (await customer.request('/api/v1/subscription?user_id=platform-owner')).json();
  assert.equal(expired.subscription.user_id,customer.user);assert.equal(expired.subscription.status,'expired');
  assert.equal((await customer.request(`/api/v1/pages/${page.id}`,'PATCH',{title:'Cannot change'})).status,402);
  assert.equal((await customer.request('/api/v1/organizations','POST',{name:'No bypass'})).status,402);
  assert.equal((await customer.request('/api/v1/pages')).status,200);
  for(const path of [`/p/${page.slug}`,`/m/${menu.slug}`,'/t/subscription-tag-123']) {
    const response=await visitor.request(path);assert.equal(response.status,402);assert.equal(response.headers.get('Cache-Control'),'no-store');
  }
  await admin.session();
  const url=`/api/v1/admin/subscriptions/${encodeURIComponent(customer.user)}`;
  assert.equal((await customer.request(url)).status,403);
  assert.equal((await customer.request(url,'PATCH',{action:'extend',days:365,if_updated_at:expired.subscription.updated_at})).status,403);
  const current=await (await admin.request(url)).json();
  const restored=await admin.request(url,'PATCH',{action:'extend',days:30,plan:'smart',if_updated_at:current.subscription.updated_at,note:'После оплаты'});
  assert.equal(restored.status,200,await restored.clone().text());
  assert.equal((await restored.json()).subscription.status,'active');
  assert.equal(await (await visitor.request(`/p/${page.slug}`)).text(),originalPage);
  assert.equal(await (await visitor.request(`/m/${menu.slug}`)).text(),originalMenu);
  assert.equal((await visitor.request('/t/subscription-tag-123')).status,302);
  assert.deepEqual(db.sqlite.prepare('SELECT * FROM pages WHERE id=?').get(page.id),beforePage);
  assert.deepEqual(db.sqlite.prepare('SELECT * FROM menus WHERE id=?').get(menu.id),beforeMenu);
  assert.equal(db.sqlite.prepare('SELECT status FROM tags WHERE id=9951').get().status,'active');
  const events=await (await admin.request(url)).json();assert.equal(events.events.length,1);
  assert.equal(JSON.parse(events.events[0].after_json).note,'После оплаты');
  assert.equal((await admin.request(url,'PATCH',{action:'extend',days:30,if_updated_at:current.subscription.updated_at})).status,409);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS count FROM subscription_events').get().count,1);
});

test('annual purchase applies twenty percent on the server, records payment and keeps remaining paid time', async () => {
  const db=new LocalD1(),customer=new Client(db),admin=new Client(db,'platform-owner','salievyt@gmail.com');
  await customer.session();await admin.session();
  const url=`/api/v1/admin/subscriptions/${customer.user}`;
  const initial=(await (await admin.request(url)).json()).subscription;
  const input={action:'purchase',period:'yearly',monthly_price:'1000.00',plan:'business',paid_confirmed:true,if_updated_at:initial.updated_at,total_cents:1,discount_percent:99};
  assert.equal((await admin.request(url,'PATCH',{...input,paid_confirmed:false})).status,400);
  assert.equal((await admin.request(url,'PATCH',{...input,monthly_price:'12.123'})).status,400);
  const response=await admin.request(url,'PATCH',input);assert.equal(response.status,200,await response.clone().text());
  const paid=(await response.json()).subscription;
  assert.equal(paid.billing.total_cents,960000);assert.equal(paid.billing.list_price_cents,1200000);assert.equal(paid.billing.discount_percent,20);
  assert.ok(Math.abs(Date.parse(paid.expires_at)-Date.now()-365*86400000)<3000);
  const own=(await (await customer.request('/api/v1/subscription')).json()).subscription;
  assert.equal(own.quotes.find(q=>q.period==='yearly').total_cents,960000);
  const second=await admin.request(url,'PATCH',{...input,period:'monthly',if_updated_at:paid.updated_at});
  const renewed=(await second.json()).subscription;
  assert.equal(Date.parse(renewed.expires_at)-Date.parse(paid.expires_at),30*86400000);
  assert.equal(renewed.billing.total_cents,100000);assert.equal(renewed.billing.discount_percent,0);
  const suspended=await admin.request(url,'PATCH',{plan:'business',status:'suspended',expires_at:renewed.expires_at,if_updated_at:renewed.updated_at});
  assert.equal((await suspended.json()).subscription.status,'suspended');
  assert.equal((await customer.request('/api/v1/organizations','POST',{name:'blocked'})).status,402);
  assert.equal((await admin.request('/api/v1/admin/subscriptions/platform-owner','PATCH',{action:'extend',days:30,if_updated_at:null})).status,409);
});

test('an active collaborator cannot bypass an expired organization owner subscription', async()=>{
  const db=new LocalD1(),owner=new Client(db),member=new Client(db,'team','team@example.net');
  const org=await owner.createOrg(),page=await owner.createPage(org);await member.session();
  await owner.request(`/api/v1/organizations/${org.id}/members`,'POST',{email:member.email,role:'admin'});
  db.sqlite.prepare("UPDATE subscriptions SET expires_at='2000-01-01T00:00:00.000Z' WHERE user_id=?").run(owner.user);
  assert.equal((await member.request(`/api/v1/pages/${page.id}`,'PATCH',{title:'Bypass'})).status,402);
  assert.equal((await member.request('/api/v1/pages','POST',{organization:org.id,title:'Bypass',blocks:[]})).status,402);
  assert.equal((await member.request(`/api/v1/pages/${page.id}`)).status,200);
});

test('admin edits plan prices, capabilities and limits with optimistic locking and immutable payment history',async()=>{
 const db=new LocalD1(),admin=new Client(db,'platform-owner','salievyt@gmail.com'),user=new Client(db),guest=new Client(db,null);
 const org=await user.createOrg();await admin.session();
 const initial=(await (await admin.request('/api/v1/admin/plans')).json()).plans.find(p=>p.id==='basic');
 const body={name:'Базовый',description:'Для небольшого бизнеса',monthly_price:'1000.00',enabled:true,features:{...initial.features,stores:false,analytics:false,qr:false},limits:{...initial.limits,pages:1},if_updated_at:initial.updated_at};
 assert.equal((await user.request('/api/v1/admin/plans/basic','PATCH',body)).status,403);
 assert.equal((await admin.request('/api/v1/admin/plans/basic','PATCH',body,{'X-CSRFToken':'wrong'})).status,403);
 assert.equal((await admin.request('/api/v1/admin/plans/basic','PATCH',{...body,features:{...body.features,hack:true}})).status,400);
 const saved=await admin.request('/api/v1/admin/plans/basic','PATCH',body);assert.equal(saved.status,200,await saved.clone().text());
 const plan=(await saved.json()).plan;assert.equal(plan.monthly_price_cents,100000);
 assert.equal((await admin.request('/api/v1/admin/plans/basic','PATCH',body)).status,409);
 const publicPlans=(await (await guest.request('/api/v1/plans')).json()).plans;assert.equal(publicPlans.find(p=>p.id==='basic').name,'Базовый');
 const sub=(await (await user.request('/api/v1/subscription')).json()).subscription;assert.equal(sub.quotes.find(q=>q.period==='yearly').total_cents,960000);
 const page=await user.createPage(org);
 assert.equal((await user.request('/api/v1/pages','POST',{organization:org.id,title:'Over limit',blocks:[]})).status,409);
 const store={...menuData(org),kind:'store',order_phone:'996700123456'};
 assert.equal((await user.request('/api/v1/menus','POST',store)).status,403);
 const menu=await (await user.request('/api/v1/menus','POST',menuData(org))).json();
 assert.equal((await user.request(`/api/v1/menus/${menu.id}`,'PATCH',{kind:'store',order_phone:'996700123456'})).status,403);
 assert.equal((await user.request(`/api/v1/menus/${menu.id}/stats`)).status,403);
 assert.equal((await user.request(`/api/v1/pages/${page.id}/qr`)).status,403);
 const path=`/api/v1/admin/subscriptions/${user.user}`;
 let account=(await (await admin.request(path)).json()).subscription;
 const pay=await admin.request(path,'PATCH',{action:'purchase',plan:'basic',period:'yearly',paid_confirmed:true,if_updated_at:account.updated_at});
 assert.equal(pay.status,200,await pay.clone().text());account=(await pay.json()).subscription;assert.equal(account.billing.total_cents,960000);
 await admin.request('/api/v1/admin/plans/basic','PATCH',{...body,monthly_price:'2000.00',if_updated_at:plan.updated_at});
 const updated=(await (await user.request('/api/v1/subscription')).json()).subscription;
 assert.equal(updated.billing.total_cents,960000);assert.equal(updated.quotes.find(q=>q.period==='yearly').total_cents,1920000);
 const history=await (await admin.request('/api/v1/admin/plans/basic')).json();assert.equal(history.events.length,2);
 assert.equal(JSON.parse(history.events[0].after_json).monthly_price_cents,200000);
});

test('per-account overrides deny server operations and restore public access without changing content',async()=>{
 const db=new LocalD1(),admin=new Client(db,'platform-owner','salievyt@gmail.com'),user=new Client(db),guest=new Client(db,null);
 const org=await user.createOrg(),page=await user.createPage(org);await user.request(`/api/v1/pages/${page.id}/publish`,'POST');await admin.session();
 const original=await (await guest.request(`/p/${page.slug}`)).text();const path=`/api/v1/admin/subscriptions/${user.user}`;
 let current=(await (await admin.request(path)).json()).subscription;
 const change=await admin.request(path,'PATCH',{action:'permissions',feature_overrides:{pages:false,publishing:false,public_access:false,uploads:false,team:false},if_updated_at:current.updated_at});assert.equal(change.status,200,await change.clone().text());
 current=(await change.json()).subscription;assert.equal(current.features.pages,false);
 assert.equal((await user.request(`/api/v1/pages/${page.id}`,'PATCH',{title:'Forbidden'})).status,403);
 assert.equal((await user.request(`/api/v1/pages/${page.id}/publish`,'POST')).status,403);
 assert.equal((await user.request(`/api/v1/organizations/${org.id}/members`)).status,403);
 assert.equal((await guest.request(`/p/${page.slug}`)).status,402);
 assert.equal((await user.request(`/api/v1/pages/${page.id}`)).status,200);
 const reset=await admin.request(path,'PATCH',{action:'permissions',feature_overrides:{},if_updated_at:current.updated_at});assert.equal(reset.status,200);
 assert.equal(await (await guest.request(`/p/${page.slug}`)).text(),original);
 assert.equal((await user.request(`/api/v1/pages/${page.id}`,'PATCH',{title:'Allowed'})).status,200);
 assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS count FROM subscription_events').get().count,2);
});

test('individual allow overrides a plan ban; publication restriction also covers live availability',async()=>{
 const db=new LocalD1(),user=new Client(db),admin=new Client(db,'platform-owner','salievyt@gmail.com');const org=await user.createOrg();await admin.session();
 const menu=await (await user.request('/api/v1/menus','POST',menuData(org))).json();await user.request(`/api/v1/menus/${menu.id}/publish`,'POST');
 const initial=(await (await admin.request('/api/v1/admin/plans')).json()).plans.find(p=>p.id==='basic');
 const plan={name:initial.name,description:'',monthly_price:null,enabled:true,features:{...initial.features,stores:false,publishing:false,uploads:false},limits:initial.limits,if_updated_at:initial.updated_at};
 assert.equal((await admin.request('/api/v1/admin/plans/basic','PATCH',plan)).status,200);
 const availability=await (await user.request(`/api/v1/menus/${menu.id}/availability`)).json();
 assert.equal((await user.request(`/api/v1/menus/${menu.id}/availability`,'PATCH',{version:availability.version,category:0,item:0,available:false})).status,403);
 assert.equal((await user.request(`/api/v1/uploads?organization=${org.id}`,'POST',{})).status,403);
 const path=`/api/v1/admin/subscriptions/${user.user}`,sub=(await (await admin.request(path)).json()).subscription;
 assert.equal((await admin.request(path,'PATCH',{action:'permissions',feature_overrides:{stores:true},if_updated_at:sub.updated_at})).status,200);
 assert.equal((await user.request('/api/v1/menus','POST',{...menuData(org),kind:'store',order_phone:'996700123456'})).status,201);
});

test('workspace modules are stored per organization and configurable only by its owner', async () => {
  const db = new LocalD1(), owner = new Client(db), editor = new Client(db, 'editor', 'editor@example.net');
  const legacy = await owner.createOrg();
  assert.equal(legacy.modules, null);
  const path = '/api/v1/organizations';
  assert.equal((await owner.request(path, 'POST', {name: 'Invalid', modules: ['unknown']})).status, 400);
  const created = await owner.request(path, 'POST', {name: 'Магазин', business_type: 'retail', modules: ['store']});
  assert.equal(created.status, 201);
  const workspace = await created.json(), detail = `${path}/${workspace.id}`;
  assert.equal(workspace.business_type, 'retail');
  assert.deepEqual(workspace.modules, ['store']);

  await editor.session();
  db.sqlite.prepare('INSERT INTO memberships (organization_id,user_id,role) VALUES (?,?,?)').run(workspace.id, editor.user, 'editor');
  assert.deepEqual((await (await editor.request(detail)).json()).modules, ['store']);
  assert.equal((await editor.request(detail, 'PATCH', {modules: ['page']})).status, 403);
  assert.equal((await owner.request(detail, 'PATCH', {modules: []})).status, 400);
  assert.equal((await owner.request(detail, 'PATCH', {modules: ['store', 'page']})).status, 200);
  const list = await (await owner.request(path)).json();
  assert.deepEqual(list.find(item => item.id === workspace.id).modules, ['store', 'page']);
  assert.equal(list.find(item => item.id === legacy.id).modules, null);
});
