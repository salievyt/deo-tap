import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import {generateKeyPair, exportJWK, SignJWT} from 'jose';
import {handleApi} from './api.js';

// Explicit local D1 adapter; production has no test identity or network override.
class LocalD1 {
  constructor() {
    this.sqlite = new DatabaseSync(':memory:');
    this.sqlite.exec('PRAGMA foreign_keys=ON');
    for (const file of readdirSync(new URL('../drizzle/', import.meta.url)).filter(file => file.endsWith('.sql')).sort()) this.sqlite.exec(readFileSync(new URL(`../drizzle/${file}`, import.meta.url), 'utf8'));
  }
  prepare(sql) {
    const sqlite = this.sqlite;
    return {sql, values: [], bind(...values) { this.values = values; return this; },
      async first() { return sqlite.prepare(sql).get(...this.values) ?? null; },
      async all() { return {success: true, results: sqlite.prepare(sql).all(...this.values)}; },
      async run() { const result = sqlite.prepare(sql).run(...this.values); return {success: true, meta: {changes: result.changes}}; },
    };
  }
  async batch(statements) {
    this.sqlite.exec('BEGIN');
    try {
      const result = statements.map(statement => ({success: true, meta: {changes: this.sqlite.prepare(statement.sql).run(...statement.values).changes}}));
      this.sqlite.exec('COMMIT'); return result;
    } catch (error) { this.sqlite.exec('ROLLBACK'); throw error; }
  }
}
const ORIGIN = 'https://deo.test';
const envFor = db => ({DB: db, AUTH_ORIGIN: ORIGIN, AUTH_SECRET: 'test-auth-secret-'.padEnd(64, 'a'), RESEND_API_KEY: 're_test-mail-credential', MAIL_FROM: 'DEO TAP <login@verified.example.net>', GOOGLE_CLIENT_ID: 'test-google-client', GOOGLE_CLIENT_SECRET: 'test-google-secret', TELEGRAM_CLIENT_ID: '123456789', TELEGRAM_CLIENT_SECRET: 'test-telegram-secret'});
class Client {
  constructor(env, ip = '203.0.113.4') { this.env = env; this.cookies = new Map(); this.ip = ip; }
  async request(path, method = 'GET', body, extra = {}) {
    const headers = new Headers({'Content-Type': 'application/json', 'Origin': ORIGIN, 'cf-connecting-ip': this.ip});
    if (this.cookies.size) headers.set('Cookie', [...this.cookies].map(([key, value]) => `${key}=${value}`).join('; '));
    if (this.cookies.has('csrftoken')) headers.set('X-CSRFToken', this.cookies.get('csrftoken'));
    for (const [key, value] of Object.entries(extra)) value === null ? headers.delete(key) : headers.set(key, value);
    const result = await handleApi(new Request(path.startsWith('https:') ? path : `${ORIGIN}${path}`, {method, headers, ...(body !== undefined ? {body: JSON.stringify(body)} : {})}), this.env);
    for (const header of result.headers.getSetCookie()) {
      const pair = header.split(';')[0], split = pair.indexOf('='), key = pair.slice(0, split), value = pair.slice(split + 1);
      if (!value || /Max-Age=0(?:;|$)/.test(header)) this.cookies.delete(key); else this.cookies.set(key, value);
    }
    return result;
  }
  async session() { return (await this.request('/api/v1/auth/session')).json(); }
  async requestCode(address = 'member@example.net') {
    await this.session();
    const result = await this.request('/api/v1/auth/email/request', 'POST', {email: address});
    assert.equal(result.status, 202, await result.clone().text());
    return result.json();
  }
  async verify(challenge, code, extra = {}, headers = {}) { return this.request('/api/v1/auth/email/verify', 'POST', {challenge_id: challenge.challenge_id, code, ...extra}, headers); }
  async organization(name = 'Новый кабинет') {
    const result = await this.request('/api/v1/organizations', 'POST', {name});
    assert.equal(result.status, 201, await result.clone().text()); return result.json();
  }
}
const keys = await generateKeyPair('RS256');
const jwk = {...await exportJWK(keys.publicKey), kid: 'test-signing-key', alg: 'RS256', use: 'sig'};
const badKeys = await generateKeyPair('RS256');
function fixture(t, options = {}) {
  const captured = {emails: [], tokens: [], requests: [], nonce: '', challenge: '', provider: '', overrides: {}, signBad: false, mailFails: false, networkFailure: null, mailResponse: null, tokenResponse: null, redirectAt: null};
  t.mock.method(globalThis, 'fetch', async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    // Match workerd's supported redirect modes on every successful network path.
    if (init.redirect === 'error') throw new TypeError('Invalid redirect value');
    assert.equal(init.redirect, 'manual');
    assert.ok(init.signal instanceof AbortSignal);
    captured.requests.push(url);
    if (captured.redirectAt?.url === url) return new Response(null, {status: captured.redirectAt.status, headers: {'Location': 'https://foreign.example/credential-sink'}});
    if (captured.networkFailure && ['https://api.resend.com/emails', 'https://oauth2.googleapis.com/token'].includes(url)) throw captured.networkFailure;
    if (url === 'https://api.resend.com/emails') {
      const body = JSON.parse(init.body); captured.emails.push(body);
      assert.match(init.headers.Authorization, /^Bearer re_/);
      if (captured.mailResponse) return Response.json(captured.mailResponse.body, {status: captured.mailResponse.status});
      return Response.json(captured.mailFails ? {message: 'Provider unavailable'} : {id: 'test-message-id'}, {status: captured.mailFails ? 503 : 200});
    }
    if (['https://www.googleapis.com/oauth2/v3/certs', 'https://oauth.telegram.org/.well-known/jwks.json'].includes(url)) return Response.json({keys: [jwk]});
    if (['https://oauth2.googleapis.com/token', 'https://oauth.telegram.org/token'].includes(url)) {
      const body = new URLSearchParams(init.body), provider = url.includes('telegram') ? 'telegram' : 'google';
      captured.tokens.push({body, headers: new Headers(init.headers)});
      if (captured.tokenResponse) return Response.json(captured.tokenResponse.body, {status: captured.tokenResponse.status});
      assert.equal(body.get('grant_type'), 'authorization_code');
      assert.equal(body.get('redirect_uri'), `${ORIGIN}/api/v1/auth/${provider}/callback`);
      const verifier = body.get('code_verifier');
      assert.ok(verifier && verifier.length >= 43);
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
      assert.equal(Buffer.from(digest).toString('base64url'), captured.challenge);
      const issuer = provider === 'google' ? 'https://accounts.google.com' : 'https://oauth.telegram.org';
      const address = options.email || 'member@example.net';
      const claims = {sub: `${provider}-subject-one`, nonce: captured.nonce, ...(provider === 'google' ? {email: address, email_verified: true} : {name: 'Тест Telegram'}), ...captured.overrides};
      const token = await new SignJWT(claims).setProtectedHeader({alg: 'RS256', kid: jwk.kid}).setIssuer(captured.overrides.iss || issuer).setAudience(captured.overrides.aud || (provider === 'google' ? 'test-google-client' : '123456789')).setIssuedAt(captured.overrides.iat || Math.floor(Date.now()/1000)).setExpirationTime(captured.overrides.exp || '5m').sign(captured.signBad ? badKeys.privateKey : keys.privateKey);
      return Response.json({access_token: 'test-not-real-access-token', token_type: 'Bearer', expires_in: 300, id_token: token});
    }
    throw new Error(`Unexpected test network ${url}`);
  });
  return captured;
}
const codeFrom = captured => captured.emails.at(-1).text.match(/: (\d{6})\n/)[1];
async function start(client, captured, provider = 'google', returnTo = '/app') {
  const result = await client.request(`/api/v1/auth/${provider}/start?return_to=${encodeURIComponent(returnTo)}`);
  assert.equal(result.status, 302, await result.clone().text());
  const url = new URL(result.headers.get('location'));
  assert.equal(url.origin, provider === 'google' ? 'https://accounts.google.com' : 'https://oauth.telegram.org');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(url.searchParams.get('nonce'));
  captured.nonce = url.searchParams.get('nonce'); captured.challenge = url.searchParams.get('code_challenge');
  return {state: url.searchParams.get('state'), provider};
}
const callback = (client, begun, suffix = '') => client.request(`/api/v1/auth/${begun.provider}/callback?code=test-code&state=${begun.state}${suffix}`);
const assertError = (response, code) => { assert.equal(response.status, 302); assert.equal(response.headers.get('location'), `/app?auth_error=${code}`); };

test('providers fail closed without credentials and reject configured auth on foreign origins', async () => {
  const db = new LocalD1(), client = new Client({DB: db});
  const initial = await (await client.request('/api/v1/auth/providers')).json();
  assert.equal(initial.providers.find(provider => provider.id === 'chatgpt').enabled, true);
  for (const provider of initial.providers.filter(provider => provider.id !== 'chatgpt')) { assert.equal(provider.enabled, false); assert.equal(provider.unavailable_reason, 'not_configured'); }
  await client.session();
  assert.equal((await client.request('/api/v1/auth/email/request', 'POST', {email: 'member@example.net'})).status, 503);
  client.env = envFor(db);
  assert.equal((await client.request('/api/v1/auth/google/start')).status, 302);
  assert.equal((await client.request('https://evil.example/api/v1/auth/google/start')).status, 503);
  assertError(await client.request('https://evil.example/api/v1/auth/google/callback?state=x'), 'provider_unavailable');
  const enabled = await (await client.request('/api/v1/auth/providers')).json();
  assert.equal(enabled.providers.every(provider => provider.enabled), true);
});

test('email sends a real provider request, binds the code, starts isolated non-staff session and revokes logout', async t => {
  const captured = fixture(t), db = new LocalD1(), client = new Client(envFor(db));
  const challenge = await client.requestCode('  Member@Example.net  ');
  assert.equal(challenge.code_length, 6); assert.equal(challenge.expires_in, 600); assert.equal(challenge.resend_after, 60);
  assert.deepEqual(captured.emails[0].to, ['member@example.net']);
  assert.match(captured.emails[0].html, /<html lang="ru">/);
  assert.match(captured.emails[0].html, /https:\/\/tap\.deo-core\.codes\/images\/brand\/deocore-logo\.png/);
  assert.ok(captured.emails[0].html.includes(codeFrom(captured)));
  assert.match(captured.emails[0].html, /10 минут/);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
  const stored = db.sqlite.prepare('SELECT * FROM auth_email_challenges').get(), code = codeFrom(captured);
  assert.notEqual(stored.code_hash, code); assert.notEqual(stored.browser_hash, client.cookies.get('__Host-deo_challenge'));
  const verified = await client.verify(challenge, code, {user_id: 'deo-managed-service', is_staff: true});
  assert.equal(verified.status, 200, await verified.clone().text());
  const session = await verified.json();
  assert.deepEqual(session, {authenticated: true, username: 'member@example.net', is_staff: false, auth_mode: 'app', provider: 'email', logout_url: '/api/v1/auth/logout'});
  const sessionCookie = verified.headers.getSetCookie().find(value => value.startsWith('__Host-deo_session='));
  assert.match(sessionCookie, /; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=1209600; Expires=[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/); assert.doesNotMatch(sessionCookie, /Domain=/);
  const opaqueToken = client.cookies.get('__Host-deo_session'), storedSession = db.sqlite.prepare('SELECT * FROM app_sessions').get();
  assert.notEqual(storedSession.token_hash, opaqueToken); assert.match(storedSession.user_id, /^app_/);
  assert.equal((await client.session()).provider, 'email');
  await client.organization();
  assert.equal((await client.request('/api/v1/tags', 'POST', {organization: 1, name: 'staff injection', is_staff: true})).status, 403);
  assert.equal((await client.request('/api/v1/auth/logout', 'POST', {}, {'X-CSRFToken': null})).status, 403);
  assert.equal((await client.request('/api/v1/auth/logout', 'POST', {})).status, 200);
  assert.equal((await client.session()).authenticated, false);
  client.cookies.set('__Host-deo_session', opaqueToken);
  assert.equal((await client.session()).authenticated, false);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM app_sessions').get().n, 0);
});

test('an active cabinet extends its session before the cookie window closes', async t => {
  const captured = fixture(t), db = new LocalD1(), client = new Client(envFor(db));
  const challenge = await client.requestCode(), code = codeFrom(captured);
  assert.equal((await client.verify(challenge, code)).status, 200);
  const token = client.cookies.get('__Host-deo_session');
  const soon = Math.floor(Date.now() / 1000) + 60 * 60;
  db.sqlite.prepare('UPDATE app_sessions SET expires_at=?').run(soon);
  const response = await client.request('/api/v1/auth/session');
  assert.equal((await response.json()).authenticated, true);
  const refreshed = response.headers.getSetCookie().find(value => value.startsWith('__Host-deo_session='));
  assert.ok(refreshed, 'the session cookie must be re-issued on renewal');
  assert.match(refreshed, new RegExp(`^__Host-deo_session=${token};`));
  assert.match(refreshed, /Max-Age=1209600; Expires=/);
  const extended = db.sqlite.prepare('SELECT expires_at FROM app_sessions').get().expires_at;
  assert.ok(extended - soon > 13 * 86400);
  // A freshly renewed session is not rewritten again on the next page load.
  const next = await client.request('/api/v1/auth/session');
  assert.equal(next.headers.getSetCookie().some(value => value.startsWith('__Host-deo_session=')), false);
  assert.equal(db.sqlite.prepare('SELECT expires_at FROM app_sessions').get().expires_at, extended);
  // Renewal never resurrects a revoked or expired session.
  db.sqlite.prepare('DELETE FROM app_sessions').run();
  assert.equal((await client.session()).authenticated, false);
});

test('email request/verification require CSRF and browser binding; wrong and expired codes do not create users', async t => {
  const captured = fixture(t), db = new LocalD1(), env = envFor(db), client = new Client(env), attacker = new Client(env, '203.0.113.5');
  assert.equal((await client.request('/api/v1/auth/email/request', 'POST', {email: 'member@example.net'})).status, 403);
  const challenge = await client.requestCode(), code = codeFrom(captured);
  await attacker.session();
  assert.equal((await attacker.verify(challenge, code)).status, 400);
  assert.equal((await client.verify(challenge, code, {}, {'Origin': 'https://evil.example'})).status, 403);
  assert.equal((await client.verify(challenge, code, {}, {'X-CSRFToken': null})).status, 403);
  assert.equal((await client.verify(challenge, code)).status, 200);
});

test('five incorrect OTP attempts lock the challenge and expiry is enforced', async t => {
  const captured = fixture(t), db = new LocalD1(), client = new Client(envFor(db));
  const challenge = await client.requestCode(), code = codeFrom(captured), wrong = code === '000000' ? '111111' : '000000';
  for (let attempt = 0; attempt < 5; attempt++) assert.equal((await client.verify(challenge, wrong)).status, 400);
  assert.equal((await client.verify(challenge, code)).status, 400);
  assert.equal(db.sqlite.prepare('SELECT attempts FROM auth_email_challenges').get().attempts, 5);
  db.sqlite.prepare('DELETE FROM rate_limits').run();
  const expired = await client.requestCode('second@example.net');
  db.sqlite.prepare('UPDATE auth_email_challenges SET expires_at=0 WHERE id=?').run(expired.challenge_id);
  assert.equal((await client.verify(expired, codeFrom(captured))).status, 400);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
});

test('email delivery failure creates neither account nor usable challenge; cooldown and rates live in D1', async t => {
  const captured = fixture(t), db = new LocalD1(), env = envFor(db), client = new Client(env);
  await client.session(); captured.mailFails = true;
  assert.equal((await client.request('/api/v1/auth/email/request', 'POST', {email: 'member@example.net'})).status, 503);
  assert.equal(client.cookies.has('__Host-deo_challenge'), false);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM auth_email_challenges').get().n, 0);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
  captured.mailFails = false;
  const otherInstance = new Client(env, '203.0.113.6'); await otherInstance.session();
  const cooldown = await otherInstance.request('/api/v1/auth/email/request', 'POST', {email: 'member@example.net'});
  assert.equal(cooldown.status, 429); assert.ok(Number(cooldown.headers.get('retry-after')) > 0);
  const sent = await client.requestCode('different@example.net');
  assert.ok(sent.challenge_id);
  const concurrent = await Promise.all([client.request('/api/v1/auth/email/request', 'POST', {email: 'race@example.net'}), otherInstance.request('/api/v1/auth/email/request', 'POST', {email: 'race@example.net'})]);
  assert.deepEqual(concurrent.map(result => result.status).sort(), [202, 429]);
  assert.equal(captured.emails.filter(body => body.to[0] === 'race@example.net').length, 1);
});

test('resend invalidates earlier browser challenge and successful OTP cannot replay concurrently', async t => {
  const captured = fixture(t), db = new LocalD1(), client = new Client(envFor(db));
  const first = await client.requestCode(), firstCode = codeFrom(captured);
  db.sqlite.prepare('UPDATE rate_limits SET expires_at=0 WHERE key LIKE ?').run('email-cooldown:%');
  const second = await client.requestCode(), secondCode = codeFrom(captured);
  assert.equal((await client.verify(first, firstCode)).status, 400);
  const outcomes = await Promise.all([client.verify(second, secondCode), client.verify(second, secondCode)]);
  assert.deepEqual(outcomes.map(result => result.status).sort(), [200, 400]);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM app_sessions').get().n, 1);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
});

for (const provider of ['google', 'telegram']) test(`${provider} completes signed OIDC code+PKCE flow and only its immutable subject selects identity`, async t => {
  const captured = fixture(t), db = new LocalD1(), client = new Client(envFor(db));
  await client.session();
  const begun = await start(client, captured, provider, '/app?tab=pages');
  const stored = db.sqlite.prepare('SELECT * FROM auth_oauth_transactions').get();
  assert.notEqual(stored.state_hash, begun.state); assert.notEqual(stored.nonce, stored.verifier); assert.ok(stored.verifier.includes('.'));
  const result = await callback(client, begun);
  assert.equal(result.headers.get('location'), '/app?tab=pages');
  assert.equal((await client.session()).provider, provider); assert.equal((await client.session()).is_staff, false);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM auth_oauth_transactions').get().n, 0);
  const tokenRequest = captured.tokens[0];
  if (provider === 'telegram') assert.match(tokenRequest.headers.get('authorization'), /^Basic /);
  else assert.equal(tokenRequest.body.get('client_secret'), client.env.GOOGLE_CLIENT_SECRET);
  const org = await client.organization();
  const page = await client.request('/api/v1/pages', 'POST', {organization: org.id, title: 'Тест OIDC', blocks: []});
  assert.equal(page.status, 201);
  const identity = db.sqlite.prepare('SELECT * FROM auth_identities').get();
  if (provider === 'telegram') assert.match(identity.email, /^telegram\+[a-z0-9_-]+@identity\.deo-tap\.invalid$/);
  assert.equal(identity.subject, `${provider}-subject-one`);
  const second = new Client(client.env); await second.session();
  const repeated = await start(second, captured, provider); await callback(second, repeated);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
  assert.equal((await (await second.request('/api/v1/organizations')).json())[0].id, org.id);
});

test('both signed Google issuer spellings use the same canonical identity and existing memberships', async t => {
  const captured = fixture(t), db = new LocalD1(), client = new Client(envFor(db));
  await client.session();
  assert.equal((await callback(client, await start(client, captured))).headers.get('location'), '/app');
  const original = db.sqlite.prepare('SELECT user_id,issuer FROM auth_identities').get(), org = await client.organization();
  assert.equal(original.issuer, 'https://accounts.google.com');
  await client.request('/api/v1/auth/logout', 'POST', {});
  const alternate = await start(client, captured); captured.overrides.iss = 'accounts.google.com';
  const result = await callback(client, alternate, '&iss=accounts.google.com');
  assert.equal(result.headers.get('location'), '/app');
  assert.equal((await client.session()).provider, 'google');
  assert.deepEqual(db.sqlite.prepare('SELECT user_id,issuer FROM auth_identities').get(), original);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
  assert.equal((await (await client.request('/api/v1/organizations')).json())[0].id, org.id);
});

test('Google alternate issuer keeps signature, audience, nonce and exact-issuer checks mandatory', async t => {
  const captured = fixture(t), db = new LocalD1(), client = new Client(envFor(db));
  t.mock.method(console, 'warn', () => {});
  for (const overrides of [{iss: 'accounts.google.com', nonce: 'incorrect'}, {iss: 'accounts.google.com', aud: 'foreign-client'}, {iss: 'https://accounts.google.com.evil.example'}, {iss: 'http://accounts.google.com'}, {iss: 'https://accounts.google.com/'}]) {
    const begun = await start(client, captured); captured.overrides = overrides;
    assertError(await callback(client, begun), 'authentication_failed');
  }
  const begun = await start(client, captured); captured.overrides = {iss: 'accounts.google.com'}; captured.signBad = true;
  assertError(await callback(client, begun), 'authentication_failed');
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM app_sessions').get().n, 0);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
});

test('OAuth and Resend diagnostics expose only fixed stages, machine codes, claim names and numeric status', async t => {
  const captured = fixture(t), db = new LocalD1(), client = new Client(envFor(db));
  const logger = t.mock.method(console, 'warn', () => {});
  const sensitive = 'private-email@example.net private-token private-code private-secret https://private.example/callback';
  captured.tokenResponse = {status: 400, body: {error: 'invalid_grant', error_description: sensitive}};
  assertError(await callback(client, await start(client, captured)), 'authentication_failed');
  assert.deepEqual(logger.mock.calls.at(-1).arguments, ['deo_auth_failure', {provider: 'google', stage: 'token_validation', code: 'invalid_grant', status: 400}]);
  captured.tokenResponse = {status: 400, body: {error: sensitive, error_description: sensitive}};
  assertError(await callback(client, await start(client, captured)), 'authentication_failed');
  assert.equal(logger.mock.calls.at(-1).arguments[1].code, 'OAUTH_RESPONSE_BODY_ERROR');
  captured.tokenResponse = null;
  const begun = await start(client, captured); captured.overrides = {nonce: sensitive};
  assertError(await callback(client, begun), 'authentication_failed');
  assert.deepEqual(logger.mock.calls.at(-1).arguments, ['deo_auth_failure', {provider: 'google', stage: 'token_validation', code: 'OAUTH_JWT_CLAIM_COMPARISON_FAILED', claim: 'nonce', status: 200}]);
  captured.overrides = {};
  await client.session();
  captured.mailResponse = {status: 403, body: {name: 'validation_error', message: sensitive, email: sensitive, id: sensitive}};
  assert.equal((await client.request('/api/v1/auth/email/request', 'POST', {email: 'private-email@example.net'})).status, 503);
  assert.deepEqual(logger.mock.calls.at(-1).arguments, ['deo_auth_failure', {provider: 'email', stage: 'resend_response', code: 'validation_error', status: 403}]);
  captured.mailResponse = {status: 422, body: {name: sensitive, message: sensitive}};
  assert.equal((await client.request('/api/v1/auth/email/request', 'POST', {email: 'other@example.net'})).status, 503);
  assert.equal(logger.mock.calls.at(-1).arguments[1].code, 'AUTH_PROVIDER_REJECTED');
  const serialized = JSON.stringify(logger.mock.calls.map(call => call.arguments));
  for (const secret of sensitive.split(' ')) assert.ok(!serialized.includes(secret));
  for (const call of logger.mock.calls) assert.ok(Object.keys(call.arguments[1]).every(key => ['provider', 'stage', 'code', 'claim', 'status'].includes(key)));
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM auth_email_challenges').get().n, 0);
});

test('shared transport failures classify TypeError, timeout and missing timeout runtime without leaking errors', async t => {
  const captured = fixture(t), db = new LocalD1(), client = new Client(envFor(db));
  const logger = t.mock.method(console, 'warn', () => {});
  const sensitive = 'secret bearer@example.net https://secret.example/token';
  for (const [kind, code] of [['TypeError', 'AUTH_NETWORK_TYPE_ERROR'], ['TimeoutError', 'AUTH_NETWORK_TIMEOUT']]) {
    const begun = await start(client, captured), error = new Error(sensitive); error.name = kind; captured.networkFailure = error;
    assertError(await callback(client, begun), 'authentication_failed');
    assert.deepEqual(logger.mock.calls.at(-1).arguments, ['deo_auth_failure', {provider: 'google', stage: 'token_exchange', code}]);
    await client.session();
    assert.equal((await client.request('/api/v1/auth/email/request', 'POST', {email: `${kind.toLowerCase()}@example.net`})).status, 503);
    assert.deepEqual(logger.mock.calls.at(-1).arguments, ['deo_auth_failure', {provider: 'email', stage: 'resend_request', code}]);
    captured.networkFailure = null;
  }
  const timeout = t.mock.method(AbortSignal, 'timeout', () => { throw new TypeError(sensitive); });
  assert.equal((await client.request('/api/v1/auth/email/request', 'POST', {email: 'runtime@example.net'})).status, 503);
  assert.deepEqual(logger.mock.calls.at(-1).arguments, ['deo_auth_failure', {provider: 'email', stage: 'resend_request', code: 'AUTH_RUNTIME_UNAVAILABLE'}]);
  timeout.mock.restore();
  assert.ok(!JSON.stringify(logger.mock.calls.map(call => call.arguments)).includes(sensitive));
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM app_sessions').get().n, 0);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM auth_email_challenges').get().n, 0);
});

test('manual redirect policy rejects every tested 3xx at token, JWKS and Resend without forwarding credentials', async t => {
  const captured = fixture(t), db = new LocalD1(), client = new Client(envFor(db));
  const logger = t.mock.method(console, 'warn', () => {});
  for (const endpoint of ['https://oauth2.googleapis.com/token', 'https://www.googleapis.com/oauth2/v3/certs', 'https://api.resend.com/emails']) {
    for (const status of [300, 301, 302, 303, 304, 307, 308, 399]) {
      captured.redirectAt = {url: endpoint, status};
      const previousRequests = captured.requests.length;
      if (endpoint === 'https://api.resend.com/emails') {
        await client.session();
        const result = await client.request('/api/v1/auth/email/request', 'POST', {email: `redirect-${status}@example.net`});
        assert.equal(result.status, 503);
        assert.deepEqual(captured.requests.slice(previousRequests), [endpoint]);
      } else {
        assertError(await callback(client, await start(client, captured)), 'authentication_failed');
        assert.deepEqual(captured.requests.slice(previousRequests), endpoint.includes('/certs') ? ['https://oauth2.googleapis.com/token', endpoint] : [endpoint]);
      }
      const entry = logger.mock.calls.at(-1).arguments[1];
      assert.equal(entry.code, 'AUTH_REDIRECT_REJECTED'); assert.equal(entry.status, status);
      assert.equal(client.cookies.has('__Host-deo_session'), false);
    }
  }
  assert.ok(!captured.requests.some(url => url.includes('foreign.example')));
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM auth_email_challenges').get().n, 0);
  assert.ok(!JSON.stringify(logger.mock.calls.map(call => call.arguments)).includes('credential-sink'));
});

test('OAuth state is browser bound, expires, is single use, and rejects duplicate parameters and redirect injection', async t => {
  const captured = fixture(t), db = new LocalD1(), env = envFor(db), client = new Client(env), attacker = new Client(env, '203.0.113.7');
  let begun = await start(client, captured);
  assertError(await callback(attacker, begun), 'invalid_state');
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM auth_oauth_transactions').get().n, 1);
  const browser = client.cookies.get('__Host-deo_oauth');
  assertError(await callback(client, begun, '&code=second-code'), 'invalid_state');
  client.cookies.set('__Host-deo_oauth', browser);
  assert.equal((await callback(client, begun)).headers.get('location'), '/app');
  client.cookies.set('__Host-deo_oauth', browser);
  assertError(await callback(client, begun), 'invalid_state');
  begun = await start(client, captured); db.sqlite.prepare('UPDATE auth_oauth_transactions SET expires_at=0').run();
  assertError(await callback(client, begun), 'invalid_state');
  for (const path of ['https://evil.example/app', '//evil.example/app', '/other', '/app\\evil']) assert.equal((await client.request(`/api/v1/auth/google/start?return_to=${encodeURIComponent(path)}`)).status, 400);
});

test('OAuth rejects bad signatures, audience, nonce, unverified email and expired tokens without exposing provider messages', async t => {
  const captured = fixture(t), db = new LocalD1(), client = new Client(envFor(db));
  for (const overrides of [{nonce: 'wrong'}, {aud: 'different-client'}, {iss: 'https://evil.example'}, {email_verified: false}, {exp: Math.floor(Date.now()/1000)-60}, {sub: ''}]) {
    const begun = await start(client, captured); captured.overrides = overrides;
    assertError(await callback(client, begun), 'authentication_failed');
    assert.equal(client.cookies.has('__Host-deo_session'), false);
  }
  captured.overrides = {}; captured.signBad = true;
  const badSignature = await start(client, captured);
  assertError(await callback(client, badSignature), 'authentication_failed');
  captured.signBad = false;
  const declined = await start(client, captured);
  const failure = await client.request(`/api/v1/auth/google/callback?state=${declined.state}&error=access_denied&error_description=private-provider-message`);
  assertError(failure, 'cancelled');
  assert.doesNotMatch(failure.headers.get('location'), /private|token|code=/);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
});

test('matching email never merges ChatGPT, email and Google accounts or grants staff; dispatch has priority', async t => {
  const captured = fixture(t, {email: 'salievyt@gmail.com'}), db = new LocalD1(), env = envFor(db), dispatch = new Client(env);
  const dispatchHeaders = {'oai-authenticated-user-id': 'existing-site-owner', 'oai-authenticated-user-email': 'salievyt@gmail.com'};
  assert.equal((await (await dispatch.request('/api/v1/auth/session', 'GET', undefined, dispatchHeaders)).json()).is_staff, true);
  const orgResponse = await dispatch.request('/api/v1/organizations', 'POST', {name: 'Старый кабинет'}, dispatchHeaders);
  assert.equal(orgResponse.status, 201);
  const org = await orgResponse.json();
  const google = new Client(env); await google.session();
  await callback(google, await start(google, captured));
  assert.equal((await google.session()).is_staff, false);
  assert.deepEqual(await (await google.request('/api/v1/organizations')).json(), []);
  const email = new Client(env), challenge = await email.requestCode('salievyt@gmail.com');
  assert.equal((await email.verify(challenge, codeFrom(captured))).status, 200);
  assert.equal((await email.session()).is_staff, false);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM users WHERE email=?').get('salievyt@gmail.com').n, 3);
  assert.equal((await dispatch.request(`/api/v1/organizations/${org.id}/members`, 'POST', {email: 'salievyt@gmail.com', role: 'admin'}, dispatchHeaders)).status, 409);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM memberships WHERE organization_id=?').get(org.id).n, 1);
  const priority = await (await google.request('/api/v1/auth/session', 'GET', undefined, dispatchHeaders)).json();
  assert.equal(priority.auth_mode, 'chatgpt'); assert.equal(priority.is_staff, true);
  assert.equal((await google.request('/api/v1/auth/email/request', 'POST', {email: 'new@example.net'}, dispatchHeaders)).status, 409);
  assert.equal((await google.request('/api/v1/auth/google/start', 'GET', undefined, dispatchHeaders)).status, 409);
});

test('malformed app cookies, incomplete config and unsupported methods cannot disrupt Sites or public routes', async () => {
  const db = new LocalD1(), env = envFor(db), client = new Client(env);
  client.cookies.set('__Host-deo_session', 'malformed-cookie');
  assert.equal((await client.session()).authenticated, false);
  const headers = {'oai-authenticated-user-id': 'trusted-existing', 'oai-authenticated-user-email': 'trusted@example.net'};
  assert.equal((await (await client.request('/api/v1/auth/session', 'GET', undefined, headers)).json()).authenticated, true);
  client.env = {DB: db, AUTH_ORIGIN: ORIGIN, AUTH_SECRET: 'too-short'};
  assert.equal((await client.session()).authenticated, false);
  assert.equal((await (await client.request('/api/v1/auth/session', 'GET', undefined, headers)).json()).authenticated, true);
  client.env = {AUTH_ORIGIN: ORIGIN, AUTH_SECRET: env.AUTH_SECRET};
  assert.equal((await client.request('/healthz')).status, 200);
  assert.equal(await handleApi(new Request(`${ORIGIN}/`), client.env), null);
  client.env = env;
  assert.equal((await client.request('/api/v1/auth/providers', 'DELETE')).status, 405);
  assert.equal((await client.request('/api/v1/auth/email/verify', 'GET')).status, 405);
  assert.equal((await client.request('/api/v1/auth/google/callback', 'POST', {})).status, 405);
});

test('app sessions are expiry checked and cannot cross tenant boundaries or spoof identity in form/header', async t => {
  const captured = fixture(t), db = new LocalD1(), env = envFor(db), one = new Client(env), two = new Client(env);
  for (const [client, address] of [[one, 'one@example.net'], [two, 'two@example.net']]) { const challenge = await client.requestCode(address); assert.equal((await client.verify(challenge, codeFrom(captured))).status, 200); }
  const org = await one.organization('Первый кабинет');
  assert.equal((await two.request(`/api/v1/organizations/${org.id}`, 'GET', undefined, {'X-User-ID': db.sqlite.prepare('SELECT user_id FROM memberships WHERE organization_id=?').get(org.id).user_id})).status, 404);
  assert.deepEqual(await (await two.request('/api/v1/organizations')).json(), []);
  assert.equal((await two.request('/api/v1/pages', 'POST', {organization: org.id, title: 'Подмена', user_id: 'existing-site-owner'})).status, 404);
  db.sqlite.prepare('UPDATE app_sessions SET expires_at=0').run();
  assert.equal((await one.session()).authenticated, false); assert.equal((await two.request('/api/v1/organizations')).status, 401);
  const anonymous = new Client(env); await anonymous.session();
  assert.equal((await anonymous.request('/api/v1/auth/login', 'POST', {email: 'salievyt@gmail.com', provider: 'google', user_id: 'existing-site-owner'})).status, 409);
});

test('verified owner email and Google logins expose system admin, while profile spoofing and Telegram cannot', async t => {
  const captured=fixture(t,{email:'salievyt@gmail.com'}),db=new LocalD1(),env=envFor(db);
  const email=new Client(env),challenge=await email.requestCode('salievyt@gmail.com');
  const login=await email.verify(challenge,codeFrom(captured));
  assert.equal((await login.json()).is_system_admin,true);
  assert.equal((await email.session()).is_system_admin,true);
  assert.equal((await email.request('/api/v1/admin/overview')).status,200);
  const google=new Client(env);await google.session();await callback(google,await start(google,captured));
  assert.equal((await google.session()).is_system_admin,true);
  assert.equal((await google.request('/api/v1/admin/users')).status,200);
  const telegram=new Client(env);await telegram.session();await callback(telegram,await start(telegram,captured,'telegram'));
  const telegramId=db.sqlite.prepare("SELECT user_id FROM auth_identities WHERE provider='telegram'").get().user_id;
  db.sqlite.prepare('UPDATE users SET email=? WHERE id=?').run('salievyt@gmail.com',telegramId);
  assert.equal((await telegram.session()).is_system_admin,undefined);
  assert.equal((await telegram.request('/api/v1/admin/overview')).status,403);
  const ordinary=new Client(env),other=await ordinary.requestCode('other@example.net');await ordinary.verify(other,codeFrom(captured));
  const ordinaryId=db.sqlite.prepare("SELECT user_id FROM auth_identities WHERE email='other@example.net'").get().user_id;
  db.sqlite.prepare('UPDATE users SET email=? WHERE id=?').run('salievyt@gmail.com',ordinaryId);
  assert.equal((await ordinary.session()).is_system_admin,undefined);
  assert.equal((await ordinary.request('/api/v1/admin/users')).status,403);
});
