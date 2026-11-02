import { isSystemAdmin } from './system-access.js';
import * as oauth from 'oauth4webapi';
import { createRemoteJWKSet, customFetch, decodeJwt, jwtVerify } from 'jose';

// Application authentication supplements Sites on this public Site. It never
// handles Sites' /callback, /signin-with-chatgpt, or /signout-with-chatgpt routes.
const SESSION = '__Host-deo_session';
const EMAIL_BROWSER = '__Host-deo_challenge';
const OAUTH_BROWSER = '__Host-deo_oauth';
const TEN_MINUTES = 600;
const SESSION_AGE = 14 * 86400;
// An active cabinet slides its own expiry forward, so returning after a few
// weeks must not end the login as long as the device cookie survived.
const SESSION_RENEW_BEFORE = 7 * 86400;
const encoder = new TextEncoder();
const timestamp = () => Math.floor(Date.now() / 1000);
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
const DIAGNOSTIC_STAGES = new Set(['configuration', 'state', 'callback_validation', 'pkce_decrypt', 'token_exchange', 'token_validation', 'signature', 'claims', 'identity', 'session', 'dispatch_identity', 'resend_request', 'resend_response']);
const DIAGNOSTIC_CODES = new Set([
  'provider_unavailable', 'invalid_state', 'duplicate_parameters', 'code_missing', 'dispatch_identity_active', 'invalid_subject', 'email_unverified',
  'invalid_client', 'invalid_grant', 'invalid_request', 'unauthorized_client', 'access_denied', 'temporarily_unavailable', 'server_error',
  'AUTH_ENDPOINT_REJECTED', 'AUTH_REDIRECT_REJECTED', 'AUTH_RUNTIME_UNAVAILABLE', 'AUTH_NETWORK_FAILED', 'AUTH_NETWORK_TYPE_ERROR', 'AUTH_NETWORK_TIMEOUT', 'AUTH_UNEXPECTED_ISSUER',
  'AUTH_PROVIDER_REJECTED', 'AUTH_PROVIDER_RESPONSE_INVALID', 'AUTH_EMAIL_NOT_ACCEPTED', 'AUTH_INTERNAL_FAILED', 'AUTH_CRYPTO_FAILED',
  'validation_error', 'invalid_api_key', 'restricted_api_key', 'rate_limit_exceeded', 'missing_required_field', 'invalid_access', 'not_found', 'application_error', 'internal_server_error',
  'OAUTH_RESPONSE_BODY_ERROR', 'OAUTH_AUTHORIZATION_RESPONSE_ERROR', 'OAUTH_INVALID_RESPONSE', 'OAUTH_INVALID_REQUEST', 'OAUTH_RESPONSE_IS_NOT_JSON', 'OAUTH_RESPONSE_IS_NOT_CONFORM', 'OAUTH_PARSE_ERROR', 'OAUTH_JWT_TIMESTAMP_CHECK_FAILED', 'OAUTH_JWT_CLAIM_COMPARISON_FAILED', 'OAUTH_UNSUPPORTED_OPERATION', 'OAUTH_WWW_AUTHENTICATE_CHALLENGE',
  'ERR_JWT_CLAIM_VALIDATION_FAILED', 'ERR_JWT_EXPIRED', 'ERR_JWT_INVALID', 'ERR_JWS_INVALID', 'ERR_JWS_SIGNATURE_VERIFICATION_FAILED', 'ERR_JWKS_NO_MATCHING_KEY', 'ERR_JWKS_TIMEOUT', 'ERR_JWKS_INVALID', 'ERR_JOSE_ALG_NOT_ALLOWED', 'ERR_JOSE_NOT_SUPPORTED',
]);
const DIAGNOSTIC_CLAIMS = new Set(['iss', 'aud', 'nonce', 'iat', 'exp', 'sub', 'azp', 'email_verified']);
class AuthFailure extends Error {
  constructor(code, claim) { super('Authentication operation failed'); this.code = code; this.claim = claim; }
}
function diagnostic(provider, stage, error, status) {
  // Never pass an Error object, message, cause, payload, URL, or arbitrary string
  // to the logger. Every string below is an exact member of a code-owned list.
  const entry = {provider: ['google', 'telegram', 'email'].includes(provider) ? provider : 'email', stage: DIAGNOSTIC_STAGES.has(stage) ? stage : 'configuration'};
  const providerCode = error instanceof oauth.ResponseBodyError || error instanceof oauth.AuthorizationResponseError ? error.error : null;
  const candidate = DIAGNOSTIC_CODES.has(providerCode) ? providerCode : error?.code;
  entry.code = DIAGNOSTIC_CODES.has(candidate) ? candidate : error?.name === 'OperationError' ? 'AUTH_CRYPTO_FAILED' : 'AUTH_INTERNAL_FAILED';
  const claim = error?.claim || error?.cause?.claim;
  if (DIAGNOSTIC_CLAIMS.has(claim)) entry.claim = claim;
  const responseStatus = error?.status ?? status;
  if (Number.isInteger(responseStatus) && responseStatus >= 100 && responseStatus <= 599) entry.status = responseStatus;
  console.warn('deo_auth_failure', entry);
}
const providers = {
  google: {
    issuer: 'https://accounts.google.com',
    authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
    token_endpoint: 'https://oauth2.googleapis.com/token',
    jwks_uri: 'https://www.googleapis.com/oauth2/v3/certs',
  },
  telegram: {
    issuer: 'https://oauth.telegram.org',
    authorization_endpoint: 'https://oauth.telegram.org/auth',
    token_endpoint: 'https://oauth.telegram.org/token',
    jwks_uri: 'https://oauth.telegram.org/.well-known/jwks.json',
  },
};
class AuthError extends Error {
  constructor(status, detail, headers = {}) { super(detail); this.status = status; this.headers = headers; }
}
const fail = (status, detail, headers) => { throw new AuthError(status, detail, headers); };
function response(data, status = 200, cookies = [], extra = {}) {
  const headers = new Headers({'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', ...extra});
  for (const value of cookies) headers.append('Set-Cookie', value);
  return new Response(JSON.stringify(data), {status, headers});
}
function cookie(request, name) {
  const matches = (request.headers.get('cookie') || '').split(';').map(value => value.trim()).filter(value => value.startsWith(`${name}=`));
  return matches.length === 1 ? matches[0].slice(name.length + 1) : '';
}
const opaque = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
function base64(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
function unbase64(value) {
  return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), char => char.charCodeAt(0));
}
const random = () => base64(crypto.getRandomValues(new Uint8Array(32)));
function setCookie(name, value, age) {
  // Max-Age and Expires are both sent: some embedded browsers and older
  // WebViews ignore Max-Age and would otherwise keep the cookie only for the
  // current session, losing the login when the browser is reopened.
  const expires = new Date(age > 0 ? Date.now() + age * 1000 : 0).toUTCString();
  return `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${age}; Expires=${expires}`;
}
function config(env) {
  if (typeof env.AUTH_SECRET !== 'string' || !/^[A-Za-z0-9_-]{43,256}$/.test(env.AUTH_SECRET)) return null;
  try {
    const url = new URL(env.AUTH_ORIGIN);
    if (url.protocol !== 'https:' || url.origin !== env.AUTH_ORIGIN || url.username || url.password) return null;
    return {secret: env.AUTH_SECRET, origin: url.origin};
  } catch { return null; }
}
function email(value) {
  if (typeof value !== 'string') fail(400, 'Укажите корректный email.');
  const result = value.trim().toLowerCase();
  if (result.length > 254 || !/^[^\s@<>\x00-\x1f\x7f]+@[^\s@<>\x00-\x1f\x7f]+\.[^\s@<>\x00-\x1f\x7f]+$/.test(result)) fail(400, 'Укажите корректный email.');
  return result;
}
function mailConfigured(env) {
  if (typeof env.RESEND_API_KEY !== 'string' || !/^re_[A-Za-z0-9_-]{10,}$/.test(env.RESEND_API_KEY) || typeof env.MAIL_FROM !== 'string' || /[\r\n]/.test(env.MAIL_FROM)) return false;
  try {
    const sender = email(env.MAIL_FROM.match(/<([^<>]+)>$/)?.[1] || env.MAIL_FROM);
    return !/(?:@|\.)(?:localhost|invalid|example\.com|example\.org|resend\.dev)$/.test(sender);
  } catch { return false; }
}
function configured(env, provider) {
  if (!config(env) || !env.DB) return false;
  if (provider === 'email') return mailConfigured(env);
  const prefix = provider.toUpperCase();
  return !!providers[provider] && typeof env[`${prefix}_CLIENT_ID`] === 'string' && env[`${prefix}_CLIENT_ID`].length > 0 && env[`${prefix}_CLIENT_ID`].length <= 512 && typeof env[`${prefix}_CLIENT_SECRET`] === 'string' && env[`${prefix}_CLIENT_SECRET`].length >= 16;
}
async function mac(secret, value) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  return base64(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(value))));
}
function equal(left, right) {
  if (!opaque(left) || !opaque(right)) return false;
  let diff = 0;
  for (let i = 0; i < 43; i++) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}
async function encryptionKey(secret) {
  return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', encoder.encode(secret)), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function encrypt(secret, plaintext) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({name: 'AES-GCM', iv}, await encryptionKey(secret), encoder.encode(plaintext));
  return `${base64(iv)}.${base64(new Uint8Array(ciphertext))}`;
}
async function decrypt(secret, value) {
  const [iv, ciphertext] = value.split('.');
  return new TextDecoder().decode(await crypto.subtle.decrypt({name: 'AES-GCM', iv: unbase64(iv)}, await encryptionKey(secret), unbase64(ciphertext)));
}
async function network(input, init) {
  // Endpoints are code-owned. Neither claims, form data, nor runtime strings can
  // redirect the server to an arbitrary issuer, JWKS, token endpoint, or mail API.
  const url = new URL(input instanceof Request ? input.url : String(input));
  const allowed = ['https://api.resend.com/emails', ...Object.values(providers).flatMap(value => [value.token_endpoint, value.jwks_uri])];
  if (!allowed.includes(`${url.origin}${url.pathname}`) || url.search || url.hash) throw new AuthFailure('AUTH_ENDPOINT_REJECTED');
  let signal;
  try { signal = AbortSignal.timeout(8000); }
  catch { throw new AuthFailure('AUTH_RUNTIME_UNAVAILABLE'); }
  let result;
  // workerd only implements manual/follow. Reject redirects ourselves rather
  // than use unsupported redirect:error, and never forward credentials onward.
  try { result = await fetch(input, {...init, redirect: 'manual', signal}); }
  catch (error) { throw new AuthFailure(['AbortError', 'TimeoutError'].includes(error?.name) ? 'AUTH_NETWORK_TIMEOUT' : error?.name === 'TypeError' ? 'AUTH_NETWORK_TYPE_ERROR' : 'AUTH_NETWORK_FAILED'); }
  if (result.status >= 300 && result.status < 400) {
    const error = new AuthFailure('AUTH_REDIRECT_REJECTED'); error.status = result.status;
    throw error;
  }
  return result;
}
function canonical(request, env) {
  const current = config(env);
  if (!current || new URL(request.url).origin !== current.origin) fail(503, 'Этот способ входа пока не подключён.');
  return current;
}
function safeReturn(value, origin) {
  if (!value) return '/app';
  if (!value.startsWith('/') || value.startsWith('//') || /[\x00-\x20\x7f\\]/.test(value)) fail(400, 'Некорректный адрес возврата.');
  const url = new URL(value, origin);
  if (url.origin !== origin || !/^\/app(?:\/|$)/.test(url.pathname)) fail(400, 'Некорректный адрес возврата.');
  return `${url.pathname}${url.search}${url.hash}`;
}
async function cleanup(db) {
  const time = timestamp();
  await db.batch(['app_sessions', 'auth_email_challenges', 'auth_oauth_transactions', 'rate_limits'].map(table => db.prepare(`DELETE FROM ${table} WHERE rowid IN (SELECT rowid FROM ${table} WHERE expires_at<? LIMIT 100)`).bind(time)));
}
export function appProviderList(request, env) {
  const originMatches = config(env)?.origin === new URL(request.url).origin;
  return {providers: [
    {id: 'chatgpt', enabled: true, kind: 'redirect', start_url: '/signin-with-chatgpt?return_to=%2Fapp'},
    ...['email', 'google', 'telegram'].map(provider => {
      const enabled = !!originMatches && configured(env, provider);
      return {id: provider, enabled, kind: provider === 'email' ? 'email_code' : 'redirect', ...(enabled && provider !== 'email' ? {start_url: `/api/v1/auth/${provider}/start?return_to=%2Fapp`} : {}), ...(!enabled ? {unavailable_reason: 'not_configured'} : {})};
    }),
  ]};
}
export async function appIdentity(request, env) {
  const current = config(env), token = cookie(request, SESSION);
  if (!current || new URL(request.url).origin !== current.origin || !opaque(token)) return null;
  const row = await env.DB.prepare('SELECT s.user_id,s.provider,a.email,a.display_name FROM app_sessions s JOIN users u ON u.id=s.user_id JOIN auth_identities a ON a.user_id=u.id AND a.provider=s.provider WHERE s.token_hash=? AND s.expires_at>?').bind(await mac(current.secret, `session:${token}`), timestamp()).first();
  if (!row || !row.user_id.startsWith('app_')) return null;
  return {id: row.user_id, email: row.email, username: row.display_name || row.email || 'Пользователь Telegram', provider: row.provider, auth_mode: 'app', is_staff: false};
}
export function appSessionData(user) {
  return {authenticated: true, ...(isSystemAdmin(user) ? {is_system_admin: true} : {}), username: user.username || user.email, is_staff: false, auth_mode: 'app', provider: user.provider, logout_url: '/api/v1/auth/logout'};
}
/**
 * Sliding expiry for an existing application session. Called when the cabinet
 * boots: a valid session in its last week is extended and the browser cookie is
 * re-issued, so a returning visitor is not logged out while the cookie lives.
 * The token itself is not rotated here; revoking the row still ends the login.
 */
export async function renewAppSession(request, env, user) {
  const current = config(env), token = cookie(request, SESSION);
  if (!current || user?.auth_mode !== 'app' || !opaque(token) || new URL(request.url).origin !== current.origin) return null;
  const hash = await mac(current.secret, `session:${token}`), time = timestamp();
  const row = await env.DB.prepare('SELECT expires_at FROM app_sessions WHERE token_hash=? AND user_id=?').bind(hash, user.id).first();
  if (!row || row.expires_at - time >= SESSION_RENEW_BEFORE) return null;
  const expires = time + SESSION_AGE;
  await env.DB.prepare('UPDATE app_sessions SET expires_at=? WHERE token_hash=?').bind(expires, hash).run();
  return setCookie(SESSION, token, SESSION_AGE);
}
async function resolveIdentity(db, provider, issuer, subject, address, displayName) {
  let existing = await db.prepare('SELECT user_id FROM auth_identities WHERE provider=? AND issuer=? AND subject=?').bind(provider, issuer, subject).first();
  if (!existing) {
    const userId = `app_${random()}`;
    try {
      await db.batch([
        db.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind(userId, address, new Date().toISOString()),
        db.prepare('INSERT INTO auth_identities (id,user_id,provider,issuer,subject,email,display_name,created_at) VALUES (?,?,?,?,?,?,?,?)').bind(random(), userId, provider, issuer, subject, address, displayName, timestamp()),
      ]);
      existing = {user_id: userId};
    } catch (error) {
      // A simultaneous first login may win the unique provider-subject key. The
      // transactional batch rolls back our user; never adopt by matching email.
      existing = await db.prepare('SELECT user_id FROM auth_identities WHERE provider=? AND issuer=? AND subject=?').bind(provider, issuer, subject).first();
      if (!existing) throw error;
    }
  }
  if (!existing.user_id.startsWith('app_')) throw new Error('Unexpected application principal');
  await db.batch([
    db.prepare('UPDATE users SET email=? WHERE id=?').bind(address, existing.user_id),
    db.prepare('UPDATE auth_identities SET email=?,display_name=? WHERE provider=? AND issuer=? AND subject=?').bind(address, displayName, provider, issuer, subject),
  ]);
  return {id: existing.user_id, email: address, username: displayName || address, provider, auth_mode: 'app', is_staff: false};
}
async function issueSession(request, env, user) {
  const current = config(env), token = random(), time = timestamp();
  const previous = cookie(request, SESSION);
  const statements = [];
  if (opaque(previous)) statements.push(env.DB.prepare('DELETE FROM app_sessions WHERE token_hash=?').bind(await mac(current.secret, `session:${previous}`)));
  statements.push(env.DB.prepare('INSERT INTO app_sessions (token_hash,user_id,provider,created_at,expires_at) VALUES (?,?,?,?,?)').bind(await mac(current.secret, `session:${token}`), user.id, user.provider, time, time + SESSION_AGE));
  await env.DB.batch(statements);
  return setCookie(SESSION, token, SESSION_AGE);
}
function otp() {
  let value;
  do { value = crypto.getRandomValues(new Uint32Array(1))[0]; } while (value >= 4294000000);
  return String(value % 1000000).padStart(6, '0');
}
async function requestEmail(request, env, helpers, current) {
  const data = await helpers.payload(request), address = email(data.email), time = timestamp();
  const addressHash = await mac(current.secret, `email:${address}`);
  await helpers.limit(env.DB, request, null, 'email-send-ip', 10, TEN_MINUTES);
  await helpers.limit(env.DB, request, {id: addressHash}, 'email-send-address', 3, TEN_MINUTES);
  // One atomic rolling reservation, shared by all Worker instances. A concurrent
  // request cannot send a second code before the minute has elapsed.
  const cooldownKey = `email-cooldown:${addressHash}`;
  const reservation = await env.DB.prepare('INSERT INTO rate_limits (key,attempts,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET attempts=1,expires_at=excluded.expires_at WHERE rate_limits.expires_at<=? RETURNING expires_at').bind(cooldownKey, time + 60, time).first();
  if (!reservation) {
    const active = await env.DB.prepare('SELECT expires_at FROM rate_limits WHERE key=?').bind(cooldownKey).first();
    fail(429, 'Повторный код можно запросить через минуту.', {'Retry-After': String(Math.max(1, (active?.expires_at || time + 60) - time))});
  }
  const challenge = random(), code = otp();
  const browser = opaque(cookie(request, EMAIL_BROWSER)) ? cookie(request, EMAIL_BROWSER) : random();
  const browserHash = await mac(current.secret, `email-browser:${browser}`);
  await env.DB.prepare('INSERT INTO auth_email_challenges (id,email,email_hash,browser_hash,code_hash,attempts,created_at,expires_at) VALUES (?,?,?,?,?,0,?,?)').bind(challenge, address, addressHash, browserHash, await mac(current.secret, `otp:${challenge}:${address}:${code}`), time, time + TEN_MINUTES).run();
  let mailStage = 'resend_request', mailStatus;
  try {
    const result = await network('https://api.resend.com/emails', {method: 'POST', headers: {'Authorization': `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `deo-login-${challenge}`}, body: JSON.stringify({from: env.MAIL_FROM, to: [address], subject: 'Код входа в DEO TAP', text: `Ваш код входа в DEO TAP: ${code}\n\nКод действует 10 минут. Введите его в том же браузере, где запросили вход. Никому не сообщайте код. Если вы не запрашивали вход, проигнорируйте письмо.`})});
    mailStage = 'resend_response'; mailStatus = result.status;
    let body;
    try { body = await result.json(); } catch { throw new AuthFailure('AUTH_PROVIDER_RESPONSE_INVALID'); }
    if (!result.ok) throw new AuthFailure(DIAGNOSTIC_CODES.has(body?.name) ? body.name : 'AUTH_PROVIDER_REJECTED');
    if (typeof body?.id !== 'string' || !body.id) throw new AuthFailure('AUTH_EMAIL_NOT_ACCEPTED');
  } catch (error) {
    diagnostic('email', mailStage, error, mailStatus);
    await env.DB.prepare('DELETE FROM auth_email_challenges WHERE id=?').bind(challenge).run();
    fail(503, 'Не удалось отправить код. Повторите позже.');
  }
  await env.DB.prepare('UPDATE auth_email_challenges SET consumed_at=? WHERE browser_hash=? AND id!=? AND consumed_at IS NULL').bind(time, browserHash, challenge).run();
  return response({challenge_id: challenge, detail: 'Код отправлен на указанный email.', code_length: 6, expires_in: TEN_MINUTES, resend_after: 60}, 202, [setCookie(EMAIL_BROWSER, browser, TEN_MINUTES)]);
}
async function verifyEmail(request, env, helpers, current) {
  const data = await helpers.payload(request), browser = cookie(request, EMAIL_BROWSER);
  const invalid = () => fail(400, 'Код недействителен или устарел. Запросите новый код.');
  if (!opaque(data.challenge_id) || !opaque(browser) || typeof data.code !== 'string' || !/^\d{6}$/.test(data.code)) invalid();
  await helpers.limit(env.DB, request, null, 'email-verify-ip', 30, TEN_MINUTES);
  const browserHash = await mac(current.secret, `email-browser:${browser}`), time = timestamp();
  const challenge = await env.DB.prepare('UPDATE auth_email_challenges SET attempts=attempts+1 WHERE id=? AND browser_hash=? AND consumed_at IS NULL AND expires_at>? AND attempts<5 RETURNING *').bind(data.challenge_id, browserHash, time).first();
  if (!challenge) invalid();
  const supplied = await mac(current.secret, `otp:${challenge.id}:${challenge.email}:${data.code}`);
  if (!equal(challenge.code_hash, supplied)) invalid();
  const consumed = await env.DB.prepare('UPDATE auth_email_challenges SET consumed_at=? WHERE id=? AND consumed_at IS NULL AND expires_at>? RETURNING id').bind(time, challenge.id, time).first();
  if (!consumed) invalid();
  const user = await resolveIdentity(env.DB, 'email', current.origin, challenge.email, challenge.email, challenge.email);
  const session = await issueSession(request, env, user);
  return response(appSessionData(user), 200, [session, setCookie(EMAIL_BROWSER, '', 0)]);
}
async function startOAuth(request, env, helpers, provider, current) {
  await helpers.limit(env.DB, request, null, 'oauth-start-ip', 20, TEN_MINUTES);
  const returnTo = safeReturn(new URL(request.url).searchParams.get('return_to'), current.origin);
  const state = random(), nonce = random(), browser = random(), verifier = oauth.generateRandomCodeVerifier(), time = timestamp();
  await env.DB.prepare('INSERT INTO auth_oauth_transactions (state_hash,provider,browser_hash,verifier,nonce,return_to,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?)').bind(await mac(current.secret, `oauth-state:${state}`), provider, await mac(current.secret, `oauth-browser:${browser}`), await encrypt(current.secret, verifier), nonce, returnTo, time, time + TEN_MINUTES).run();
  const url = new URL(providers[provider].authorization_endpoint);
  for (const [key, value] of Object.entries({client_id: env[`${provider.toUpperCase()}_CLIENT_ID`], redirect_uri: `${current.origin}/api/v1/auth/${provider}/callback`, response_type: 'code', scope: provider === 'google' ? 'openid email profile' : 'openid profile', state, nonce, code_challenge: await oauth.calculatePKCECodeChallenge(verifier), code_challenge_method: 'S256'})) url.searchParams.set(key, value);
  return new Response(null, {status: 302, headers: {'Location': url.href, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Set-Cookie': setCookie(OAUTH_BROWSER, browser, TEN_MINUTES)}});
}
function oauthError(code) {
  return new Response(null, {status: 302, headers: {'Location': `/app?auth_error=${code}`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Set-Cookie': setCookie(OAUTH_BROWSER, '', 0)}});
}
async function callbackOAuth(request, env, helpers, provider) {
  if (!configured(env, provider) || config(env)?.origin !== new URL(request.url).origin) {
    diagnostic(provider, 'configuration', new AuthFailure('provider_unavailable'));
    return oauthError('provider_unavailable');
  }
  const current = config(env), url = new URL(request.url), browser = cookie(request, OAUTH_BROWSER);
  const states = url.searchParams.getAll('state');
  if (states.length !== 1 || !opaque(states[0]) || !opaque(browser)) {
    diagnostic(provider, 'state', new AuthFailure('invalid_state'));
    return oauthError('invalid_state');
  }
  const keys = [...url.searchParams.keys()];
  if (new Set(keys).size !== keys.length) {
    diagnostic(provider, 'callback_validation', new AuthFailure('duplicate_parameters'));
    return oauthError('invalid_state');
  }
  let stage = 'state', tokenStatus;
  try {
    await helpers.limit(env.DB, request, null, 'oauth-callback-ip', 40, TEN_MINUTES);
    const transaction = await env.DB.prepare('DELETE FROM auth_oauth_transactions WHERE state_hash=? AND browser_hash=? AND provider=? RETURNING *').bind(await mac(current.secret, `oauth-state:${states[0]}`), await mac(current.secret, `oauth-browser:${browser}`), provider).first();
    if (!transaction || transaction.expires_at <= timestamp()) {
      diagnostic(provider, 'state', new AuthFailure('invalid_state'));
      return oauthError('invalid_state');
    }
    const as = {...providers[provider], id_token_signing_alg_values_supported: ['RS256'], code_challenge_methods_supported: ['S256']};
    const client = {client_id: env[`${provider.toUpperCase()}_CLIENT_ID`], id_token_signed_response_alg: 'RS256'};
    let params;
    stage = 'callback_validation';
    // The callback response may also carry either documented Google issuer.
    // Foreign issuers still go through the strict canonical comparison and fail.
    const responseServer = provider === 'google' && url.searchParams.get('iss') === GOOGLE_ISSUERS[1] ? {...as, issuer: GOOGLE_ISSUERS[1]} : as;
    try { params = oauth.validateAuthResponse(responseServer, client, url, states[0]); }
    catch (error) {
      diagnostic(provider, stage, error);
      return oauthError(error instanceof oauth.AuthorizationResponseError && error.error === 'access_denied' ? 'cancelled' : 'authentication_failed');
    }
    if (!params.get('code') || params.get('code').length > 4096) {
      diagnostic(provider, stage, new AuthFailure('code_missing'));
      return oauthError('authentication_failed');
    }
    const clientAuth = provider === 'telegram' ? oauth.ClientSecretBasic(env.TELEGRAM_CLIENT_SECRET) : oauth.ClientSecretPost(env.GOOGLE_CLIENT_SECRET);
    stage = 'pkce_decrypt';
    const verifier = await decrypt(current.secret, transaction.verifier);
    stage = 'token_exchange';
    const tokenResponse = await oauth.authorizationCodeGrantRequest(as, client, clientAuth, params, `${current.origin}/api/v1/auth/${provider}/callback`, verifier, {[oauth.customFetch]: network});
    tokenStatus = tokenResponse.status; stage = 'token_validation';
    let tokenServer = as;
    if (provider === 'google' && tokenResponse.status === 200) {
      const body = await tokenResponse.clone().json();
      // Unverified decoding ONLY selects from two fixed, documented Google
      // issuers. It cannot select endpoints, a signer, a user, or another issuer.
      // oauth4webapi validates that exact issuer; jose then verifies the signature
      // and all required claims against the same exact allowlist below.
      if (typeof body?.id_token === 'string') {
        const issuer = decodeJwt(body.id_token).iss;
        if (!GOOGLE_ISSUERS.includes(issuer)) throw new AuthFailure('AUTH_UNEXPECTED_ISSUER', 'iss');
        tokenServer = {...as, issuer};
      }
    }
    const tokens = await oauth.processAuthorizationCodeResponse(tokenServer, client, tokenResponse, {expectedNonce: transaction.nonce, requireIdToken: true});
    // Independently require the provider's digital signature, never just decoded
    // claims or a client-provided email. No UserInfo or refresh-token permission.
    stage = 'signature';
    const keySet = createRemoteJWKSet(new URL(as.jwks_uri), {[customFetch]: network});
    const {payload: claims} = await jwtVerify(tokens.id_token, keySet, {issuer: provider === 'google' ? GOOGLE_ISSUERS : as.issuer, audience: client.client_id, algorithms: ['RS256'], requiredClaims: ['sub', 'iat', 'exp', 'nonce'], clockTolerance: 5, maxTokenAge: '10 minutes'});
    stage = 'claims';
    if (claims.nonce !== transaction.nonce || typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 256) {
      diagnostic(provider, stage, new AuthFailure('invalid_subject'));
      return oauthError('authentication_failed');
    }
    let address, displayName;
    if (provider === 'google') {
      if (claims.email_verified !== true) {
        diagnostic(provider, stage, new AuthFailure('email_unverified', 'email_verified'));
        return oauthError('authentication_failed');
      }
      address = email(claims.email); displayName = address;
    } else {
      address = `telegram+${(await mac(current.secret, `telegram-email:${claims.sub}`)).slice(0, 24).toLowerCase()}@identity.deo-tap.invalid`;
      displayName = typeof claims.name === 'string' ? claims.name.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 120) : '';
      if (!displayName) displayName = 'Пользователь Telegram';
    }
    stage = 'identity';
    // Both Google issuer spellings persist under the canonical key, preserving
    // the same account and organization memberships on later sign-ins.
    const user = await resolveIdentity(env.DB, provider, as.issuer, claims.sub, address, displayName);
    stage = 'session';
    const session = await issueSession(request, env, user);
    const headers = new Headers({'Location': safeReturn(transaction.return_to, current.origin), 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'});
    headers.append('Set-Cookie', session); headers.append('Set-Cookie', setCookie(OAUTH_BROWSER, '', 0));
    return new Response(null, {status: 302, headers});
  } catch (error) {
    // Provider tokens, codes, email, body, and error_description never reach logs
    // or redirect query strings. Retrying starts a new single-use transaction.
    diagnostic(provider, stage, error, tokenStatus);
    return oauthError('authentication_failed');
  }
}
export async function handleAppAuth(request, env, helpers, dispatchUser) {
  const path = new URL(request.url).pathname;
  if (path === '/api/v1/auth/providers') return ['GET', 'HEAD'].includes(request.method) ? response(appProviderList(request, env)) : response({detail: 'Метод не поддерживается.'}, 405);
  const match = path.match(/^\/api\/v1\/auth\/(google|telegram)\/(start|callback)$/);
  if (match?.[2] === 'callback' && request.method === 'GET') {
    if (dispatchUser) {
      diagnostic(match[1], 'dispatch_identity', new AuthFailure('dispatch_identity_active'));
      return oauthError('authentication_failed');
    }
    return callbackOAuth(request, env, helpers, match[1]);
  }
  const emailRoute = path === '/api/v1/auth/email/request' || path === '/api/v1/auth/email/verify';
  const logout = path === '/api/v1/auth/logout';
  if (!match && !emailRoute && !logout) return null;
  try {
    if (match) {
      if (request.method !== 'GET') fail(405, 'Метод не поддерживается.');
      const current = canonical(request, env);
      if (!configured(env, match[1])) fail(503, 'Этот способ входа пока не подключён.');
      if (dispatchUser) fail(409, 'Вы уже вошли через ChatGPT. Для другого способа входа сначала выйдите.');
      await cleanup(env.DB);
      return await startOAuth(request, env, helpers, match[1], current);
    }
    if (request.method !== 'POST') fail(405, 'Метод не поддерживается.');
    helpers.csrf(request);
    if (logout) {
      const current = config(env), token = cookie(request, SESSION);
      if (current && opaque(token)) await env.DB.prepare('DELETE FROM app_sessions WHERE token_hash=?').bind(await mac(current.secret, `session:${token}`)).run();
      return response({authenticated: false}, 200, [setCookie(SESSION, '', 0), setCookie(EMAIL_BROWSER, '', 0), setCookie(OAUTH_BROWSER, '', 0)]);
    }
    const current = canonical(request, env);
    if (!configured(env, 'email')) fail(503, 'Вход по email пока не подключён.');
    if (dispatchUser) fail(409, 'Вы уже вошли через ChatGPT. Для другого способа входа сначала выйдите.');
    await cleanup(env.DB);
    return await (path.endsWith('/request') ? requestEmail(request, env, helpers, current) : verifyEmail(request, env, helpers, current));
  } catch (error) {
    if (error instanceof AuthError) return response({detail: error.message}, error.status, [], error.headers);
    // Core helpers may throw their own typed HTTP errors (CSRF, input, limits).
    if (Number.isInteger(error?.status) && error.status >= 400 && error.status < 500) return response({detail: error.message}, error.status, [], error.headers);
    return response({detail: 'Сервис входа временно недоступен. Повторите позже.'}, 503);
  }
}
