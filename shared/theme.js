// Brand theme shared by the Worker (validation, public render) and the client
// (editor, live preview). Pure ES module: no Node, DOM or React APIs.
//
// Safety contract: every value that cssVars() emits is either a hex colour that
// passed HEX_RE, an integer pixel value, or a lookup in a constant whitelist.
// Whitelist lookups always use Object.hasOwn so inherited Object.prototype keys
// ("constructor", "__proto__", "toString") can never be selected.

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const has = (object, key) => typeof key === 'string' && Object.hasOwn(object, key);

// System stacks only: the public CSP has no font-src, so no web fonts. Each stack
// ends in a generic family and lists fonts with Cyrillic incl. Kyrgyz ң ө ү. The
// "system" stack starts with the stack used by the public pages before themes.
export const FONTS = {
  system: ['Системный', 'Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans","Helvetica Neue",Arial,sans-serif'],
  humanist: ['Гуманистический', 'Seravek,"Gill Sans Nova",Ubuntu,Calibri,"DejaVu Sans","Noto Sans",system-ui,sans-serif'],
  serif: ['С засечками', '"Iowan Old Style","Palatino Linotype",Palatino,"Noto Serif","PT Serif",Georgia,"Times New Roman",serif'],
  rounded: ['Скруглённый', 'ui-rounded,"SF Pro Rounded","Arial Rounded MT","Nunito","Noto Sans",system-ui,sans-serif'],
  mono: ['Моноширинный', 'ui-monospace,"SF Mono","Cascadia Mono","Segoe UI Mono","Roboto Mono","DejaVu Sans Mono","PT Mono",Menlo,Consolas,monospace'],
};
export const RADII = {sharp: [4, 8], soft: [12, 20], round: [22, 28]}; // [button px, card px]
export const RADIUS_LABELS = {sharp: 'Строгие', soft: 'Мягкие', round: 'Круглые'};
export const BUTTONS = {filled: 'Заливка', outline: 'Контур', pill: 'Капсула'};
export const MODES = {light: 'Светлая', dark: 'Тёмная', auto: 'Как в системе'};
export const COLOR_KEYS = ['primary', 'background', 'surface', 'text', 'button_text'];
export const KEYS = ['preset', ...COLOR_KEYS, 'font', 'radius', 'button_style', 'mode', 'cover_url'];
export const WARNING_MIN = 4.5;

function preset(label, primary, background, surface, text, button_text, font, radius, button_style, mode, legacy = false) {
  return {label, legacy, theme: {primary, background, surface, text, button_text, font, radius, button_style, mode, cover_url: null}};
}
export const PRESETS = {
  cafe: preset('Кафе', '#b4441c', '#fbf6f0', '#ffffff', '#2b1d14', '#ffffff', 'humanist', 'soft', 'filled', 'auto'),
  coffee: preset('Кофейня', '#6f4e37', '#f5efe6', '#fffaf3', '#2a1f17', '#fff8ef', 'serif', 'soft', 'filled', 'auto'),
  shop: preset('Магазин', '#1f5fbf', '#f4f6fa', '#ffffff', '#172033', '#ffffff', 'system', 'sharp', 'filled', 'light'),
  beauty: preset('Салон красоты', '#a23e6b', '#fbf3f6', '#ffffff', '#2e1a24', '#ffffff', 'rounded', 'round', 'pill', 'light'),
  restaurant: preset('Ресторан', '#c9a45c', '#14110f', '#1f1a17', '#f3ece2', '#1a1612', 'serif', 'sharp', 'outline', 'dark'),
  minimal: preset('Минимал', '#111111', '#ffffff', '#ffffff', '#111111', '#ffffff', 'system', 'sharp', 'outline', 'light'),
  // Exact colours of the public pages and menus before themes existed.
  legacy_orange: preset('Классический: оранжевый', '#f08331', '#f8f8f5', '#ffffff', '#20231e', '#20180e', 'system', 'soft', 'filled', 'auto', true),
  legacy_forest: preset('Классический: лесной', '#4b7656', '#f8f8f5', '#ffffff', '#20231e', '#ffffff', 'system', 'soft', 'filled', 'auto', true),
  legacy_graphite: preset('Классический: графит', '#555b66', '#f8f8f5', '#ffffff', '#20231e', '#ffffff', 'system', 'soft', 'filled', 'auto', true),
  menu_classic: preset('Классическое меню', '#f08331', '#f8f8f5', '#ffffff', '#20231e', '#20180e', 'system', 'soft', 'filled', 'auto', true),
};
for (const [key, item] of Object.entries(PRESETS)) item.theme = {preset: key, ...item.theme};
export const LEGACY_ACCENT = {orange: 'legacy_orange', forest: 'legacy_forest', graphite: 'legacy_graphite'};
export const PAGE_LEGACY = Object.values(LEGACY_ACCENT);
export const MENU_DEFAULT = 'menu_classic';
export const ORG_FALLBACK = 'legacy_orange';
// organizations.business_type -> recommended preset (only suggested, never applied).
export const BUSINESS_PRESET = {cafe: 'cafe', retail: 'shop', services: 'beauty'};

// Server-side fine tuning that reproduces the old hardcoded secondary colours and
// radii. Colours apply while all colour keys still equal the preset; users can
// never set these values directly. "classic" keeps the old card-style page
// buttons (white card + accent arrow) for the filled style of legacy presets.
const PAGE_TUNING = {colors: {muted: '#676b62', faint: '#777c70', border: '#e7e8df', focus: '#20231e', subtle: '#ecece5'}, radius: [12, 20], classic: true};
const TUNING = {
  legacy_orange: PAGE_TUNING, legacy_forest: PAGE_TUNING, legacy_graphite: PAGE_TUNING,
  menu_classic: {colors: {muted: '#676e60', faint: '#73796b', border: '#e3e5dc', focus: '#20231e', 'accent-text': '#8d4b1d', 'accent-soft': '#fff0df', 'accent-border': '#d9c8b5', subtle: '#ecece5'}, radius: [12, 22], classic: false},
};

export class ThemeError extends Error {
  constructor(message) { super(message); this.name = 'ThemeError'; }
}
const reject = message => { throw new ThemeError(message); };

export function isHex(value) { return typeof value === 'string' && HEX_RE.test(value); }
function cleanHex(value) {
  if (!isHex(value)) reject('Цвет должен быть в формате #rrggbb.');
  return value.toLowerCase();
}
/** HTTPS URL without credentials/whitespace, <= 2048 chars; returns the normalized href. */
export function cleanCover(value) {
  if (typeof value !== 'string' || !value || value.length > 2048 || /[\x00-\x20\x7f]/.test(value)) reject('Обложка должна иметь HTTPS-адрес до 2048 символов.');
  let url;
  try { url = new URL(value); } catch { reject('Обложка должна иметь HTTPS-адрес.'); }
  if (url.protocol !== 'https:' || !url.hostname || url.username || url.password || url.href.length > 2048) reject('Обложка должна иметь HTTPS-адрес.');
  return url.href;
}
export function isHttpsUrl(value) {
  try { cleanCover(value); return true; } catch { return false; }
}
function choice(value, options, message) {
  if (!has(options, value)) reject(message);
  return value;
}

/** Cleaned theme layer (null keys dropped) or null; throws ThemeError. */
export function validateTheme(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object' || Array.isArray(value)) reject('Тема должна быть объектом или null.');
  const unknown = Object.keys(value).filter(key => !KEYS.includes(key));
  if (unknown.length) reject(`Неизвестные параметры темы: ${unknown.sort().join(', ').slice(0, 200)}.`);
  const cleaned = {};
  for (const key of KEYS) {
    if (!Object.hasOwn(value, key)) continue;
    const item = value[key];
    if (item === null) continue;
    if (COLOR_KEYS.includes(key)) cleaned[key] = cleanHex(item);
    else if (key === 'preset') cleaned[key] = choice(item, PRESETS, 'Неизвестный шаблон темы.');
    else if (key === 'font') cleaned[key] = choice(item, FONTS, 'Неизвестный шрифт.');
    else if (key === 'radius') cleaned[key] = choice(item, RADII, 'Неизвестное скругление.');
    else if (key === 'button_style') cleaned[key] = choice(item, BUTTONS, 'Неизвестный стиль кнопок.');
    else if (key === 'mode') cleaned[key] = choice(item, MODES, 'Неизвестный режим.');
    else cleaned[key] = cleanCover(item);
  }
  return Object.keys(cleaned).length ? cleaned : null;
}
/** validateTheme without throwing: invalid or stale stored data -> null. */
export function safeTheme(value) {
  try { return validateTheme(value); } catch { return null; }
}
function expand(layer) {
  const clean = safeTheme(layer);
  if (!clean) return {};
  return {...(clean.preset ? PRESETS[clean.preset].theme : {}), ...clean};
}

/**
 * Complete theme: fallback < org layer < own layer (each layer = its preset +
 * explicit keys). fallback is a preset id or a theme object. Stored data is
 * re-validated, so an invalid layer is ignored instead of rendered.
 */
export function resolveTheme(own, org, fallback = MENU_DEFAULT) {
  const base = typeof fallback === 'string' ? (has(PRESETS, fallback) ? PRESETS[fallback].theme : PRESETS[MENU_DEFAULT].theme) : fallback;
  const theme = {...PRESETS[MENU_DEFAULT].theme, ...expand(base), ...expand(org), ...expand(own)};
  return Object.fromEntries(KEYS.map(key => [key, theme[key] ?? null]));
}
export function pageFallback(accent) { return has(LEGACY_ACCENT, accent) ? LEGACY_ACCENT[accent] : LEGACY_ACCENT.orange; }

/** True when a resolved theme is exactly one of the given presets (e.g. the pre-theme look). */
export function isPristine(theme, ids) {
  const resolved = resolveTheme(theme, null);
  return has(PRESETS, resolved.preset) && ids.includes(resolved.preset) && KEYS.every(key => resolved[key] === PRESETS[resolved.preset].theme[key]);
}

const rgb = hex => [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));
const roundHalfEven = value => { const floor = Math.floor(value), rest = value - floor; return rest > 0.5 ? floor + 1 : rest < 0.5 ? floor : floor % 2 === 0 ? floor : floor + 1; };
const toHex = channels => '#' + channels.map(value => Math.max(0, Math.min(255, roundHalfEven(value))).toString(16).padStart(2, '0')).join('');
/** Blend a toward b by weight (0..1) in sRGB. */
export function mix(a, b, weight) {
  const left = rgb(a), right = rgb(b);
  return toHex(left.map((value, index) => value + (right[index] - value) * weight));
}
function luminance(hex) {
  const [r, g, b] = rgb(hex).map(channel => { const c = channel / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** WCAG 2 contrast ratio rounded to 2 decimals. */
export function contrastRatio(a, b) {
  const [high, low] = [luminance(cleanHex(a)), luminance(cleanHex(b))].sort((x, y) => y - x);
  return Math.round(((high + 0.05) / (low + 0.05)) * 100) / 100;
}
function readable(start, toward, against) {
  for (let step = 0; step <= 20; step++) {
    const candidate = mix(start, toward, step / 20);
    if (against.every(background => contrastRatio(candidate, background) >= WARNING_MIN)) return candidate;
  }
  return toward;
}

/** Ordered [name, value] pairs of --brand-* properties for a theme (re-resolved). */
export function cssVarPairs(input) {
  const theme = resolveTheme(input, null);
  const color = Object.fromEntries(COLOR_KEYS.map(key => [key, cleanHex(theme[key])]));
  let [buttonPx, cardPx] = RADII[theme.radius];
  const derived = {
    muted: readable(mix(color.text, color.surface, 0.32), color.text, [color.surface, color.background]),
    faint: readable(mix(color.text, color.surface, 0.4), color.text, [color.surface, color.background]),
    border: mix(color.surface, color.text, 0.12),
    focus: color.text,
    'accent-text': readable(color.primary, color.text, [color.surface, color.background]),
    'accent-soft': mix(color.surface, color.primary, 0.14),
    'accent-border': mix(color.surface, color.primary, 0.3),
    subtle: mix(color.surface, color.text, 0.07),
  };
  const tuning = has(TUNING, theme.preset) ? TUNING[theme.preset] : null;
  if (tuning) {
    const base = PRESETS[theme.preset].theme;
    if (COLOR_KEYS.every(key => theme[key] === base[key])) Object.assign(derived, tuning.colors);
    if (theme.radius === base.radius) [buttonPx, cardPx] = tuning.radius;
  }
  return [
    ['primary', color.primary], ['bg', color.background], ['surface', color.surface], ['text', color.text], ['button-text', color.button_text],
    ['font', FONTS[theme.font][1]], ['radius-btn', `${Math.trunc(buttonPx)}px`], ['radius-card', `${Math.trunc(cardPx)}px`],
    ...Object.entries(derived).map(([name, value]) => [name, cleanHex(value)]),
  ];
}
/** CSS custom properties without braces: "--brand-primary:#rrggbb;...". Whitelist/hex only. */
export function cssVars(input) {
  return cssVarPairs(input).map(([name, value]) => `--brand-${name}:${value}`).join(';');
}
/** Body classes from whitelisted values only. */
export function themeClasses(input) {
  const theme = resolveTheme(input, null);
  // Classic card buttons only while the legacy colours are untouched; a custom
  // primary/button colour makes "filled" really filled.
  const classic = has(TUNING, theme.preset) && TUNING[theme.preset].classic && theme.button_style === 'filled' && COLOR_KEYS.every(key => theme[key] === PRESETS[theme.preset].theme[key]);
  return `btn-${theme.button_style} mode-${theme.mode}${classic ? ' classic' : ''}`;
}

/** Advisory contrast issues of a theme (never blocking). */
export function themeWarnings(input) {
  const theme = resolveTheme(input, null);
  const checks = [
    ['text_background', theme.text, theme.background, 'Текст плохо читается на фоне.'],
    ['text_surface', theme.text, theme.surface, 'Текст плохо читается на карточке.'],
    theme.button_style === 'outline'
      ? ['button_outline', theme.primary, theme.surface, 'Контурная кнопка плохо читается на карточке.']
      : ['button_text', theme.button_text, theme.primary, 'Текст кнопки плохо читается на основном цвете.'],
  ];
  const result = [];
  for (const [code, foreground, background, message] of checks) {
    const ratio = contrastRatio(foreground, background);
    if (ratio < WARNING_MIN) result.push({code, ratio, minimum: WARNING_MIN, message});
  }
  return result;
}

/** Catalogue for editors. */
export function themeOptions() {
  return {
    keys: KEYS,
    presets: Object.entries(PRESETS).map(([id, item]) => ({id, label: item.label, legacy: item.legacy, theme: {...item.theme}})),
    fonts: Object.entries(FONTS).map(([id, [label, stack]]) => ({id, label, stack})),
    radii: Object.entries(RADII).map(([id, [button_px, card_px]]) => ({id, label: RADIUS_LABELS[id], button_px, card_px})),
    button_styles: Object.entries(BUTTONS).map(([id, label]) => ({id, label})),
    modes: Object.entries(MODES).map(([id, label]) => ({id, label})),
  };
}
