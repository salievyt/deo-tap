import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { handleApi } from './api.js';
import { PRESETS, KEYS, cssVars, themeClasses, contrastRatio, resolveTheme, themeWarnings, validateTheme, ThemeError, isPristine, PAGE_LEGACY } from '../shared/theme.js';

// Same explicit SQLite adapter as api.test.mjs (all drizzle migrations applied).
class LocalD1 {
  constructor() {
    this.sqlite = new DatabaseSync(':memory:');
    this.sqlite.exec('PRAGMA foreign_keys=ON;');
    for (const migration of readdirSync(new URL('../drizzle/', import.meta.url)).filter(name => name.endsWith('.sql')).sort()) this.sqlite.exec(readFileSync(new URL(`../drizzle/${migration}`, import.meta.url), 'utf8'));
  }
  prepare(sql) {
    const db = this;
    return {
      bind(...values) { this.values = values; return this; }, values: [],
      async first() { return db.sqlite.prepare(sql).get(...this.values) ?? null; },
      async all() { return {results: db.sqlite.prepare(sql).all(...this.values), success: true}; },
      async run() { const result = db.sqlite.prepare(sql).run(...this.values); return {success: true, meta: {changes: result.changes}}; },
    };
  }
  async batch(statements) {
    this.sqlite.exec('BEGIN');
    try { const results = []; for (const statement of statements) results.push(await statement.run()); this.sqlite.exec('COMMIT'); return results; }
    catch (error) { this.sqlite.exec('ROLLBACK'); throw error; }
  }
}
class Client {
  constructor(db, user = 'theme-owner', email = 'owner@example.net') { this.env = {DB: db}; this.user = user; this.email = email; this.cookie = ''; }
  async request(path, method = 'GET', body) {
    const headers = {'Content-Type': 'application/json', 'Origin': 'https://deo.test', ...(this.user ? {'oai-authenticated-user-id': this.user, 'oai-authenticated-user-email': this.email} : {}), ...(this.cookie ? {'Cookie': this.cookie, 'X-CSRFToken': this.cookie.split('=')[1]} : {})};
    const response = await handleApi(new Request(`https://deo.test${path}`, {method, headers, ...(body !== undefined ? {body: JSON.stringify(body)} : {})}), this.env);
    if (response?.headers.has('set-cookie')) this.cookie = response.headers.get('set-cookie').split(';')[0];
    return response;
  }
  async json(path, method, body, status = 200) {
    const response = await this.request(path, method, body);
    assert.equal(response.status, status, `${method || 'GET'} ${path}: ${await response.clone().text()}`);
    return response.json();
  }
}
async function setup() {
  const db = new LocalD1(), owner = new Client(db), visitor = new Client(db, null);
  await owner.request('/api/v1/auth/session');
  const org = await owner.json('/api/v1/organizations', 'POST', {name: 'Кафе', business_type: 'cafe'}, 201);
  const page = await owner.json('/api/v1/pages', 'POST', {organization: org.id, title: 'Аруу', blocks: [{kind: 'link', title: 'Меню', value: 'https://example.net'}]}, 201);
  const menu = await owner.json('/api/v1/menus', 'POST', {organization: org.id, title: 'Меню', categories: [{title: 'Кофе', items: [{title: 'Латте', price: '190.00'}]}]}, 201);
  return {db, owner, visitor, org, page, menu};
}
const SAFE_CSS = /^[A-Za-z0-9 #:;,."()%-]*$/;
const BAD_COLORS = ['red; color:blue', '#fff', '#ffffff;}', '#ffffff\n', '</style><script>', ['#ffffff'], 123, 1.5, true, {a: 1}, 'red'];
const BAD_THEMES = [{colour: '#ffffff'}, {font: 'comic'}, {font: ['system']}, {font: 'constructor'}, {preset: '__proto__'}, {preset: 'toString'}, {radius: 'huge'}, {radius: 'hasOwnProperty'},
  {button_style: 'ghost'}, {mode: 'night'}, {preset: 'nope'}, {preset: ['cafe']}, {cover_url: 'http://example.com/a.jpg'}, {cover_url: 'javascript:alert(1)'},
  {cover_url: 'https://example.com/' + 'a'.repeat(2100)}, {cover_url: 5}, {cover_url: 'https://user:pw@example.com/a.jpg'}, {cover_url: 'https://example.com/a b.jpg'}, {cover_url: '//example.com/a.jpg'}];
const CSP_HASHES = ['sha256-TFHgacYuveOgtE4HGoDW/WoFSolwoFvP7hMCsAIBXEY=', 'sha256-8O4UkwZW4qH46UoczgsqL3PPnYu++MK1u0XDwvuegDo='];
const styleOf = html => html.match(/<style>:root\{(.*?)\}/s)?.[1];

test('theme module: css variables are whitelist-only for every preset and stored garbage never reaches CSS', () => {
  for (const [key, preset] of Object.entries(PRESETS)) {
    const css = cssVars(preset.theme);
    assert.match(css, /^--brand-primary:#[0-9a-f]{6};/, key);
    assert.ok(SAFE_CSS.test(css), `${key}: ${css}`);
    for (const name of ['bg', 'surface', 'text', 'button-text', 'font', 'radius-btn', 'radius-card', 'muted', 'faint', 'border', 'focus', 'accent-text', 'accent-soft', 'accent-border', 'subtle']) assert.ok(css.includes(`--brand-${name}:`), `${key} ${name}`);
    assert.deepEqual(themeWarnings(preset.theme), [], key);
  }
  const css = cssVars({primary: 'red;}</style>', font: ['x'], radius: {a: 1}});
  assert.ok(SAFE_CSS.test(css));
  assert.ok(!css.includes('red'));
  assert.equal(contrastRatio('#ffffff', '#000000'), 21);
  assert.equal(contrastRatio('#777777', '#777777'), 1);
  for (const value of BAD_COLORS) assert.throws(() => validateTheme({primary: value}), ThemeError, String(value));
  for (const value of BAD_THEMES) assert.throws(() => validateTheme(value), ThemeError, JSON.stringify(value));
  assert.throws(() => validateTheme(JSON.parse('{"__proto__": {"primary": "#000000"}}')), ThemeError);
  for (const value of ['#ffffff', ['primary'], 7, true]) assert.throws(() => validateTheme(value), ThemeError);
  assert.deepEqual(validateTheme({primary: '#AB12CD', text: null}), {primary: '#ab12cd'});
  assert.equal(validateTheme({}), null);
  // Layers: fallback < org < own; an own preset beats an org colour.
  const org = {preset: 'shop', primary: '#123456'};
  assert.equal(resolveTheme({font: 'serif'}, org, 'legacy_orange').primary, '#123456');
  assert.equal(resolveTheme({font: 'serif'}, org, 'legacy_orange').radius, 'sharp');
  assert.equal(resolveTheme({preset: 'beauty'}, org, 'legacy_orange').primary, '#a23e6b');
  assert.equal(resolveTheme(null, null, 'legacy_forest').primary, '#4b7656');
  assert.equal(resolveTheme(null, null, 'menu_classic').primary, '#f08331');
  assert.ok(isPristine(resolveTheme(null, null, 'legacy_graphite'), PAGE_LEGACY));
  assert.ok(!isPristine(resolveTheme({font: 'serif'}, null, 'legacy_graphite'), PAGE_LEGACY));
  // Legacy card buttons survive font/radius tweaks, but a custom colour makes "filled" really filled.
  assert.equal(themeClasses(resolveTheme({font: 'serif'}, null, 'legacy_forest')), 'btn-filled mode-auto classic');
  assert.equal(themeClasses(resolveTheme({primary: '#123456'}, null, 'legacy_forest')), 'btn-filled mode-auto');
  assert.equal(themeClasses(PRESETS.cafe.theme), 'btn-filled mode-auto');
});

// SHA-256 of public HTML rendered by the worker before themes existed (commit e6354ad).
const LEGACY_HASHES = {'p-orange': '640dc547afa1209797731a16e2b9ffae935ee2d9990cc437412fa91b53fc2964', 'p-forest': 'd3f31e456654c83612d1e39b28d8b8094b12ccac565829aad1083a0146b94581', 'p-graphite': 'b1d48ef4462200890d58f5a40057077f9b2e1f8707ed88a2a9793ba6ab8ec550', 'm-menu': '141113b31406987ffedd421d0cb6f32f254c961f63b635b848c7850b740251ce', 'm-menu?lang=kg': '85737f5959a2b8e1f86a14ea11f8c72178ecdd2cb207c482bafb766baff51478', 'm-menu?lang=en': 'fbcccd3a874d695f74c91154cd01bbfaca8d75df10517cb81868a30c4895ebf3', 'm-store': '18e5487eca0e02d2dc4abbdb4310de2f3a00ec26df0fd1f6e94ab84918fea30d', 'm-store?lang=kg': '02ee009f071a2f31541c963f89ab29fa064a1967a0d0c2e38295b8b5b91f993e', 'm-store?lang=en': '9c6599cb2285dbd6fb1e39f26ff2ec67cb1743d7f56c6152828167a85312caa7'};
const legacyPage = accent => ({title: 'Аруу <b>', description: 'Описание', logo_url: 'https://example.net/l.png', accent, blocks: [{kind: 'link', title: 'Сайт', value: 'https://example.net/'}, {kind: 'phone', title: 'Звонок', value: '+996 555 123 456'}, {kind: 'text', title: 'Часы', value: '9–22'}]});
const legacyMenu = kind => ({title: 'Меню', title_kg: 'Меню KG', title_en: 'Menu', description: 'Д', description_kg: '', description_en: '', kind, order_phone: kind === 'store' ? '996700123456' : '', categories: [{title: 'Кофе', title_kg: '', title_en: 'Coffee', items: [{title: 'Латте', title_kg: '', title_en: 'Latte', description: 'Молоко', description_kg: '', description_en: '', price_cents: 19000, image_url: 'https://example.net/p.jpg', available: true}, {title: 'Чай', title_kg: '', title_en: '', description: '', description_kg: '', description_en: '', price_cents: 5050, image_url: '', available: false}]}]});
function seedLegacy(db) {
  db.sqlite.exec("INSERT INTO organizations(id,name,created_at,updated_at) VALUES (1,'Cafe','now','now')");
  db.sqlite.exec("INSERT INTO users(id,email,created_at) VALUES ('legacy-owner','legacy@example.net','now')");
  db.sqlite.exec("INSERT INTO memberships(organization_id,user_id,role) VALUES (1,'legacy-owner','owner')");
  db.sqlite.exec("INSERT INTO subscriptions(user_id,plan,status,expires_at,created_at,updated_at) VALUES ('legacy-owner','business','active','2099-01-01T00:00:00.000Z','now','now')");
  const routes = {};
  let id = 1;
  for (const accent of ['orange', 'forest', 'graphite']) {
    db.sqlite.prepare('INSERT INTO pages(id,organization_id,slug,draft_json,published_json,created_at,updated_at) VALUES (?,1,?,?,?,?,?)').run(id++, `legacy-page-${accent}`, JSON.stringify(legacyPage(accent)), JSON.stringify(legacyPage(accent)), 'now', 'now');
    routes[`p-${accent}`] = [`/p/legacy-page-${accent}`];
  }
  for (const kind of ['menu', 'store']) {
    db.sqlite.prepare('INSERT INTO menus(id,organization_id,slug,draft_json,published_json,created_at,updated_at) VALUES (?,1,?,?,?,?,?)').run(id++, `legacy-menu-${kind}`, JSON.stringify(legacyMenu(kind)), JSON.stringify(legacyMenu(kind)), 'now', 'now');
    for (const lang of ['', '?lang=kg', '?lang=en']) routes[`m-${kind}${lang}`] = [`/m/legacy-menu-${kind}${lang}`];
  }
  return routes;
}
async function assertLegacyBytes(db, routes) {
  const visitor = new Client(db, null);
  for (const [key, [path]] of Object.entries(routes)) {
    const response = await visitor.request(path);
    assert.equal(response.status, 200, path);
    const text = await response.text();
    assert.equal(createHash('sha256').update(text).digest('hex'), LEGACY_HASHES[key], `${key} changed`);
  }
}

test('pages and menus published before themes render byte-identically, also after republishing without a theme', async () => {
  const db = new LocalD1(), routes = seedLegacy(db);
  await assertLegacyBytes(db, routes);
  const forest = await (await new Client(db, null).request('/p/legacy-page-forest')).text();
  assert.ok(forest.includes('#4b7656') && !forest.includes('--brand-'));
  const menuHtml = await (await new Client(db, null).request('/m/legacy-menu-menu')).text();
  assert.ok(menuHtml.includes('<body style="--accent:#f08331">') && !menuHtml.includes('--brand-'));
  // Republishing freezes the complete legacy preset into the snapshot; the look stays the same bytes.
  const owner = new Client(db, 'legacy-owner', 'legacy@example.net');
  await owner.request('/api/v1/auth/session');
  for (const [kind, ids] of [['pages', [1, 2, 3]], ['menus', [4, 5]]]) for (const id of ids) await owner.json(`/api/v1/${kind}/${id}/publish`, 'POST');
  const frozen = JSON.parse(db.sqlite.prepare('SELECT published_json FROM pages WHERE id=2').get().published_json);
  assert.deepEqual(frozen.theme, PRESETS.legacy_forest.theme);
  assert.equal(JSON.parse(db.sqlite.prepare('SELECT published_json FROM menus WHERE id=4').get().published_json).theme.preset, 'menu_classic');
  await assertLegacyBytes(db, routes);
});

test('theme validation rejects injection, unknown keys and non-https covers on pages, menus and organizations', async () => {
  const {owner, org, page, menu} = await setup();
  const urls = [`/api/v1/pages/${page.id}`, `/api/v1/menus/${menu.id}`];
  for (const url of urls) {
    for (const key of ['primary', 'background', 'surface', 'text', 'button_text']) for (const value of BAD_COLORS) {
      assert.equal((await owner.request(url, 'PATCH', {theme: {[key]: value}})).status, 400, `${url} ${key} ${JSON.stringify(value)}`);
    }
    for (const theme of [...BAD_THEMES, '#ffffff', ['primary'], 7]) assert.equal((await owner.request(url, 'PATCH', {theme})).status, 400, `${url} ${JSON.stringify(theme)}`);
    assert.equal((await owner.json(url)).theme, null);
  }
  for (const theme of [{primary: 'red'}, [1], {colour: '#000000'}, {cover_url: 'javascript:alert(1)'}]) assert.equal((await owner.request(`/api/v1/organizations/${org.id}/theme`, 'PATCH', {theme})).status, 400);
  assert.equal((await owner.request(`/api/v1/organizations/${org.id}/theme`, 'PATCH', {})).status, 400);
  assert.equal((await owner.request('/api/v1/pages', 'POST', {organization: org.id, title: 'X', theme: {primary: '#fff'}})).status, 400);
});

test('valid themes are normalized, replaced whole and reported with resolved values and contrast warnings', async () => {
  const {owner, page, menu} = await setup();
  const url = `/api/v1/pages/${page.id}`;
  const saved = await owner.json(url, 'PATCH', {theme: {preset: 'cafe', primary: '#AB12CD', font: 'serif', radius: 'round', button_style: 'pill', mode: 'dark', cover_url: 'https://example.com/cover.jpg', text: null}});
  assert.deepEqual(saved.theme, {preset: 'cafe', primary: '#ab12cd', font: 'serif', radius: 'round', button_style: 'pill', mode: 'dark', cover_url: 'https://example.com/cover.jpg'});
  assert.equal(saved.theme_resolved.primary, '#ab12cd');
  assert.equal(saved.theme_resolved.background, PRESETS.cafe.theme.background);
  assert.deepEqual(Object.keys(saved.theme_resolved).sort(), [...KEYS].sort());
  assert.equal((await owner.json(url, 'PATCH', {title: 'Новое имя'})).theme.font, 'serif');
  assert.deepEqual((await owner.json(url, 'PATCH', {theme: {font: 'mono'}})).theme, {font: 'mono'});
  const cleared = await owner.json(url, 'PATCH', {theme: null});
  assert.equal(cleared.theme, null);
  assert.equal(cleared.theme_resolved.preset, 'legacy_orange');
  assert.equal((await owner.json(url, 'PATCH', {accent: 'graphite'})).theme_resolved.primary, '#555b66');
  const warned = await owner.json(url, 'PATCH', {theme: {primary: '#ffff00', button_text: '#ffffff', text: '#eeeeee', background: '#ffffff'}});
  assert.deepEqual(new Set(warned.theme_warnings.map(w => w.code)), new Set(['text_background', 'text_surface', 'button_text']));
  assert.equal(warned.theme_warnings[0].minimum, 4.5);
  assert.equal((await owner.json(`/api/v1/menus/${menu.id}`, 'PATCH', {theme: {primary: '#000000'}})).theme_resolved.primary, '#000000');
});

test('publishing freezes the theme: drafts and organization changes reach visitors only after republish', async () => {
  const {db, owner, visitor, org, page, menu} = await setup();
  const pageUrl = `/api/v1/pages/${page.id}`, menuUrl = `/api/v1/menus/${menu.id}`, orgUrl = `/api/v1/organizations/${org.id}/theme`;
  await owner.json(`${pageUrl}/publish`, 'POST');
  let live = await (await visitor.request(`/p/${page.slug}`)).text();
  assert.ok(live.includes('--accent:#f08331') && !live.includes('--brand-'));
  await owner.json(pageUrl, 'PATCH', {theme: {primary: '#123456', button_style: 'outline'}});
  live = await (await visitor.request(`/p/${page.slug}`)).text();
  assert.ok(!live.includes('#123456'));
  await owner.json(`${pageUrl}/publish`, 'POST');
  live = await (await visitor.request(`/p/${page.slug}`)).text();
  assert.ok(live.includes('--brand-primary:#123456'));
  assert.ok(live.includes('<body class="btn-outline mode-auto" style="--accent:#123456">'));
  assert.ok(live.includes('<meta name="theme-color" content="#123456">'));
  const css = styleOf(live);
  assert.ok(SAFE_CSS.test(css), css);
  const snapshot = JSON.parse(db.sqlite.prepare('SELECT published_json FROM pages WHERE id=?').get(page.id).published_json);
  assert.equal(snapshot.theme.primary, '#123456');
  assert.equal(snapshot.accent, 'orange');
  for (const key of ['theme_resolved', 'theme_warnings', 'theme_inherited', 'organization_theme']) assert.ok(!(key in snapshot), key);

  // Organization layer: page own keys win, menu inherits; live pages keep their frozen theme.
  await owner.json(orgUrl, 'PATCH', {theme: {preset: 'shop', primary: '#224466'}});
  await owner.json(pageUrl, 'PATCH', {theme: {font: 'serif'}});
  const draft = await owner.json(pageUrl);
  assert.deepEqual([draft.theme_resolved.primary, draft.theme_resolved.font, draft.theme_resolved.radius], ['#224466', 'serif', 'sharp']);
  assert.equal(draft.theme_inherited.primary, '#224466');
  assert.deepEqual(draft.organization_theme, {preset: 'shop', primary: '#224466'});
  assert.equal((await owner.json(menuUrl)).theme_resolved.primary, '#224466');
  assert.ok((await (await visitor.request(`/p/${page.slug}`)).text()).includes('--brand-primary:#123456'));
  await owner.json(`${menuUrl}/publish`, 'POST');
  let menuLive = await (await visitor.request(`/m/${menu.slug}`)).text();
  assert.ok(menuLive.includes('--brand-primary:#224466') && menuLive.includes('class="btn-filled mode-light"'));
  await owner.json(orgUrl, 'PATCH', {theme: {preset: 'beauty', radius: 'round'}});
  menuLive = await (await visitor.request(`/m/${menu.slug}`)).text();
  assert.ok(menuLive.includes('--brand-primary:#224466') && !menuLive.includes('#a23e6b'));
  await owner.json(`${menuUrl}/publish`, 'POST');
  assert.ok((await (await visitor.request(`/m/${menu.slug}`)).text()).includes('--brand-primary:#a23e6b'));
  // Back to no theme anywhere -> legacy bytes again (no brand layer).
  await owner.json(orgUrl, 'PATCH', {theme: null});
  await owner.json(pageUrl, 'PATCH', {theme: null});
  await owner.json(`${pageUrl}/publish`, 'POST');
  assert.ok(!(await (await visitor.request(`/p/${page.slug}`)).text()).includes('--brand-'));
});

test('cover image is https-only, escaped and rendered without referrer; tampered snapshots fall back safely', async () => {
  const {db, owner, visitor, page, menu} = await setup();
  await owner.json(`/api/v1/pages/${page.id}`, 'PATCH', {theme: {cover_url: 'https://example.com/c.jpg?a=1&b="2"'}});
  await owner.json(`/api/v1/pages/${page.id}/publish`, 'POST');
  const live = await (await visitor.request(`/p/${page.slug}`)).text();
  assert.ok(live.includes('<img class="cover" src="https://example.com/c.jpg?a=1&amp;b=%222%22" alt="" referrerpolicy="no-referrer">'), live);
  await owner.json(`/api/v1/menus/${menu.id}`, 'PATCH', {theme: {preset: 'restaurant', cover_url: 'https://example.com/m.jpg'}});
  await owner.json(`/api/v1/menus/${menu.id}/publish`, 'POST');
  const menuLive = await (await visitor.request(`/m/${menu.slug}`)).text();
  assert.ok(menuLive.includes('<img class="cover" src="https://example.com/m.jpg" alt="" referrerpolicy="no-referrer">'));
  assert.ok(menuLive.includes('class="btn-outline mode-dark"') && menuLive.includes('color-scheme:dark'));
  const snapshot = JSON.parse(db.sqlite.prepare('SELECT published_json FROM pages WHERE id=?').get(page.id).published_json);
  snapshot.accent = 'forest';
  snapshot.theme = {primary: 'red;}</style><script>alert(1)</script>', cover_url: 'javascript:alert(1)'};
  db.sqlite.prepare('UPDATE pages SET published_json=? WHERE id=?').run(JSON.stringify(snapshot), page.id);
  const tampered = await (await visitor.request(`/p/${page.slug}`)).text();
  assert.ok(tampered.includes('--accent:#4b7656') && !tampered.includes('<script') && !tampered.includes('javascript:') && !tampered.includes('--brand-'));
});

test('organization theme is owner/admin only, audited, and isolated from other organizations', async () => {
  const {db, owner, org} = await setup();
  const url = `/api/v1/organizations/${org.id}/theme`;
  const admin = new Client(db, 'theme-admin', 'admin@example.net'), editor = new Client(db, 'theme-editor', 'editor@example.net'), stranger = new Client(db, 'theme-stranger', 'stranger@example.net');
  for (const client of [admin, editor, stranger]) await client.request('/api/v1/auth/session');
  await owner.json(`/api/v1/organizations/${org.id}/members`, 'POST', {email: admin.email, role: 'admin'}, 201);
  await owner.json(`/api/v1/organizations/${org.id}/members`, 'POST', {email: editor.email, role: 'editor'}, 201);
  const initial = await owner.json(url);
  assert.equal(initial.theme, null);
  assert.equal(initial.suggested_preset, 'cafe');
  assert.equal(initial.theme_resolved.preset, 'legacy_orange');
  assert.deepEqual((await owner.json(url, 'PATCH', {theme: {primary: '#AA0000'}})).theme, {primary: '#aa0000'});
  const log = db.sqlite.prepare("SELECT * FROM audit_logs WHERE action='organization_theme_updated'").all();
  assert.equal(log.length, 1);
  assert.equal(log[0].user_id, owner.user);
  assert.deepEqual(JSON.parse(log[0].changes_json), {theme: {before: null, after: {primary: '#aa0000'}}});
  assert.equal(JSON.parse(db.sqlite.prepare('SELECT theme_json FROM organizations WHERE id=?').get(org.id).theme_json).primary, '#aa0000');
  assert.equal((await admin.json(url, 'PATCH', {theme: null})).theme, null);
  for (const method of ['GET', 'PATCH']) {
    assert.equal((await editor.request(url, method, method === 'PATCH' ? {theme: {primary: '#000000'}} : undefined)).status, 403);
    assert.equal((await stranger.request(url, method, method === 'PATCH' ? {theme: null} : undefined)).status, 404);
  }
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action='organization_theme_updated'").get().n, 2);
  // Ordinary organization PATCH stays modules-only and never writes the theme.
  await owner.json(`/api/v1/organizations/${org.id}`, 'PATCH', {modules: ['menu'], theme: {primary: '#000000'}});
  assert.equal(db.sqlite.prepare('SELECT theme_json FROM organizations WHERE id=?').get(org.id).theme_json, null);
});

test('themed store keeps the CSP-pinned inline scripts byte-identical', async () => {
  const {owner, visitor, org} = await setup();
  const store = await owner.json('/api/v1/menus', 'POST', {organization: org.id, kind: 'store', order_phone: '996700123456', title: 'Магазин', theme: {preset: 'beauty'}, categories: [{title: 'Уход', items: [{title: 'Крем', price: '500'}]}]}, 201);
  await owner.json(`/api/v1/menus/${store.id}/publish`, 'POST');
  const response = await visitor.request(`/m/${store.slug}`), body = await response.text(), csp = response.headers.get('content-security-policy');
  assert.ok(body.includes('--brand-primary:#a23e6b') && body.includes('class="btn-pill mode-light"'));
  const scripts = [...body.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => `sha256-${createHash('sha256').update(match[1]).digest('base64')}`);
  assert.deepEqual(scripts, CSP_HASHES);
  for (const hash of CSP_HASHES) assert.ok(csp.includes(`'${hash}'`));
  assert.ok(csp.includes("style-src 'unsafe-inline'") && csp.includes('img-src https:') && !csp.includes('font-src'));
});

test('missing organizations.theme_json column degrades to "no organization theme" instead of failing', async () => {
  const {db, owner, visitor, page} = await setup();
  db.sqlite.exec('ALTER TABLE organizations DROP COLUMN theme_json');
  const draft = await owner.json(`/api/v1/pages/${page.id}`, 'PATCH', {theme: {preset: 'coffee'}});
  assert.equal(draft.organization_theme, null);
  await owner.json(`/api/v1/pages/${page.id}/publish`, 'POST');
  assert.ok((await (await visitor.request(`/p/${page.slug}`)).text()).includes(`--brand-primary:${PRESETS.coffee.theme.primary}`));
  assert.equal((await owner.request('/api/v1/pages')).status, 200);
});

test('system admin publish freezes the resolved theme with the organization layer', async () => {
  const {db, owner, visitor, org, page} = await setup();
  await owner.json(`/api/v1/organizations/${org.id}/theme`, 'PATCH', {theme: {preset: 'coffee'}});
  const staff = new Client(db, 'deo-owner', 'salievyt@gmail.com');
  await staff.request('/api/v1/auth/session');
  await staff.json(`/api/v1/admin/pages/${page.id}/publish`, 'POST');
  const snapshot = JSON.parse(db.sqlite.prepare('SELECT published_json FROM pages WHERE id=?').get(page.id).published_json);
  assert.deepEqual(snapshot.theme, PRESETS.coffee.theme);
  assert.ok((await (await visitor.request(`/p/${page.slug}`)).text()).includes(`--brand-primary:${PRESETS.coffee.theme.primary}`));
});
