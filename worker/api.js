import {FEATURES,LIMITS} from '../shared/plan-policy.js';
import {getPlan,getPlans,applyPlan} from './plan-policy.js';
import { subscriptionQuote } from '../shared/subscription-pricing.js';
import { ThemeError, validateTheme, safeTheme, resolveTheme, pageFallback, isPristine, cssVars, themeClasses, themeWarnings, MENU_DEFAULT, ORG_FALLBACK, PAGE_LEGACY, BUSINESS_PRESET } from '../shared/theme.js';
import { PLANS, DAY, subscriptionData, accountSubscription, ensureSubscription, organizationSubscriptionActive } from './subscriptions.js';
import { isSystemAdmin, SYSTEM_OWNER_EMAIL } from './system-access.js';
import qrcode from 'qrcode-generator';
import { appIdentity, appSessionData, handleAppAuth, renewAppSession } from './auth.js';
import { venueApi, guestApi } from './venue.js';
import { VENUE_LIMITS } from '../shared/venue-config.js';

// This module runs behind Sites dispatch, which owns and overwrites oai-authenticated-*.
// No query/body/local-storage identity is accepted. The Django source remains independent.
const STAFF_EMAIL = 'salievyt@gmail.com';
const SERVICE_ID = 'deo-managed-service';
const SERVICE_EMAIL = 'managed-service@deo-tap.invalid';
const MANAGERS = ['owner', 'admin'];
const EDITORS = ['owner', 'admin', 'editor'];
const MAX_BODY = 1024 * 1024;
const MAX_RESOURCES = 50;
const now = () => new Date().toISOString();
const enc = new TextEncoder();
class HttpError extends Error {
  constructor(status, detail, headers = {}, extra = {}) { super(detail); this.status = status; this.headers = headers; this.extra = extra; }
}
const fail = (status, detail) => { throw new HttpError(status, detail); };
function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {status, headers: {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', ...headers}});
}
function randomCode(bytes = 18) {
  let value = '';
  for (const byte of crypto.getRandomValues(new Uint8Array(bytes))) value += String.fromCharCode(byte);
  return btoa(value).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
function randomId() {
  const values = crypto.getRandomValues(new Uint32Array(2));
  return (values[0] & 0xfffff) * 4294967296 + values[1] || 1;
}
function id(value) {
  if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(Number(value)) || Number(value) <= 0) fail(400, 'Некорректный идентификатор.');
  return Number(value);
}
function text(value, field, max, required = false) {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) fail(400, `${field}: укажите ${required ? 'непустой ' : ''}текст до ${max} символов.`);
  return value.trim();
}
function https(value, field, blank = true) {
  const result = text(value, field, 2048);
  if (blank && !result) return '';
  let normalized;
  try {
    const url = new URL(result);
    if (url.protocol !== 'https:' || !url.hostname || url.username || url.password || /[\x00-\x20\x7f]/.test(result)) throw new Error();
    normalized = url.href;
    if (normalized.length > 2048) throw new Error();
  } catch { fail(400, `${field}: требуется корректная HTTPS-ссылка.`); }
  return normalized;
}
export function priceToCents(value) {
  const input = typeof value === 'number' ? String(value) : value;
  if (typeof input !== 'string' || !/^\d{1,10}(?:\.\d{1,2})?$/.test(input)) fail(400, 'Цена: укажите неотрицательное число с точностью до двух знаков.');
  const [whole, fraction = ''] = input.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}
function priceString(cents) { return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`; }
function parseContent(row, published = false) { return JSON.parse(published ? row.published_json : row.draft_json); }
function publicMenuData(content) {
  return {...content, categories: content.categories.map(category => ({...category, items: category.items.map(item => {
    const {price_cents, ...rest} = item;
    return {...rest, price: priceString(price_cents)};
  })}))};
}
function theme(value, field = 'Тема') {
  try { return validateTheme(value); } catch (error) { if (error instanceof ThemeError) fail(400, `${field}: ${error.message}`); throw error; }
}
const themeFallback = (kind, content) => kind === 'pages' ? pageFallback(content.accent) : MENU_DEFAULT;
// Stored org theme; tolerates a not-yet-migrated column (SELECT * never names it).
function organizationTheme(row) {
  try { return safeTheme(row?.theme_json ? JSON.parse(row.theme_json) : null); } catch { return null; }
}
async function organizationThemes(db, ids) {
  const result = new Map();
  for (const key of new Set(ids)) result.set(key, organizationTheme(await db.prepare('SELECT * FROM organizations WHERE id=?').bind(key).first()));
  return result;
}
// Publishing freezes the complete resolved theme; computed fields never reach storage.
function freezeTheme(kind, draft, orgTheme) {
  return {...draft, theme: resolveTheme(draft.theme, orgTheme, themeFallback(kind, draft))};
}
function serializeContent(row, kind, orgTheme = null) {
  const content = parseContent(row), own = safeTheme(content.theme), fallback = themeFallback(kind, content);
  const resolved = resolveTheme(own, orgTheme, fallback);
  return {id: row.id, organization: row.organization_id, slug: row.slug, ...(kind === 'menus' ? publicMenuData(content) : content), theme: own, organization_theme: orgTheme, theme_inherited: resolveTheme(null, orgTheme, fallback), theme_resolved: resolved, theme_warnings: themeWarnings(resolved), published: row.published_json !== null, published_at: row.published_at, updated_at: row.updated_at};
}
function serializeTag(row) {
  return {id: row.id, public_code: row.public_code, organization: row.organization_id, name: row.name, status: row.status, target_url: row.target_url, target_page: row.target_page, target_menu: row.target_menu, chip_type: row.chip_type, created_at: row.created_at, updated_at: row.updated_at};
}
async function payload(request) {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) fail(415, 'Требуется JSON.');
  if (Number(request.headers.get('content-length') || 0) > MAX_BODY) fail(413, 'Запрос слишком большой.');
  const raw = await request.text();
  if (enc.encode(raw).length > MAX_BODY) fail(413, 'Запрос слишком большой.');
  try {
    const value = JSON.parse(raw);
    if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error();
    return value;
  } catch { fail(400, 'Некорректный JSON.'); }
}
function cookie(request, name) {
  const match = request.headers.get('cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith(`${name}=`));
  return match?.slice(name.length + 1) || '';
}
function cookieExpires(age) { return new Date(age > 0 ? Date.now() + age * 1000 : 0).toUTCString(); }
function csrf(request) {
  if (request.headers.get('origin') !== new URL(request.url).origin) fail(403, 'Проверка источника запроса не пройдена. Обновите страницу.');
  const token = cookie(request, 'csrftoken');
  if (!/^[A-Za-z0-9_-]{43}$/.test(token) || request.headers.get('x-csrftoken') !== token) fail(403, 'Защитный токен устарел. Обновите страницу.');
}
function identity(request) {
  const userId = request.headers.get('oai-authenticated-user-id');
  const email = (request.headers.get('oai-authenticated-user-email') || '').trim().toLowerCase();
  if (!userId || userId === SERVICE_ID || userId.length > 256 || !email || email.length > 254) return null;
  return {id: userId, email, is_staff: email === STAFF_EMAIL};
}
/**
 * Managed-service API (server-to-server only):
 *   GET /internal/v1/session
 *   GET,POST /internal/v1/organizations
 *   GET /internal/v1/organizations/{id}
 *   GET,POST /internal/v1/pages or /menus
 *   GET,PATCH /internal/v1/pages/{id} or /menus/{id}
 *   POST /internal/v1/pages/{id}/publish or /unpublish (also /menus)
 *   GET /internal/v1/pages/{id}/qr or /menus/{id}/qr (published content only)
 *
 * Requires Authorization: Bearer <DEO_SERVICE_API_KEY>. Configure the secret at
 * runtime using >=32 cryptographically random bytes encoded as base64url or hex.
 * No query key, cookie, client identity, membership grants or physical tags are
 * accepted. Rotating the runtime key preserves the fixed service-owned data.
 * Existing visitor accounts and their memberships are never adopted by this API.
 */
async function serviceIdentity(request, env) {
  const configured = env.DEO_SERVICE_API_KEY;
  const match = /^Bearer ([A-Za-z0-9_-]{43,256})$/.exec(request.headers.get('authorization') || '');
  const reject = () => { throw new HttpError(401, 'Требуется служебная авторизация.', {'WWW-Authenticate': 'Bearer realm="DEO managed service"'}); };
  if (typeof configured !== 'string' || !/^[A-Za-z0-9_-]{43,256}$/.test(configured) || !match) reject();
  const [expected, supplied] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(configured)),
    crypto.subtle.digest('SHA-256', enc.encode(match[1])),
  ]);
  const left = new Uint8Array(expected), right = new Uint8Array(supplied);
  let difference = 0;
  // Fixed 32-byte digests; consume every byte without a secret-dependent exit.
  for (let index = 0; index < 32; index++) difference |= left[index] ^ right[index];
  if (difference !== 0) reject();
  return {id: SERVICE_ID, email: SERVICE_EMAIL, is_staff: false, is_service: true};
}
async function ensureServiceUser(db, user) {
  // Never UPDATE or adopt an existing visitor record if a reserved-ID collision occurs.
  await db.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?) ON CONFLICT(id) DO NOTHING').bind(user.id, user.email, now()).run();
  const existing = await db.prepare('SELECT email FROM users WHERE id=?').bind(user.id).first();
  if (!existing || existing.email !== SERVICE_EMAIL) fail(503, 'Служебная учётная запись недоступна.');
}
function qrResponse(target, filename) {
  const qr = qrcode(0, 'M'); qr.addData(target); qr.make();
  return new Response(qr.createSvgTag({scalable: true, margin: 4}), {headers: {'Content-Type': 'image/svg+xml; charset=utf-8', 'Content-Disposition': `attachment; filename="${filename}.svg"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff'}});
}
function publicBase(request, env) {
  return typeof env.PUBLIC_BASE_URL === 'string' && /^https:\/\/[^/]+$/.test(env.PUBLIC_BASE_URL) ? env.PUBLIC_BASE_URL : new URL(request.url).origin;
}
async function ensureUser(db, user) {
  await db.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET email=excluded.email').bind(user.id, user.email, now()).run();
  await ensureSubscription(db, user.id);
}
async function limit(db, request, user, scope = 'write', maximum = 600, seconds = 3600) {
  const stamp = Math.floor(Date.now() / 1000);
  const window = Math.floor(stamp / seconds);
  // Stable Sites identity for authenticated writes; Cloudflare edge IP for anonymous probes.
  const subject = user?.id || request.headers.get('cf-connecting-ip') || 'anonymous';
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(`${scope}:${subject}:${window}`));
  const key = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  const expires = (window + 1) * seconds;
  const count = await db.prepare('INSERT INTO rate_limits (key,attempts,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET attempts=attempts+1 RETURNING attempts').bind(key, expires).first();
  if (count.attempts > maximum) throw new HttpError(429, 'Слишком много запросов. Повторите позже.', {'Retry-After': String(expires - stamp)});
}
async function organization(db, user, organizationId, roles = EDITORS) {
  const row = await db.prepare('SELECT o.*, m.role FROM organizations o JOIN memberships m ON m.organization_id=o.id WHERE o.id=? AND m.user_id=?').bind(id(organizationId), user.id).first();
  if (!row) fail(404, 'Организация не найдена.');
  if (!roles.includes(row.role)) fail(403, 'Недостаточно прав.');
  return row;
}
async function owned(db, user, kind, resourceId) {
  // kind is exclusively selected from the fixed route whitelist, never from query SQL.
  const row = await db.prepare(`SELECT r.*, m.role FROM ${kind} r JOIN memberships m ON m.organization_id=r.organization_id WHERE r.id=? AND m.user_id=?`).bind(id(resourceId), user.id).first();
  if (!row) fail(404, 'Объект не найден.');
  return row;
}
function requireRole(row, roles) { if (!roles.includes(row.role)) fail(403, 'Недостаточно прав.'); }
function audit(db, user, org, kind, entityId, action, changes = {}) {
  return db.prepare('INSERT INTO audit_logs (id,user_id,organization_id,entity_type,entity_id,action,changes_json,created_at) VALUES (?,?,?,?,?,?,?,?)').bind(randomId(), user.id, org, kind, entityId, action, JSON.stringify(changes), now());
}
async function resourceLimit(db, table, organizationId, max = MAX_RESOURCES, resource = table) {
  const owners=await db.prepare("SELECT user_id FROM memberships WHERE organization_id=? AND role='owner'").bind(organizationId).all();
  let configured=false;
  for(const owner of owners.results){const sub=await accountSubscription(db,owner.user_id);if(sub?.can_manage && sub.status!=='exempt'){max=configured?Math.min(max,sub.limits[resource] ?? max):(sub.limits[resource] ?? max);configured=true;}}
  if(table==='menus'){const rows=await db.prepare("SELECT COUNT(*) AS count FROM menus WHERE organization_id=? AND COALESCE(json_extract(draft_json,'$.kind'),'menu')=?").bind(organizationId,resource==='stores'?'store':'menu').first();if(rows.count>=max)fail(409,'Достигнут лимит тарифа для этого типа объектов.');return;}
  const row = await db.prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE organization_id=?`).bind(organizationId).first();
  if (row.count >= max) fail(409, 'Достигнут лимит тарифа. Обратитесь в DEO TAP для расширения.');
}
function pageContent(data, previous = {}) {
  const value = {...{title: '', description: '', logo_url: '', accent: 'orange', blocks: []}, ...previous, ...data};
  const result = {
    title: text(value.title, 'Название', 160, true), description: text(value.description, 'Описание', 2000),
    logo_url: https(value.logo_url, 'Логотип'), accent: value.accent,
  };
  if (!['orange', 'forest', 'graphite'].includes(result.accent)) fail(400, 'Неизвестный цвет.');
  result.theme = theme(value.theme ?? null);
  if (!Array.isArray(value.blocks) || value.blocks.length > 30) fail(400, 'Допускается до 30 блоков.');
  result.blocks = value.blocks.map(block => {
    if (!block || !['link', 'text', 'phone'].includes(block.kind)) fail(400, 'Неизвестный тип блока.');
    const item = {kind: block.kind, title: text(block.title, 'Заголовок блока', 120, true), value: text(block.value, 'Содержимое блока', 2000, true)};
    if (item.kind === 'link') item.value = https(item.value, 'Ссылка', false);
    if (item.kind === 'phone' && !/^\+?[0-9 ()-]{5,30}$/.test(item.value)) fail(400, 'Укажите корректный телефон.');
    return item;
  });
  return result;
}
const translationFields = ['title', 'title_kg', 'title_en', 'description', 'description_kg', 'description_en'];
function translations(value, titleRequired = true) {
  return Object.fromEntries(translationFields.map(field => [field, text(value[field] ?? '', field.startsWith('title') ? 'Название' : 'Описание', field.startsWith('title') ? 160 : 2000, field === 'title' && titleRequired)]));
}
function menuContent(data, previous = {}) {
  const value = {...(previous.categories ? publicMenuData(previous) : previous), ...data};
  const result = translations(value);
  result.kind = value.kind ?? "menu";
  result.order_phone = value.order_phone ?? "";
  if (!["menu", "store"].includes(result.kind)) fail(400, "Неизвестный тип проекта.");
  if (typeof result.order_phone !== "string" || (result.order_phone && !/^[0-9]{8,15}$/.test(result.order_phone)) || (result.kind === "store" && !result.order_phone)) fail(400, "Укажите WhatsApp: 8–15 цифр с кодом страны.");
  result.theme = theme(value.theme ?? null);
  const categories = value.categories ?? [];
  if (!Array.isArray(categories) || categories.length > 30) fail(400, 'Допускается до 30 категорий.');
  let total = 0;
  result.categories = categories.map(category => {
    if (!category || typeof category !== 'object' || !Array.isArray(category.items) || category.items.length > 100) fail(400, 'В категории допускается до 100 блюд.');
    const translated = translations(category);
    total += category.items.length;
    return {title: translated.title, title_kg: translated.title_kg, title_en: translated.title_en, items: category.items.map(item => {
      if (!item || typeof item !== 'object') fail(400, 'Некорректное блюдо.');
      const available = item.available ?? true;
      if (typeof available !== 'boolean') fail(400, 'Наличие должно быть логическим значением.');
      return {...translations(item), price_cents: priceToCents(item.price), image_url: https(item.image_url ?? '', 'Фото'), available};
    })};
  });
  if (total > 300) fail(400, 'В меню допускается до 300 блюд.');
  return result;
}
async function tagsTarget(db, data, previous, org) {
  const value = {...{target_url: '', target_page: null, target_menu: null, chip_type: '', name: ''}, ...previous, ...data};
  const result = {name: text(value.name, 'Название метки', 200, true), chip_type: text(value.chip_type, 'Тип чипа', 64), target_url: https(value.target_url, 'Назначение'), target_page: value.target_page == null ? null : id(value.target_page), target_menu: value.target_menu == null ? null : id(value.target_menu)};
  if ([result.target_url, result.target_page, result.target_menu].filter(Boolean).length !== 1) fail(400, 'Выберите одно назначение: страницу, меню или HTTPS-ссылку.');
  for (const [field, table] of [['target_page', 'pages'], ['target_menu', 'menus']]) {
    if (result[field]) {
      const target = await db.prepare(`SELECT id FROM ${table} WHERE id=? AND organization_id=? AND published_json IS NOT NULL`).bind(result[field], org).first();
      if (!target) fail(400, 'Выберите опубликованную страницу или меню своей организации.');
    }
  }
  return result;
}
const workspaceModules = ['menu', 'store', 'page'];
function parseWorkspaceModules(value) {
  if (!Array.isArray(value) || !value.length ||
      value.some(module => !workspaceModules.includes(module)) ||
      new Set(value).size !== value.length) fail(400, 'Выберите один или несколько модулей.');
  return JSON.stringify(value);
}
function organizationData(row) {
  const {modules, ...data} = row;
  return {...data, modules: modules ? JSON.parse(modules) : null};
}
async function organizationsApi(request, db, user, route) {
  const method = request.method === 'HEAD' ? 'GET' : request.method;
  if (!route.length) {
    if (method === 'GET') {
      const rows = await db.prepare('SELECT o.id,o.name,o.created_at,o.business_type,o.modules,m.role FROM organizations o JOIN memberships m ON m.organization_id=o.id WHERE m.user_id=? ORDER BY o.created_at DESC').bind(user.id).all();
      return json(rows.results.map(organizationData));
    }
    if (method === 'POST') {
      const count = await db.prepare('SELECT COUNT(*) AS count FROM memberships WHERE user_id=? AND role=?').bind(user.id, 'owner').first();
      const maximum = (await accountSubscription(db,user.id)).limits.organizations;
      if (count.count >= maximum && !isSystemAdmin(user)) fail(409, `По вашему тарифу доступно организаций: ${maximum}.`);
      const data = await payload(request), key = randomId(), stamp = now();
      const name = text(data.name, 'Название организации', 200, true);
      const businessType = data.business_type ?? null;
      if (businessType !== null && !['cafe', 'retail', 'services', 'other'].includes(businessType)) fail(400, 'Выберите тип бизнеса.');
      const modules = data.modules === undefined ? null : parseWorkspaceModules(data.modules);
      await db.batch([
        db.prepare('INSERT INTO organizations (id,name,created_at,updated_at,business_type,modules) VALUES (?,?,?,?,?,?)').bind(key, name, stamp, stamp, businessType, modules),
        db.prepare('INSERT INTO memberships (organization_id,user_id,role) VALUES (?,?,?)').bind(key, user.id, 'owner'),
        audit(db, user, key, 'organization', key, 'organization_created'),
      ]);
      return json(organizationData({id: key, name, role: 'owner', created_at: stamp, business_type: businessType, modules}), 201);
    }
  } else if (route.length === 1 && ['GET', 'PATCH'].includes(method)) {
    const row = await organization(db, user, route[0]);
    if (method === 'PATCH') {
      requireRole(row, ['owner']);
      row.modules = parseWorkspaceModules((await payload(request)).modules);
      await db.batch([
        db.prepare('UPDATE organizations SET modules=?,updated_at=? WHERE id=?').bind(row.modules, now(), row.id),
        audit(db, user, row.id, 'organization', row.id, 'organization_modules_updated'),
      ]);
    }
    return json(organizationData({id: row.id, name: row.name, role: row.role, created_at: row.created_at, business_type: row.business_type, modules: row.modules}));
  } else if (route.length === 2 && route[1] === 'theme' && ['GET', 'PATCH'].includes(method)) {
    // Organization brand theme: owner/admin only; pages and menus inherit it on their next publish.
    const org = await organization(db, user, route[0], MANAGERS);
    let current = organizationTheme(org);
    if (method === 'PATCH') {
      if (!await organizationSubscriptionActive(db, org.id)) fail(402, 'Подписка владельца организации неактивна.');
      const data = await payload(request);
      if (!Object.hasOwn(data, 'theme')) fail(400, 'Передайте theme: объект темы или null.');
      const next = theme(data.theme);
      await db.batch([
        db.prepare('UPDATE organizations SET theme_json=?,updated_at=? WHERE id=?').bind(next ? JSON.stringify(next) : null, now(), org.id),
        audit(db, user, org.id, 'organization', org.id, 'organization_theme_updated', {theme: {before: current, after: next}}),
      ]);
      current = next;
    }
    const resolved = resolveTheme(current, null, ORG_FALLBACK);
    return json({organization: org.id, theme: current, theme_resolved: resolved, theme_warnings: themeWarnings(resolved), suggested_preset: Object.hasOwn(BUSINESS_PRESET, org.business_type ?? '') ? BUSINESS_PRESET[org.business_type] : null});
  } else if (route.length === 2 && route[1] === 'members') {
    const org = await organization(db, user, route[0]);
    await requireFeature(db,user,org.id,'team');
    if (method === 'GET') {
      const rows = await db.prepare('SELECT u.email,m.role FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.organization_id=?').bind(org.id).all();
      return json(rows.results);
    }
    if (method === 'POST') {
      if (!await organizationSubscriptionActive(db,org.id)) fail(402,'Подписка владельца организации неактивна.');
      requireRole(org, MANAGERS);
      const data = await payload(request), email = text(data.email, 'Email', 254, true).toLowerCase();
      if (!['admin', 'editor'].includes(data.role) || (data.role === 'admin' && org.role !== 'owner')) fail(403, 'Владелец может назначить администратора; администратор — редактора.');
      const matches = await db.prepare('SELECT id FROM users WHERE email=?').bind(email).all();
      if (matches.results.length === 0) fail(400, 'Сотрудник должен сначала войти на сайт.');
      if (matches.results.length !== 1) fail(409, 'Email используется в нескольких аккаунтах. Для выбора сотрудника обратитесь в DEO TAP.');
      const target = matches.results[0];
      if (target.id === SERVICE_ID) fail(403, 'Служебную учётную запись нельзя добавлять в клиентские организации.');
      const existing = await db.prepare('SELECT role FROM memberships WHERE organization_id=? AND user_id=?').bind(org.id, target.id).first();
      if (existing?.role === 'owner' || (existing?.role === 'admin' && org.role !== 'owner')) fail(403, 'Недостаточно прав для изменения этой роли.');
      await db.batch([
        db.prepare('INSERT INTO memberships (organization_id,user_id,role) VALUES (?,?,?) ON CONFLICT(organization_id,user_id) DO UPDATE SET role=excluded.role').bind(org.id, target.id, data.role),
        audit(db, user, org.id, 'organization', org.id, 'member_role_changed', {email, role: data.role}),
      ]);
      return json({email, role: data.role}, 201);
    }
  }
  fail(405, 'Метод не поддерживается.');
}
async function contentApi(request, db, user, kind, route) {
  const method = request.method === 'HEAD' ? 'GET' : request.method;
  if (!route.length && method === 'GET') {
    const rows = await db.prepare(`SELECT r.* FROM ${kind} r JOIN memberships m ON m.organization_id=r.organization_id WHERE m.user_id=? ORDER BY r.created_at DESC`).bind(user.id).all();
    const themes = await organizationThemes(db, rows.results.map(row => row.organization_id));
    return json(rows.results.map(row => serializeContent(row, kind, themes.get(row.organization_id))));
  }
  if (!route.length && method === 'POST') {
    const data = await payload(request), org = await organization(db, user, data.organization, MANAGERS);
    const resource=kind==='pages'?'pages':data.kind==='store'?'stores':'menus';
    await requireFeature(db,user,org.id,resource);
    await resourceLimit(db, kind, org.id,MAX_RESOURCES,resource);
    if (!await organizationSubscriptionActive(db,org.id)) fail(402,'Подписка владельца организации неактивна. Данные сохранены.');
    const content = kind === 'pages' ? pageContent(data) : menuContent(data);
    const key = randomId(), slug = randomCode(), stamp = now();
    await db.batch([
      db.prepare(`INSERT INTO ${kind} (id,organization_id,slug,draft_json,created_at,updated_at) VALUES (?,?,?,?,?,?)`).bind(key, org.id, slug, JSON.stringify(content), stamp, stamp),
      audit(db, user, org.id, kind, key, `${kind === 'pages' ? 'page' : 'menu'}_created`),
    ]);
    return json(serializeContent({id: key, organization_id: org.id, slug, draft_json: JSON.stringify(content), published_json: null, published_at: null, updated_at: stamp}, kind, organizationTheme(org)), 201);
  }
  if (route.length < 1 || route.length > 2) fail(404, 'Маршрут не найден.');
  const row = await owned(db, user, kind, route[0]);
  const resource=kind==='pages'?'pages':parseContent(row).kind==='store'?'stores':'menus';
  if(method!=='GET') await requireFeature(db,user,row.organization_id,resource);
  if(route[1]==='stats') await requireFeature(db,user,row.organization_id,'analytics');
  if(route[1]==='qr') await requireFeature(db,user,row.organization_id,'qr');
  if(['publish','unpublish'].includes(route[1]) || (route[1]==='availability' && method==='PATCH')) await requireFeature(db,user,row.organization_id,'publishing');
  if (method !== 'GET' && !await organizationSubscriptionActive(db,row.organization_id)) fail(402,'Подписка владельца организации неактивна. Данные сохранены.');
  const orgTheme = route.length === 1 || ['publish', 'unpublish'].includes(route[1]) ? (await organizationThemes(db, [row.organization_id])).get(row.organization_id) : null;
  if (route.length === 1 && method === 'GET') return json(serializeContent(row, kind, orgTheme));
  if(route.length===2 && route[1]==='qr' && method==='GET'){if(!row.published_json)fail(409,'Сначала опубликуйте объект.');return qrResponse(`${new URL(request.url).origin}/${kind==='pages'?'p':'m'}/${row.slug}`,`deo-tap-${row.slug}`);}
  if (kind === 'menus' && route.length === 2 && route[1] === 'stats' && method === 'GET') {
    const since = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
    const rows = await db.prepare('SELECT day,views FROM menu_views WHERE menu_id=? AND day>=? ORDER BY day').bind(row.id, since).all();
    return json({days: rows.results, total: rows.results.reduce((sum, day) => sum + day.views, 0), since});
  }
  if (kind === 'menus' && route.length === 2 && route[1] === 'availability') {
    requireRole(row, EDITORS);
    if (!row.published_json) fail(409, 'Сначала опубликуйте меню.');
    const content = parseContent(row, true);
    if (method === 'GET') return json({categories: publicMenuData(content).categories, version: row.published_json});
    if (method === 'PATCH') {
      const data = await payload(request);
      if (data.version !== row.published_json) fail(409, 'Меню изменилось. Откройте наличие заново.');
      if (!Number.isInteger(data.category) || !Number.isInteger(data.item) || typeof data.available !== 'boolean' || !content.categories[data.category]?.items[data.item]) fail(400, 'Выберите блюдо и его наличие.');
      content.categories[data.category].items[data.item].available = data.available;
      const snapshot = JSON.stringify(content);
      const changed = await db.prepare('UPDATE menus SET published_json=? WHERE id=? AND published_json=?').bind(snapshot, row.id, row.published_json).run();
      if (!changed.meta.changes) fail(409, 'Меню изменилось. Откройте наличие заново.');
      await audit(db, user, row.organization_id, kind, row.id, 'menu_availability_changed', {category: data.category, item: data.item, available: data.available}).run();
      return json({categories: publicMenuData(content).categories, version: snapshot});
    }
  }

  if (route.length === 1 && method === 'PATCH') {
    requireRole(row, EDITORS);
    const data = await payload(request);
    if ('organization' in data && id(data.organization) !== row.organization_id) fail(400, 'Нельзя передать объект другой организации.');
    if (data.if_updated_at && data.if_updated_at !== row.updated_at) fail(409, 'Черновик изменён на другом устройстве. Откройте меню заново.');
    const previous = parseContent(row), draft = kind === 'pages' ? pageContent(data, previous) : menuContent(data, previous);
    if(kind==='menus' && draft.kind!==previous.kind && (draft.kind==='store' || previous.kind==='store')){const target=draft.kind==='store'?'stores':'menus';await requireFeature(db,user,row.organization_id,target);await resourceLimit(db,'menus',row.organization_id,MAX_RESOURCES,target);}
    const stamp = now();
    const changed = await db.prepare(`UPDATE ${kind} SET draft_json=?,updated_at=? WHERE id=? AND updated_at=?`).bind(JSON.stringify(draft), stamp, row.id, row.updated_at).run();
    if (!changed.meta.changes) fail(409, 'Черновик изменён на другом устройстве. Откройте меню заново.');
    await audit(db, user, row.organization_id, kind, row.id, `${kind === 'pages' ? 'page' : 'menu'}_draft_saved`).run();
    return json(serializeContent({...row, draft_json: JSON.stringify(draft), updated_at: stamp}, kind, orgTheme));
  }
  if (route.length === 2 && ['publish', 'unpublish'].includes(route[1]) && method === 'POST') {
    requireRole(row, MANAGERS);
    const publish = route[1] === 'publish';
    const draft = kind === 'pages' ? pageContent(parseContent(row)) : menuContent(publicMenuData(parseContent(row)));
    if (publish && kind === 'menus' && !draft.categories.some(category => category.items.length)) fail(400, 'Добавьте хотя бы одно блюдо перед публикацией.');
    const stamp = now(), snapshot = publish ? JSON.stringify(freezeTheme(kind, draft, orgTheme)) : null;
    await db.batch([
      db.prepare(`UPDATE ${kind} SET published_json=?,published_at=?,updated_at=? WHERE id=?`).bind(snapshot, publish ? stamp : null, stamp, row.id),
      audit(db, user, row.organization_id, kind, row.id, `${kind === 'pages' ? 'page' : 'menu'}_${publish ? 'published' : 'unpublished'}`),
    ]);
    return json(serializeContent({...row, published_json: snapshot, published_at: publish ? stamp : null, updated_at: stamp}, kind, orgTheme));
  }
  fail(405, 'Метод не поддерживается.');
}
async function tagsApi(request, db, user, route, env) {
  const method = request.method === 'HEAD' ? 'GET' : request.method;
  if (!route.length && method === 'GET') {
    const rows = await db.prepare('SELECT t.* FROM tags t JOIN memberships m ON m.organization_id=t.organization_id WHERE m.user_id=? ORDER BY t.created_at DESC').bind(user.id).all();
    return json(rows.results.map(serializeTag));
  }
  if (!route.length && method === 'POST') {
    if (!user.is_staff) fail(403, 'Физические метки регистрирует сотрудник DEO TAP.');
    const data = await payload(request), org = await organization(db, user, data.organization, MANAGERS);
    await requireFeature(db,user,org.id,'tags');
    await resourceLimit(db, 'tags', org.id, 300);
    if (!await organizationSubscriptionActive(db,org.id)) fail(402,'Подписка владельца организации неактивна.');
    const target = await tagsTarget(db, data, {}, org.id), key = randomId(), code = randomCode(), stamp = now();
    const row = {id: key, organization_id: org.id, public_code: code, status: 'draft', ...target, created_at: stamp, updated_at: stamp};
    await db.batch([
      db.prepare('INSERT INTO tags (id,organization_id,public_code,name,status,target_url,target_page,target_menu,chip_type,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(key, org.id, code, target.name, 'draft', target.target_url, target.target_page, target.target_menu, target.chip_type, stamp, stamp),
      audit(db, user, org.id, 'tag', key, 'created', target),
    ]);
    return json(serializeTag(row), 201);
  }
  if (route.length < 1 || route.length > 2) fail(404, 'Маршрут не найден.');
  const row = await owned(db, user, 'tags', route[0]);
  if(method!=='GET')await requireFeature(db,user,row.organization_id,'tags');
  if(route[1]==='qr')await requireFeature(db,user,row.organization_id,'qr');
  if (method !== 'GET' && !await organizationSubscriptionActive(db,row.organization_id)) fail(402,'Подписка владельца организации неактивна. Данные сохранены.');
  if (route.length === 1 && method === 'GET') return json(serializeTag(row));
  if (route.length === 1 && method === 'PATCH') {
    requireRole(row, MANAGERS);
    const data = await payload(request);
    if ('organization' in data && id(data.organization) !== row.organization_id) fail(400, 'Передача метки требует административной процедуры.');
    const target = await tagsTarget(db, data, row, row.organization_id), stamp = now();
    await db.batch([
      db.prepare('UPDATE tags SET name=?,target_url=?,target_page=?,target_menu=?,chip_type=?,updated_at=? WHERE id=?').bind(target.name, target.target_url, target.target_page, target.target_menu, target.chip_type, stamp, row.id),
      audit(db, user, row.organization_id, 'tag', row.id, 'updated', target),
    ]);
    return json(serializeTag({...row, ...target, updated_at: stamp}));
  }
  if (route.length === 2 && ['activate', 'suspend'].includes(route[1]) && method === 'POST') {
    requireRole(row, MANAGERS);
    // Archived tags are retired hardware; only a separate admin procedure may revive them.
    if (row.status === 'archived') fail(409, 'Метка находится в архиве.');
    const status = route[1] === 'activate' ? 'active' : 'suspended', stamp = now();
    await db.batch([
      db.prepare('UPDATE tags SET status=?,updated_at=? WHERE id=?').bind(status, stamp, row.id),
      audit(db, user, row.organization_id, 'tag', row.id, 'status_changed', {before: row.status, after: status}),
    ]);
    return json(serializeTag({...row, status, updated_at: stamp}));
  }
  if (route.length === 2 && route[1] === 'qr' && method === 'GET') {
    return qrResponse(`${publicBase(request, env)}/t/${row.public_code}`, `deo-tap-${row.public_code}`);
  }
  fail(405, 'Метод не поддерживается.');
}
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[character]));
const css = `:root{font-family:Inter,ui-sans-serif,system-ui,-apple-system,sans-serif;color:#20231e;background:#f8f8f5;font-synthesis:none}*{box-sizing:border-box}body{margin:0}main{width:min(680px,100%);padding:42px 20px 32px;margin:auto}h1{font-size:clamp(32px,8vw,54px);letter-spacing:-.055em;line-height:1.06;margin:18px 0}h2{font-size:25px;letter-spacing:-.03em;margin:34px 0 14px}p{line-height:1.65;white-space:pre-line;overflow-wrap:anywhere}.description{color:#676b62}.brand{color:#7a7e73;font-size:11px;letter-spacing:.15em;font-weight:700;text-decoration:none}.logo{width:88px;height:88px;object-fit:contain;border-radius:24px;background:white}.blocks{display:grid;gap:12px;margin-top:30px}.block{padding:20px 22px;border-radius:20px;background:white;border:1px solid #e7e8df;overflow-wrap:anywhere}.button{display:flex;justify-content:space-between;gap:12px;align-items:center;text-decoration:none;color:inherit;font-weight:650}.button:hover{border-color:var(--accent);box-shadow:0 8px 24px #00000008}.button span{color:var(--accent)}.block h2{font-size:17px;margin:0}.block p{margin-bottom:0;color:#676b62}.item{display:grid;grid-template-columns:1fr auto;gap:16px;padding:20px 0;border-bottom:1px solid #e4e6dd}.item h3{margin:0;font-size:18px}.item p{font-size:14px;margin:6px 0 0;color:#74786d}.price{font-weight:700;white-space:nowrap;font-size:17px}.photo{width:100%;max-height:240px;object-fit:cover;border-radius:16px;grid-column:1/-1}.unavailable{opacity:.6}.badge{display:block;font-size:11px;font-weight:600;margin-top:8px;color:#ad5c25}.languages{display:flex;gap:8px;margin:24px 0}.languages a{padding:9px 14px;border-radius:999px;text-decoration:none;color:#565d51;border:1px solid #dfe2d8;font-size:12px}.languages [aria-current]{background:#20231e;color:white;border-color:#20231e}footer{padding-top:40px;margin-top:36px;border-top:1px solid #e2e4da;color:#777c70;font-size:12px}footer a{color:inherit}.empty{padding:30px 0;color:#74786d}@media(prefers-color-scheme:dark){:root{color:#f0f2eb;background:#141713}.block{background:#20251e;border-color:#343d2f}.description,.item p,.block p{color:#b1b8a8}.languages a{color:#d1d7c8;border-color:#3b4633}.languages [aria-current]{background:#e0e8d7;color:#20231e}.item,footer{border-color:#35402e}}`;
const menuCss = `[hidden]{display:none!important}.menu-search{margin:24px 0;padding:18px;border:1px solid #ddd;border-radius:18px}.menu-search label{display:block;font-size:14px}.menu-search input[type=search]{width:100%;padding:14px;margin:10px 0 16px;border:1px solid #aaa;border-radius:12px;font:inherit;background:transparent;color:inherit}.stock-filter{display:flex!important;align-items:center;gap:8px;min-height:32px}main.menu-page{width:min(1040px,100%);padding:42px 20px 32px}.menu-page>.description{max-width:720px}.menu-page .menu-category{margin-top:38px}.menu-page .menu-category>h2{margin:0 0 18px}.menu-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:18px}.menu-item{display:flex;flex-direction:column;min-width:0;overflow:hidden;border:1px solid #e3e5dc;border-radius:22px;background:#fff;box-shadow:0 5px 22px #20231e04}.menu-photo-frame{aspect-ratio:4/3;overflow:hidden;background:#ecece5}.menu-page .photo{display:block;width:100%;height:100%;max-height:none;object-fit:cover;border-radius:0}.menu-item-content{display:flex;flex-direction:column;flex:1;padding:21px;min-width:0}.menu-item h3{margin:0;font-size:20px;font-weight:650;letter-spacing:-.025em;line-height:1.3;overflow-wrap:anywhere}.menu-item p{margin:9px 0 0;font-size:14px;line-height:1.65;color:#676e60}.menu-item-meta{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;margin-top:auto;padding-top:22px}.menu-item-meta .price{font-size:19px;letter-spacing:-.025em}.menu-item .badge{margin:0;padding:6px 9px;border-radius:7px;font-size:10px;line-height:1.3;color:#8d4b1d;background:#fff0df}.menu-item.unavailable{opacity:1}.menu-item.unavailable .photo{opacity:.65}.menu-item.unavailable .price{color:#73796b}@media(min-width:700px){main.menu-page{padding:56px 32px 40px}.menu-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:24px}.menu-page .menu-category{margin-top:44px}.menu-item-content{padding:23px}}@media(prefers-color-scheme:dark){.menu-item{background:#20251e;border-color:#343d2f;box-shadow:none}.menu-photo-frame{background:#282f24}.menu-item p{color:#b1b8a8}.menu-item .badge{background:#462d1c;color:#ffc994}.menu-item.unavailable .price{color:#b1b8a8}}`;
// Brand theme layer. Emitted only for themed snapshots (never for the pristine
// pre-theme look, which keeps the exact legacy bytes). Static CSS: every value is
// a var(--brand-*) produced by cssVars() or a constant. "body " prefixes out-rank
// the unscoped base rules, including their prefers-color-scheme:dark overrides.
const themeLayer = `html:root{color:var(--brand-text);background:var(--brand-bg);font-family:var(--brand-font)}body .description,body .block p,body .menu-item p{color:var(--brand-muted)}body .brand,body .item p,body .empty,body footer,body .menu-item.unavailable .price{color:var(--brand-faint)}body .logo{background:var(--brand-surface)}body .block{background:var(--brand-surface);border-color:var(--brand-border);border-radius:var(--brand-radius-card)}body .item,body footer{border-color:var(--brand-border)}body .badge{color:var(--brand-accent-text)}body .languages a{color:var(--brand-muted);border-color:var(--brand-border)}body .languages [aria-current]{background:var(--brand-text);color:var(--brand-surface);border-color:var(--brand-text)}body .menu-search{border-color:var(--brand-border);border-radius:var(--brand-radius-card)}body .menu-search input[type=search]{border-color:var(--brand-faint);border-radius:var(--brand-radius-btn)}body .menu-item{background:var(--brand-surface);border-color:var(--brand-border);border-radius:var(--brand-radius-card);box-shadow:0 5px 22px #20231e04}body .menu-photo-frame{background:var(--brand-subtle)}body .menu-item .badge{color:var(--brand-accent-text);background:var(--brand-accent-soft)}body [data-add-product],body #store-cart button,body #store-checkout:not([hidden]){background:var(--brand-primary);color:var(--brand-button-text);border-radius:var(--brand-radius-btn)}body [aria-label="Корзина"]{border-color:var(--brand-accent-border);border-radius:var(--brand-radius-card)}.cover{display:block;width:100%;height:auto;aspect-ratio:2/1;object-fit:cover;margin:18px 0 6px;border-radius:var(--brand-radius-card);background:var(--brand-subtle)}body a:focus-visible,body button:focus-visible,body input:focus-visible{outline:3px solid var(--brand-focus);outline-offset:3px}body.btn-filled:not(.classic) .button,body.btn-pill .button{background:var(--brand-primary);color:var(--brand-button-text);border-color:var(--brand-primary)}body.btn-filled:not(.classic) .button span,body.btn-pill .button span,body.btn-outline .button span{color:inherit}body.btn-filled:not(.classic) .button:hover,body.btn-pill .button:hover{filter:brightness(.94)}body.btn-outline .button{background:transparent;color:var(--brand-primary);border-color:var(--brand-primary);box-shadow:inset 0 0 0 1px var(--brand-primary)}body.btn-outline [data-add-product],body.btn-outline #store-cart button,body.btn-outline #store-checkout:not([hidden]){background:transparent;color:var(--brand-primary);box-shadow:inset 0 0 0 2px var(--brand-primary)}body.btn-pill .button,body.btn-pill [data-add-product],body.btn-pill #store-cart button,body.btn-pill #store-checkout:not([hidden]){border-radius:999px}`;
const themeDarkAuto = `@media(prefers-color-scheme:dark){html:root{color:#f0f2eb;background:#141713}body .block,body .menu-item,body .logo{background:#20251e;border-color:#343d2f;box-shadow:none}body .description,body .block p,body .menu-item p{color:#b1b8a8}body .brand,body .item p,body .empty,body footer,body .menu-item.unavailable .price{color:#9aa190}body .item,body footer,body .menu-search{border-color:#35402e}body .languages a{color:#d1d7c8;border-color:#3b4633}body .languages [aria-current]{background:#e0e8d7;color:#20231e;border-color:#e0e8d7}body .menu-photo-frame{background:#282f24}body .menu-item .badge{background:#462d1c;color:#ffc994}body.btn-outline .button,body.btn-outline [data-add-product],body.btn-outline #store-cart button,body.btn-outline #store-checkout:not([hidden]){color:inherit;border-color:currentColor;box-shadow:inset 0 0 0 2px currentColor}body a:focus-visible,body button:focus-visible,body input:focus-visible{outline-color:#f0f2eb}}`;
const colorScheme = {light: 'light', dark: 'dark', auto: 'light dark'};
function themeStyle(resolved) {
  return `<style>:root{${cssVars(resolved)};color-scheme:${colorScheme[resolved.mode]}}${themeLayer}${resolved.mode === 'auto' ? themeDarkAuto : ''}</style>`;
}
function html(title, body, language = 'ru', accent = '#f08331', status = 200, mainClass = '', brand = null) {
  const extra = brand ? themeStyle(brand) : '';
  return new Response(`<!doctype html><html lang="${escape(language)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="${escape(accent)}"><title>${escape(title)} · DEO TAP</title><style>${css}${menuCss}
[data-add-product], #store-cart button {cursor:pointer;border:0;border-radius:12px;background:#f08331;color:#20180e;padding:12px 18px;font:inherit;font-weight:600;margin-top:12px;min-height:44px}
[aria-label="Корзина"] {padding:24px;border:1px solid #d9c8b5;border-radius:20px;margin:24px 0}
#store-checkout:not([hidden]) {display:inline-block;background:#f08331;color:#20180e;padding:14px 20px;border-radius:12px;font-weight:600;text-decoration:none}
#store-cart p {display:flex;align-items:center;justify-content:space-between;gap:12px}
</style>${extra}</head><body${brand ? ` class="${escape(themeClasses(brand))}"` : ''} style="--accent:${escape(accent)}"><main${mainClass ? ` class="${escape(mainClass)}"` : ''}>${body}<footer><a href="/">DEO TAP</a> · NFC и QR для бизнеса</footer></main>${mainClass === 'menu-page' ? menuSearchScript + storeCartScript : ''}</body></html>`, {status, headers: {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; img-src https:; style-src 'unsafe-inline'; script-src 'sha256-TFHgacYuveOgtE4HGoDW/WoFSolwoFvP7hMCsAIBXEY=' 'sha256-8O4UkwZW4qH46UoczgsqL3PPnYu++MK1u0XDwvuegDo='; base-uri 'none'; form-action 'none'; frame-ancestors 'none'", 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY'}});
}
function missing() { return html('Ссылка недоступна', '<div class="brand">DEO TAP</div><h1>Ссылка недоступна</h1><p class="description">Обратитесь к владельцу NFC-метки или QR-кода.</p>', 'ru', '#f08331', 404); }
async function publicContent(request, db, kind, slug) {
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(slug)) return missing();
  const row = await db.prepare(`SELECT id,organization_id,published_json FROM ${kind} WHERE slug=? AND published_json IS NOT NULL`).bind(slug).first();
  if (!row) return missing();
  if (!await organizationSubscriptionActive(db,row.organization_id,'public_access')) return subscriptionUnavailable();
  const content = parseContent(row, true);
  // Only the frozen snapshot decides the look; the pre-theme look renders the legacy bytes.
  const resolved = resolveTheme(content.theme, null, themeFallback(kind, content));
  const brand = isPristine(resolved, kind === 'pages' ? PAGE_LEGACY : [MENU_DEFAULT]) ? null : resolved;
  const cover = brand?.cover_url ? `<img class="cover" src="${escape(brand.cover_url)}" alt="" referrerpolicy="no-referrer">` : '';
  if (kind === 'pages') {
    const blocks = content.blocks.map(block => {
      if (block.kind === 'text') return `<section class="block"><h2>${escape(block.title)}</h2><p>${escape(block.value)}</p></section>`;
      const href = block.kind === 'phone' ? `tel:${block.value.replace(/[^+\d]/g, '')}` : block.value;
      return `<a class="block button" href="${escape(href)}"${block.kind === 'link' ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escape(block.title)}<span aria-hidden="true">↗</span></a>`;
    }).join('');
    return html(content.title, `<a class="brand" href="/">DEO TAP</a>${cover}${content.logo_url ? `<p><img class="logo" src="${escape(content.logo_url)}" alt="" referrerpolicy="no-referrer"></p>` : ''}<h1>${escape(content.title)}</h1>${content.description ? `<p class="description">${escape(content.description)}</p>` : ''}<div class="blocks">${blocks}</div>`, 'ru', resolved.primary, 200, '', brand);
  }
  if (request.method === 'GET') {
    // Analytics failure must never prevent guests from opening a menu.
    try { await db.prepare('INSERT INTO menu_views (menu_id,day,views) VALUES (?,?,1) ON CONFLICT(menu_id,day) DO UPDATE SET views=views+1').bind(row.id, now().slice(0,10)).run(); }
    catch { console.warn('menu_view_count_unavailable'); }
  }
  const rawLanguage = new URL(request.url).searchParams.get('lang');
  const language = ['ru', 'kg', 'en'].includes(rawLanguage) ? rawLanguage : 'ru';
  const localize = (value, field) => value[`${field}_${language}`] || value[field] || '';
  const words = {ru: ['МЕНЮ', 'сом', 'Нет в наличии', 'В меню пока нет блюд.'], kg: ['МЕНЮ', 'сом', 'Азыр жок', 'Менюда азырынча тамак жок.'], en: ['MENU', 'KGS', 'Unavailable', 'No dishes yet.']}[language];
  if (content.kind === 'store') words[0] = language === 'en' ? 'STORE' : language === 'kg' ? 'ДҮКӨН' : 'МАГАЗИН';
  const storeCart = content.kind === 'store' ? `<section aria-label="Корзина"><h2>Корзина</h2><div id="store-cart" aria-live="polite"></div><p id="store-total"></p><a id="store-checkout" data-phone="${escape(content.order_phone)}" target="_blank" rel="noopener noreferrer" hidden>Отправить заказ в WhatsApp</a><p>Доставку и оплату согласуйте с продавцом.</p></section>` : '';
  const categories = content.categories.filter(category => category.items.length).map(category => `<section class="menu-category"><h2>${escape(localize(category, 'title'))}</h2><div class="menu-grid">${category.items.map(item => `<article class="menu-item${item.available ? '' : ' unavailable'}">${item.image_url ? `<div class="menu-photo-frame"><img class="photo" width="800" height="600" loading="lazy" decoding="async" src="${escape(item.image_url)}" alt="${escape(localize(item, 'title'))}" referrerpolicy="no-referrer"></div>` : ''}<div class="menu-item-content"><h3>${escape(localize(item, 'title'))}</h3>${localize(item, 'description') ? `<p>${escape(localize(item, 'description'))}</p>` : ''}<div class="menu-item-meta"><div class="price">${escape(priceString(item.price_cents).replace(/\.00$/, ''))} ${words[1]}</div>${item.available ? '' : `<span class="badge">${words[2]}</span>`}</div>${content.kind === 'store' && item.available ? `<button type="button" data-add-product data-title="${escape(localize(item, 'title'))}" data-cents="${item.price_cents}">В корзину</button>` : ''}</div></article>`).join('')}</div></section>`).join('');
  return html(localize(content, 'title'), `<a class="brand" href="/">DEO TAP / ${words[0]}</a>${cover}<h1>${escape(localize(content, 'title'))}</h1><p class="description">${escape(localize(content, 'description'))}</p><nav class="languages" aria-label="Язык меню">${['ru', 'kg', 'en'].map(lang => `<a href="?lang=${lang}"${lang === language ? ' aria-current="page"' : ''}>${lang.toUpperCase()}</a>`).join('')}</nav>${storeCart}${menuSearch(language)}${categories || `<p class="empty">${words[3]}</p>`}`, language === 'kg' ? 'ky' : language, resolved.primary, 200, 'menu-page', brand);
}
async function redirectTag(db, code) {
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(code)) return missing();
  const row = await db.prepare("SELECT * FROM tags WHERE public_code=? AND status='active'").bind(code).first();
  if (!row) return missing();
  if (!await organizationSubscriptionActive(db,row.organization_id,'public_access')) return subscriptionUnavailable();
  let target = row.target_url;
  if (row.target_page || row.target_menu) {
    const table = row.target_page ? 'pages' : 'menus';
    const content = await db.prepare(`SELECT slug FROM ${table} WHERE id=? AND organization_id=? AND published_json IS NOT NULL`).bind(row.target_page || row.target_menu, row.organization_id).first();
    if (!content) return missing();
    target = `/${row.target_page ? 'p' : 'm'}/${content.slug}`;
  } else {
    try { target = https(target, 'Назначение', false); } catch { return missing(); }
  }
  return new Response(null, {status: 302, headers: {'Location': target, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'}});
}

export async function handleApi(request, env) {
  const url = new URL(request.url), path = url.pathname;
  const publicMatch = path.match(/^\/(p|m|t)\/([^/]+)$/);
  const apiMatch = path.startsWith('/api/v1/');
  const internalMatch = path.startsWith('/internal/v1/');
  if (path.startsWith('/media/')) return mediaPhoto(request, env);
  if (!publicMatch && !apiMatch && !internalMatch && !['/healthz', '/readyz'].includes(path)) return null;
  try {
    // Authenticate this namespace before any storage probe or ordinary dispatch identity.
    const serviceUser = internalMatch ? await serviceIdentity(request, env) : null;
    if (['/healthz', '/readyz'].includes(path) && !['GET', 'HEAD'].includes(request.method)) fail(405, 'Метод не поддерживается.');
    if (path === '/healthz') return json({status: 'ok'});
    const db = env.DB;
    if (!db) fail(503, 'Хранилище временно недоступно.');
    if (path === '/readyz') {
      await db.prepare('SELECT id,business_type,modules FROM organizations LIMIT 1').first();
      await db.prepare('SELECT key FROM rate_limits LIMIT 1').first();
      await db.prepare('SELECT user_id FROM subscriptions LIMIT 1').first();
      await db.prepare('SELECT id FROM subscription_events LIMIT 1').first();
      await db.prepare('SELECT id FROM subscription_plans LIMIT 1').first();
      return json({status: 'ready'});
    }
    if (publicMatch) {
      if (!['GET', 'HEAD'].includes(request.method)) fail(405, 'Метод не поддерживается.');
      const result = publicMatch[1] === 't' ? await redirectTag(db, publicMatch[2]) : await publicContent(request, db, publicMatch[1] === 'p' ? 'pages' : 'menus', publicMatch[2]);
      return request.method === 'HEAD' ? new Response(null, result) : result;
    }
    const route = path.slice(internalMatch ? '/internal/v1/'.length : '/api/v1/'.length).split('/').filter(Boolean);
    const dispatchUser = internalMatch ? null : identity(request);
    const user = internalMatch ? serviceUser : dispatchUser || await appIdentity(request, env);
    if (internalMatch) {
      if (!['GET', 'HEAD', 'POST', 'PATCH', 'OPTIONS'].includes(request.method)) fail(405, 'Метод не поддерживается.');
      if (!['organizations', 'pages', 'menus', 'session'].includes(route[0]) || (route[0] === 'organizations' && route.length > 1 && !(route.length === 2 && /^\d+$/.test(route[1])))) fail(403, 'Операция недоступна служебному каналу.');
      // Bearer is the sole authority here; cookie/origin/ChatGPT headers cannot select a principal.
      const reading = ['GET', 'HEAD', 'OPTIONS'].includes(request.method);
      await limit(db, request, user, reading ? 'service-read' : 'service-write', reading ? 1200 : 600);
      await ensureServiceUser(db, user);
      if (route.join('/') === 'session' && ['GET', 'HEAD'].includes(request.method)) return json({authenticated: true, principal: SERVICE_ID, is_staff: false, auth_mode: 'service'});
      if (request.method === 'OPTIONS') return json({}, 200, {'Allow': 'GET, POST, PATCH, HEAD, OPTIONS'});
      if (['pages', 'menus'].includes(route[0]) && route.length === 3 && route[2] === 'qr' && ['GET', 'HEAD'].includes(request.method)) {
        const row = await owned(db, user, route[0], route[1]);
        if (row.published_json === null) fail(409, 'Опубликуйте страницу или меню перед созданием QR.');
        // Digital pilots use the exact deployed origin that serves the published page.
        const result = qrResponse(`${url.origin}/${route[0] === 'pages' ? 'p' : 'm'}/${row.slug}`, `deo-tap-${row.slug}`);
        return request.method === 'HEAD' ? new Response(null, result) : result;
      }
      let result;
      if (route[0] === 'organizations') result = await organizationsApi(request, db, user, route.slice(1));
      else if (['pages', 'menus'].includes(route[0])) result = await contentApi(request, db, user, route[0], route.slice(1));
      else fail(405, 'Метод не поддерживается.');
      return request.method === 'HEAD' ? new Response(null, result) : result;
    }
    if (route.join('/') === 'auth/session' && ['GET', 'HEAD'].includes(request.method)) {
      if (user) await ensureUser(db, user);
      const token = /^[A-Za-z0-9_-]{43}$/.test(cookie(request, 'csrftoken')) ? cookie(request, 'csrftoken') : randomCode(32);
      const session = user?.auth_mode === 'app' ? appSessionData(user) : {authenticated: !!user, username: user?.email || '', is_staff: !!user?.is_staff, auth_mode: 'chatgpt', provider: user ? 'chatgpt' : null, sign_in_url: '/signin-with-chatgpt?return_to=%2Fapp', sign_out_url: '/signout-with-chatgpt?return_to=%2F', logout_url: '/signout-with-chatgpt?return_to=%2F'};
      if (isSystemAdmin(user)) session.is_system_admin = true;
      const result = json(session, 200, {'Set-Cookie': `csrftoken=${token}; Path=/; Secure; SameSite=Strict; Max-Age=1209600; Expires=${cookieExpires(1209600)}`});
      // Keep an active cabinet signed in: renew before the 14-day window closes
      // and re-issue the cookie together with this response.
      const renewed = await renewAppSession(request, env, user);
      if (renewed) result.headers.append('Set-Cookie', renewed);
      return result;
    }
    if (route[0] === 'auth') {
      const result = await handleAppAuth(request, env, {csrf, payload, limit}, dispatchUser);
      if (result) return request.method === 'HEAD' ? new Response(null, result) : result;
      return json({detail: 'Выберите подключённый способ входа. Вход по паролю на опубликованном сайте не поддерживается.', auth_mode: 'chatgpt', sign_in_url: '/signin-with-chatgpt?return_to=%2Fapp', sign_out_url: '/signout-with-chatgpt?return_to=%2F'}, 409);
    }
    if (route.join('/') === 'plans' && ['GET','HEAD'].includes(request.method)) return json({plans:await getPlans(db)});
    if (route[0] === 'guest') {
      const result = await venueGuard(db, () => guestApi(request, env, route.slice(1), venueHelpers));
      return request.method === 'HEAD' ? new Response(null, result) : result;
    }
    if (!user) fail(401, 'Войдите, чтобы открыть кабинет.');
    if (!['GET', 'HEAD', 'POST', 'PATCH', 'OPTIONS'].includes(request.method)) fail(405, 'Метод не поддерживается.');
    if (request.method === 'OPTIONS') return json({}, 200, {'Allow': 'GET, POST, PATCH, HEAD, OPTIONS'});
    if (route[0] === 'venue') {
      // Staff work is gated by the venue owner's subscription inside venueApi,
      // not by the caller's own plan, so a waiter account never needs a plan.
      if (!['GET', 'HEAD'].includes(request.method)) {
        csrf(request);
        await limit(db, request, user, 'venue-write', VENUE_LIMITS.staff_writes_per_hour);
        await ensureUser(db, user);
      }
      const result = await venueGuard(db, () => venueApi(request, env, user, route.slice(1), venueHelpers));
      return request.method === 'HEAD' ? new Response(null, result) : result;
    }
    if (!['GET', 'HEAD'].includes(request.method)) {
      csrf(request);
      await limit(db, request, user);
    }
    await ensureUser(db, user);
    if (route.join('/') === 'subscription') {
      if (!['GET','HEAD'].includes(request.method)) fail(405,'Подписку изменяет только администратор системы.');
      const sub=await accountSubscription(db,user.id);
      const result=json({subscription:sub,plans:PLANS,catalog:await getPlans(db)});
      return request.method === 'HEAD' ? new Response(null,result) : result;
    }
    if (route[0] !== 'admin' && !['GET','HEAD'].includes(request.method)) {
      const sub=await accountSubscription(db,user.id);
      if (!sub?.can_manage) fail(402,'Подписка закончилась или приостановлена. Продлите её через DEO TAP. Данные сохранены и будут восстановлены после продления.');
    }
    let result;
    if (route[0] === 'admin') result = await systemAdminApi(request, db, user, route.slice(1));
    else if (route[0] === 'uploads' && route.length === 1 && request.method === 'POST') result = await uploadPhoto(request, env, user);
    else if (route[0] === 'organizations') result = await organizationsApi(request, db, user, route.slice(1));
    else if (['pages', 'menus'].includes(route[0])) result = await contentApi(request, db, user, route[0], route.slice(1));
    else if (route[0] === 'tags') result = await tagsApi(request, db, user, route.slice(1), env);
    else fail(404, 'Маршрут не найден.');
    return request.method === 'HEAD' ? new Response(null, result) : result;
  } catch (error) {
    if (error instanceof HttpError) return json({...error.extra, detail: error.message}, error.status, error.headers);
    console.error('DEO TAP request failed', error?.name || 'Error');
    return json({detail: 'Сервис временно недоступен. Повторите позже.'}, 503);
  }
}

// Until the storage platform has applied migration 0008, venue routes explain
// that the module is not enabled yet instead of a generic outage. The probe runs
// only after an unexpected failure, so healthy requests pay nothing.
async function venueGuard(db, run) {
  try { return await run(); } catch (error) {
    if (error instanceof HttpError) throw error;
    let ready = true;
    try { await db.prepare('SELECT organization_id FROM venue_state LIMIT 1').first(); } catch { ready = false; }
    if (!ready) throw new HttpError(503, 'Обслуживание зала (столы, официанты, вызовы) ещё подключается на сервере. Остальные разделы работают, данные в сохранности.', {'Retry-After': '3600'}, {code: 'venue_not_enabled'});
    throw error;
  }
}
const venueHelpers = {json, fail, HttpError, payload, text, id, randomCode, randomId, now, limit, cookie, organizationSubscriptionActive, qrResponse, publicBase, publicMenuData};

async function uploadPhoto(request, env, user) {
  const org = new URL(request.url).searchParams.get('organization');
  await organization(env.DB, user, org, EDITORS);
  await requireFeature(env.DB,user,org,'uploads');
  if (!env.BUCKET) fail(503, 'Загрузка фото временно недоступна.');
  if (!await organizationSubscriptionActive(env.DB,org)) fail(402,'Подписка владельца организации неактивна.');
  await limit(env.DB, request, user, 'upload', 100);
  const type = request.headers.get('content-type');
  if (!['image/jpeg','image/png','image/webp'].includes(type)) fail(415, 'Поддерживаются JPG, PNG и WebP.');
  const maximum = 2 * 1024 * 1024;
  if (Number(request.headers.get('content-length') || 0) > maximum) fail(413, 'Фото должно быть меньше 2 МБ.');
  const reader = request.body?.getReader();
  if (!reader) fail(400, 'Выберите фото.');
  const chunks = []; let length = 0;
  while (true) {
    const {done, value} = await reader.read(); if (done) break;
    length += value.length;
    if (length > maximum) { await reader.cancel(); fail(413, 'Фото должно быть меньше 2 МБ.'); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  const valid = type === 'image/jpeg' ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 : type === 'image/png' ? [137,80,78,71,13,10,26,10].every((b,i) => bytes[i] === b) : String.fromCharCode(...bytes.slice(0,4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8,12)) === 'WEBP';
  if (!valid) fail(400, 'Файл не является поддерживаемым изображением.');
  const extension = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[type];
  const key = `photos/${randomCode(24)}.${extension}`;
  await env.BUCKET.put(key, bytes, {httpMetadata: {contentType: type}});
  return json({url: `${new URL(request.url).origin}/media/${key}`}, 201);
}
async function mediaPhoto(request, env) {
  if (!['GET','HEAD'].includes(request.method)) return new Response(null, {status:405});
  const key = new URL(request.url).pathname.slice('/media/'.length);
  if (!/^photos\/[A-Za-z0-9_-]{32}\.(jpg|png|webp)$/.test(key) || !env.BUCKET) return new Response(null, {status:404});
  const object = await env.BUCKET.get(key);
  if (!object) return new Response(null, {status:404});
  const type = {jpg:'image/jpeg',png:'image/png',webp:'image/webp'}[key.split('.').pop()];
  return new Response(request.method === 'HEAD' ? null : object.body, {headers: {'Content-Type':type,'Cache-Control':'public, max-age=31536000, immutable','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'"}});
}
function menuSearch(language) {
  const labels = {ru:['Поиск по меню','Название или состав','Только в наличии','Ничего не найдено'],kg:['Менюдан издөө','Аталышы же курамы','Бар тамактар гана','Эч нерсе табылган жок'],en:['Search menu','Name or ingredients','Available only','No dishes found']}[language];
  return `<div class="menu-search"><label>${labels[0]}<input type="search" id="menu-search" placeholder="${labels[1]}" autocomplete="off"></label><label class="stock-filter"><input type="checkbox" id="stock-only"> ${labels[2]}</label><p id="search-empty" role="status" hidden>${labels[3]}</p></div>`;
}
const searchCode = `const search=document.getElementById('menu-search'),stock=document.getElementById('stock-only');function filterMenu(){let count=0;document.querySelectorAll('.menu-category').forEach(category=>{let visible=0;category.querySelectorAll('.menu-item').forEach(item=>{const matches=item.textContent.toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase())&&(!stock.checked||!item.classList.contains('unavailable'));item.hidden=!matches;if(matches)visible++});category.hidden=!visible;count+=visible});document.getElementById('search-empty').hidden=count>0}search.addEventListener('input',filterMenu);stock.addEventListener('change',filterMenu);`;
const menuSearchScript = '<script>' + searchCode + '</script>';

const storeCartScript = "<script>const checkout=document.getElementById('store-checkout');\nif(checkout){const cart=new Map();const list=document.getElementById('store-cart');const total=document.getElementById('store-total');function draw(){list.replaceChildren();let cents=0;for(const [button,quantity] of cart){const row=document.createElement('p');row.textContent=button.dataset.title+' \u00d7 '+quantity+' ';const remove=document.createElement('button');remove.type='button';remove.textContent='\u2212';remove.setAttribute('aria-label','\u0423\u043c\u0435\u043d\u044c\u0448\u0438\u0442\u044c \u043a\u043e\u043b\u0438\u0447\u0435\u0441\u0442\u0432\u043e: '+button.dataset.title);remove.onclick=()=>{if(quantity===1)cart.delete(button);else cart.set(button,quantity-1);draw()};row.append(remove);list.append(row);cents+=Number(button.dataset.cents)*quantity}total.textContent='\u0418\u0442\u043e\u0433\u043e: '+(cents/100).toFixed(2)+' \u0441\u043e\u043c';checkout.hidden=!cart.size;const lines=Array.from(cart,([b,q])=>b.dataset.title+' \u00d7 '+q+' \u2014 '+(Number(b.dataset.cents)*q/100).toFixed(2)+' \u0441\u043e\u043c');checkout.href='https://wa.me/'+checkout.dataset.phone+'?text='+encodeURIComponent('\u0417\u0430\u043a\u0430\u0437: '+document.title+'\\n'+lines.join('\\n')+'\\n'+total.textContent+'\\n'+location.href)}document.querySelectorAll('[data-add-product]').forEach(button=>button.addEventListener('click',()=>{cart.set(button,Math.min(99,(cart.get(button)||0)+1));draw()}));draw()}</script>";

async function systemAdminApi(request, db, user, route) {
  if (!isSystemAdmin(user)) fail(403, 'Главная админка доступна только владельцу системы.');
  const method = request.method === 'HEAD' ? 'GET' : request.method;
  const kind = route[0];
  if (kind === 'plans') return adminPlansApi(request,db,user,route.slice(1));
  if (kind === 'subscriptions') return adminSubscriptionApi(request,db,user,route.slice(1));
  if (method === 'GET' && route.length === 1 && kind === 'overview') {
    const counts = {};
    for (const table of ['users','organizations','pages','menus','tags']) {
      counts[table] = (await db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).first()).count;
    }
    counts.stores = (await db.prepare("SELECT COUNT(*) AS count FROM menus WHERE json_extract(draft_json,'$.kind')='store'").first()).count;
    counts.published = (await db.prepare('SELECT (SELECT COUNT(*) FROM pages WHERE published_json IS NOT NULL) + (SELECT COUNT(*) FROM menus WHERE published_json IS NOT NULL) AS count').first()).count;
    return json(counts);
  }
  const lists = {
    users: {from:'users r LEFT JOIN subscriptions s ON s.user_id=r.id', select:`r.id,r.email,r.created_at,(SELECT COUNT(*) FROM memberships m WHERE m.user_id=r.id) AS organizations,s.plan,s.status,s.expires_at,s.updated_at,s.billing_json,s.feature_overrides_json,
      CASE WHEN r.id='deo-managed-service' OR (substr(r.id,1,4)!='app_' AND lower(r.email)=?) OR EXISTS(SELECT 1 FROM auth_identities a WHERE a.user_id=r.id AND a.provider IN ('email','google') AND lower(a.email)=?) THEN 1 ELSE 0 END AS is_exempt`, search:'r.email'},
    organizations: {from:'organizations r', select:'r.*,(SELECT COUNT(*) FROM memberships m WHERE m.organization_id=r.id) AS members,(SELECT COUNT(*) FROM pages p WHERE p.organization_id=r.id) AS pages,(SELECT COUNT(*) FROM menus m WHERE m.organization_id=r.id) AS menus', search:'r.name'},
    pages: {from:'pages r JOIN organizations o ON o.id=r.organization_id', select:"r.id,r.organization_id,o.name AS organization,r.slug,json_extract(r.draft_json,'$.title') AS title,r.published_json IS NOT NULL AS published,r.updated_at,r.created_at", search:"json_extract(r.draft_json,'$.title') || ' ' || o.name"},
    menus: {from:'menus r JOIN organizations o ON o.id=r.organization_id', select:"r.id,r.organization_id,o.name AS organization,r.slug,json_extract(r.draft_json,'$.title') AS title,COALESCE(json_extract(r.draft_json,'$.kind'),'menu') AS kind,r.published_json IS NOT NULL AS published,r.updated_at,r.created_at", search:"json_extract(r.draft_json,'$.title') || ' ' || o.name"},
    tags: {from:'tags r JOIN organizations o ON o.id=r.organization_id', select:'r.id,r.name,r.public_code,r.status,r.organization_id,o.name AS organization,r.created_at', search:"r.name || ' ' || r.public_code || ' ' || o.name"},
    audit: {from:'audit_logs r LEFT JOIN users u ON u.id=r.user_id JOIN organizations o ON o.id=r.organization_id',select:'r.id,r.action,r.entity_type,r.entity_id,r.created_at,u.email AS actor,o.name AS organization,r.changes_json', search:"COALESCE(u.email,'') || ' ' || r.action || ' ' || o.name"},
  };
  if (method === 'GET' && route.length === 1 && lists[kind]) {
    const params = new URL(request.url).searchParams;
    const offset = Number(params.get('offset') || 0);
    if (!Number.isSafeInteger(offset) || offset < 0) fail(400, 'Некорректная страница.');
    const q = text(params.get('q') || '', 'Поиск', 200);
    const config = lists[kind], pattern = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const filter = ` WHERE ${config.search} LIKE ? ESCAPE '\\'`;
    const total = await db.prepare(`SELECT COUNT(*) AS count FROM ${config.from}${filter}`).bind(pattern).first();
    const rows = await db.prepare(`SELECT ${config.select} FROM ${config.from}${filter} ORDER BY r.created_at DESC,r.id DESC LIMIT 50 OFFSET ?`).bind(...(kind === 'users' ? [SYSTEM_OWNER_EMAIL,SYSTEM_OWNER_EMAIL] : []),pattern, offset).all();
    if (kind === 'users'){const catalog=await getPlans(db);rows.results = rows.results.map(row => {const sub=subscriptionData({...row,user_id:row.id});return {id:row.id,email:row.email,created_at:row.created_at,organizations:row.organizations,subscription:applyPlan(sub,catalog.find(plan=>plan.id===sub.plan),row.feature_overrides_json?JSON.parse(row.feature_overrides_json):{})};});}
    return json({results:rows.results,total:total.count});
  }
  if (kind === 'organizations' && route.length === 2 && method === 'PATCH') {
    const key = id(route[1]), data = await payload(request);
    const row = await db.prepare('SELECT * FROM organizations WHERE id=?').bind(key).first();
    if (!row) fail(404, 'Организация не найдена.');
    const name = text(data.name,'Название организации',200,true);
    await db.batch([
      db.prepare('UPDATE organizations SET name=?,updated_at=? WHERE id=?').bind(name,now(),key),
      audit(db,user,key,'organization',key,'system_organization_renamed',{before:row.name,after:name}),
    ]);
    return json({id:key,name});
  }
  if (kind === 'organizations' && route.length === 3 && route[2] === 'members' && method === 'GET') {
    const key = id(route[1]);
    const org = await db.prepare('SELECT id,name FROM organizations WHERE id=?').bind(key).first();
    if (!org) fail(404,'Организация не найдена.');
    const rows = await db.prepare('SELECT u.id,u.email,m.role FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.organization_id=? ORDER BY u.email,u.id').bind(key).all();
    return json({...org,members:rows.results});
  }
  if (kind === 'organizations' && route.length === 3 && route[2] === 'members' && method === 'POST') {
    const key = id(route[1]), data = await payload(request);
    if (typeof data.user_id !== 'string' || data.user_id === SERVICE_ID || !['admin','editor'].includes(data.role)) fail(400,'Выберите пользователя и роль администратора или редактора.');
    const target = await db.prepare('SELECT id FROM users WHERE id=?').bind(data.user_id).first();
    const org = await db.prepare('SELECT id FROM organizations WHERE id=?').bind(key).first();
    if (!target || !org) fail(404,'Пользователь или организация не найдены.');
    const existing = await db.prepare('SELECT role FROM memberships WHERE organization_id=? AND user_id=?').bind(key,target.id).first();
    if (existing?.role === 'owner') fail(409,'Роль владельца организации изменить нельзя.');
    await db.batch([
      db.prepare('INSERT INTO memberships (organization_id,user_id,role) VALUES (?,?,?) ON CONFLICT(organization_id,user_id) DO UPDATE SET role=excluded.role').bind(key,target.id,data.role),
      audit(db,user,key,'organization',key,'system_member_role_changed',{user_id:target.id,before:existing?.role || null,after:data.role}),
    ]);
    return json({user_id:target.id,role:data.role});
  }
  if (['pages','menus','tags'].includes(kind) && route.length === 3 && method === 'POST') {
    const key = id(route[1]), action = route[2];
    if (!(kind === 'tags' ? ['activate','suspend'] : ['publish','unpublish']).includes(action)) fail(404,'Действие не найдено.');
    const row = await db.prepare(`SELECT * FROM ${kind} WHERE id=?`).bind(key).first();
    if (!row) fail(404,'Объект не найден.');
    const stamp = now();
    let statement;
    if (kind === 'tags') {
      if (row.status === 'archived') fail(409,'Метка находится в архиве.');
      statement = db.prepare('UPDATE tags SET status=?,updated_at=? WHERE id=?').bind(action === 'activate' ? 'active' : 'suspended',stamp,key);
    } else {
      let snapshot = null;
      if (action === 'publish') {
        const draft = kind === 'pages' ? pageContent(parseContent(row)) : menuContent(publicMenuData(parseContent(row)));
        if (kind === 'menus' && !draft.categories.some(category => category.items.length)) fail(400,'Добавьте хотя бы одну позицию перед публикацией.');
        const orgTheme = (await organizationThemes(db, [row.organization_id])).get(row.organization_id);
        snapshot = JSON.stringify(freezeTheme(kind, draft, orgTheme));
      }
      statement = db.prepare(`UPDATE ${kind} SET published_json=?,published_at=?,updated_at=? WHERE id=?`).bind(snapshot,snapshot ? stamp : null,stamp,key);
    }
    await db.batch([statement,audit(db,user,row.organization_id,kind,key,`system_${action}`,{before:kind === 'tags' ? row.status : row.published_json !== null})]);
    return json({ok:true});
  }
  fail(404,'Маршрут админки не найден.');
}

function subscriptionUnavailable() { return html('Временно недоступно','<h1>Страница временно недоступна</h1><p>Обратитесь к представителю бизнеса. Страница снова откроется после возобновления доступа.</p>','ru','#f08331',402); }

async function adminSubscriptionApi(request,db,actor,route) {
  if (route.length !== 1) fail(404,'Аккаунт не найден.');
  let userId;try {userId=decodeURIComponent(route[0]);}catch{fail(400,'Некорректный аккаунт.');}
  const current=await accountSubscription(db,userId);
  if (!current) fail(404,'Аккаунт не найден.');
  if (['GET','HEAD'].includes(request.method)) {
    const events=await db.prepare('SELECT e.id,e.before_json,e.after_json,e.created_at,u.email AS actor FROM subscription_events e JOIN users u ON u.id=e.actor_id WHERE e.user_id=? ORDER BY e.created_at DESC,e.id DESC LIMIT 20').bind(userId).all();
    return json({subscription:current,events:events.results});
  }
  if (request.method !== 'PATCH') fail(405,'Метод не поддерживается.');
  if (current.is_exempt) fail(409,'У владельца системы и служебного аккаунта постоянный доступ.');
  const data=await payload(request);
  if (!Object.hasOwn(data,'if_updated_at') || data.if_updated_at !== current.updated_at) fail(409,'Подписка изменена другим администратором. Откройте её заново.');
  const plan=data.plan ?? current.plan;
  if (!Object.hasOwn(PLANS,plan)) fail(400,'Выберите Basic, Smart или Business.');
  const config=await getPlan(db,plan);
  if(plan!==current.plan && !config.enabled)fail(409,'Тариф закрыт для новых подключений.');
  let overrides=current.feature_overrides;
  let status=data.status,expires=data.expires_at,billing=current.billing;
  if(data.action==='permissions'){overrides=validateFeatures(data.feature_overrides,true);status=current.stored_status;expires=current.expires_at;}
  else
  if (data.action === 'extend') {
    if (!Number.isInteger(data.days) || data.days < 1 || data.days > 3650) fail(400,'Укажите от 1 до 3650 дней.');
    status='active';expires=new Date(Math.max(Date.now(),Date.parse(current.expires_at))+data.days*DAY).toISOString();
  } else if (data.action === 'purchase') {
    if (!['monthly','yearly'].includes(data.period)) fail(400,'Выберите месяц или год.');
    if (data.paid_confirmed !== true) fail(400,'Подтвердите получение оплаты.');
    const cents=data.monthly_price===undefined?config.monthly_price_cents:priceToCents(data.monthly_price);
    if(cents===null)fail(400,'Укажите месячную цену или задайте её в тарифе.');
    billing=subscriptionQuote(cents,data.period);
    status='active';expires=new Date(Math.max(Date.now(),current.stored_status === 'trial' ? 0 : Date.parse(current.expires_at))+billing.days*DAY).toISOString();
  } else if (data.action !== undefined) fail(400,'Неизвестное действие.');
  if (!['trial','active','suspended'].includes(status)) fail(400,'Выберите статус подписки.');
  if (typeof expires !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(expires) || !Number.isFinite(Date.parse(expires)) || new Date(expires).toISOString() !== expires) fail(400,'Укажите корректный срок действия.');
  if (data.action!=='permissions' && status !== 'suspended' && Date.parse(expires) <= Date.now()) fail(400,'Для действующей подписки срок должен быть в будущем.');
  const note=text(data.note ?? '', 'Комментарий',500);
  const stamp=new Date(Math.max(Date.now(),Date.parse(current.updated_at || 0)+1 || 0)).toISOString();
  const change=current.updated_at
    ? db.prepare('UPDATE subscriptions SET plan=?,status=?,expires_at=?,billing_json=?,feature_overrides_json=?,updated_at=? WHERE user_id=? AND updated_at=?').bind(plan,status,expires,billing ? JSON.stringify(billing) : null,JSON.stringify(overrides),stamp,userId,current.updated_at)
    : db.prepare('INSERT INTO subscriptions(user_id,plan,status,expires_at,billing_json,feature_overrides_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(user_id) DO NOTHING').bind(userId,plan,status,expires,billing ? JSON.stringify(billing) : null,JSON.stringify(overrides),stamp,stamp);
  const result=await db.batch([
    change,
    db.prepare('INSERT INTO subscription_events(id,user_id,actor_id,before_json,after_json,created_at) SELECT ?,?,?,?,?,? WHERE changes()=1').bind(randomCode(),userId,actor.id,JSON.stringify({plan:current.plan,status:current.status,expires_at:current.expires_at,feature_overrides:current.feature_overrides}),JSON.stringify({action:data.action || 'set',plan,status,expires_at:expires,billing,feature_overrides:overrides,note}),stamp),
  ]);
  if (!result[0].meta.changes) fail(409,'Подписка изменена другим администратором. Откройте её заново.');
  return json({subscription:await accountSubscription(db,userId)});
}

async function requireFeature(db,user,orgId,feature) {
  if(user.is_service || isSystemAdmin(user))return;
  const sub=await accountSubscription(db,user.id);
  if(orgId && !await organizationSubscriptionActive(db,orgId))fail(402,'Подписка владельца организации неактивна. Данные сохранены.');
  if(!sub?.features[feature] || (orgId && !await organizationSubscriptionActive(db,orgId,feature)))fail(403,`Функция «${FEATURES[feature]}» отключена администратором или недоступна по тарифу.`);
}
function validateFeatures(value,partial=false){
  if(!value || typeof value!=='object' || Array.isArray(value))fail(400,'Укажите настройки функций.');
  for(const [key,enabled] of Object.entries(value))if(!Object.hasOwn(FEATURES,key) || typeof enabled!=='boolean')fail(400,'Неизвестная функция или некорректное разрешение.');
  if(!partial && Object.keys(FEATURES).some(key=>!Object.hasOwn(value,key)))fail(400,'Передайте настройки всех функций.');
  return value;
}
async function adminPlansApi(request,db,actor,route){
  if(!route.length && ['GET','HEAD'].includes(request.method))return json({plans:await getPlans(db),features:FEATURES,limits:LIMITS});
  if(route.length!==1 || !Object.hasOwn(PLANS,route[0]))fail(404,'Тариф не найден.');
  const current=await getPlan(db,route[0]);
  if(request.method==='GET' || request.method==='HEAD'){
    const events=await db.prepare('SELECT e.id,e.created_at,e.before_json,e.after_json,u.email AS actor FROM plan_events e JOIN users u ON u.id=e.actor_id WHERE e.plan_id=? ORDER BY e.created_at DESC LIMIT 20').bind(current.id).all();
    return json({plan:current,events:events.results});
  }
  if(request.method!=='PATCH')fail(405,'Метод не поддерживается.');
  const data=await payload(request);
  if(!Object.hasOwn(data,'if_updated_at') || data.if_updated_at!==current.updated_at)fail(409,'Тариф уже изменён. Откройте настройки заново.');
  const name=text(data.name,'Название тарифа',80,true),description=text(data.description ?? '','Описание',2000);
  const price=data.monthly_price===null?null:priceToCents(data.monthly_price);
  if(typeof data.enabled!=='boolean')fail(400,'Укажите доступность тарифа для подключения.');
  const features=validateFeatures(data.features);
  const limits=data.limits;
  if(!limits || typeof limits!=='object' || Array.isArray(limits) || Object.keys(limits).length!==Object.keys(LIMITS).length || Object.keys(LIMITS).some(key=>!Number.isInteger(limits[key]) || limits[key]<0 || limits[key]>10000))fail(400,'Лимиты: целые числа от 0 до 10000.');
  const stamp=new Date(Math.max(Date.now(),Date.parse(current.updated_at || 0)+1 || 0)).toISOString();
  const next={...current,name,description,monthly_price_cents:price,enabled:data.enabled,features,limits,updated_at:stamp};
  const statement=current.updated_at
    ?db.prepare('UPDATE subscription_plans SET name=?,description=?,monthly_price_cents=?,enabled=?,features_json=?,limits_json=?,updated_at=? WHERE id=? AND updated_at=?').bind(name,description,price,Number(data.enabled),JSON.stringify(features),JSON.stringify(limits),stamp,current.id,current.updated_at)
    :db.prepare('INSERT INTO subscription_plans(id,name,description,monthly_price_cents,enabled,features_json,limits_json,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING').bind(current.id,name,description,price,Number(data.enabled),JSON.stringify(features),JSON.stringify(limits),stamp);
  const result=await db.batch([statement,db.prepare('INSERT INTO plan_events(id,plan_id,actor_id,before_json,after_json,created_at) SELECT ?,?,?,?,?,? WHERE changes()=1').bind(randomCode(),current.id,actor.id,JSON.stringify(current),JSON.stringify(next),stamp)]);
  if(!result[0].meta.changes)fail(409,'Тариф уже изменён. Откройте настройки заново.');
  return json({plan:next});
}
