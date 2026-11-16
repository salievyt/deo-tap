import test from 'node:test';
import assert from 'node:assert/strict';
import {encryptPayload, sendPush, vapidConfig, validSubscription, b64urlDecode, b64urlEncode} from './webpush.js';

const enc = new TextEncoder(), dec = new TextDecoder();
async function hmac(key, data) {
  const k = await crypto.subtle.importKey('raw', key, {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}
const cat = (...p) => { const o = new Uint8Array(p.reduce((s, x) => s + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };

// Independent receiver (user agent) side of RFC 8291: parses the aes128gcm
// header, derives the shared secret from the UA private key and decrypts.
async function receive(body, uaPrivate, uaPublic, authSecret) {
  const salt = body.slice(0, 16), rs = new DataView(body.buffer, body.byteOffset).getUint32(16), idlen = body[20];
  const asPublic = body.slice(21, 21 + idlen), cipher = body.slice(21 + idlen);
  assert.equal(rs, 4096); assert.equal(idlen, 65);
  const asKey = await crypto.subtle.importKey('raw', asPublic, {name: 'ECDH', namedCurve: 'P-256'}, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({name: 'ECDH', public: asKey}, uaPrivate, 256));
  const ikm = await hmac(await hmac(authSecret, secret), cat(enc.encode('WebPush: info\0'), uaPublic, asPublic, new Uint8Array([1])));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, cat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, cat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);
  const key = await crypto.subtle.importKey('raw', cek, {name: 'AES-GCM'}, false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt({name: 'AES-GCM', iv: nonce}, key, cipher));
  assert.equal(plain[plain.length - 1], 2, 'last-record padding delimiter');
  return dec.decode(plain.slice(0, -1));
}
async function uaSubscription() {
  const pair = await crypto.subtle.generateKey({name: 'ECDH', namedCurve: 'P-256'}, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return {pair, pub, auth, sub: {endpoint: 'https://fcm.googleapis.com/send/abc', p256dh: b64urlEncode(pub), auth: b64urlEncode(auth)}};
}
async function vapidKeys() {
  const pair = await crypto.subtle.generateKey({name: 'ECDSA', namedCurve: 'P-256'}, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  return {pair, config: {publicKey: b64urlEncode(pub), privateKey: jwk.d, subject: 'mailto:ops@example.net'}};
}

test('RFC 8291 Appendix A test vector is reproduced byte for byte', async () => {
  const asPub = b64urlDecode('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
  const privateKey = await crypto.subtle.importKey('jwk', {kty: 'EC', crv: 'P-256', d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', x: b64urlEncode(asPub.slice(1, 33)), y: b64urlEncode(asPub.slice(33)), ext: true}, {name: 'ECDH', namedCurve: 'P-256'}, true, ['deriveBits']);
  const publicKey = await crypto.subtle.importKey('raw', asPub, {name: 'ECDH', namedCurve: 'P-256'}, true, []);
  const sub = {p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg'};
  const body = await encryptPayload(sub, 'When I grow up, I want to be a watermelon', {salt: b64urlDecode('DGv6ra1nlYgDCS1FRnbzlw'), serverKeys: {privateKey, publicKey}});
  assert.equal(b64urlEncode(body), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
  // The same vector decrypts with the UA private key from the RFC.
  const uaPub = b64urlDecode(sub.p256dh);
  const uaPrivate = await crypto.subtle.importKey('jwk', {kty: 'EC', crv: 'P-256', d: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94', x: b64urlEncode(uaPub.slice(1, 33)), y: b64urlEncode(uaPub.slice(33)), ext: true}, {name: 'ECDH', namedCurve: 'P-256'}, false, ['deriveBits']);
  assert.equal(await receive(body, uaPrivate, uaPub, b64urlDecode(sub.auth)), 'When I grow up, I want to be a watermelon');
});

test('random-key payloads decrypt on the receiver side; oversize payloads are refused', async () => {
  const ua = await uaSubscription();
  const message = JSON.stringify({title: 'Стол 4: Позвать официанта', body: 'Гость ждёт вас.'});
  assert.equal(await receive(await encryptPayload(ua.sub, message), ua.pair.privateKey, ua.pub, ua.auth), message);
  await assert.rejects(encryptPayload(ua.sub, 'x'.repeat(3001)), RangeError);
});

test('sendPush: headers, VAPID JWT signature and status mapping', async () => {
  const ua = await uaSubscription(), vapid = await vapidKeys();
  let captured;
  const ok = await sendPush(ua.sub, {title: 't'}, vapid.config, async (url, init) => { captured = {url, init}; return new Response(null, {status: 201}); });
  assert.equal(ok, 'ok');
  assert.equal(captured.url, ua.sub.endpoint);
  assert.equal(captured.init.headers['Content-Encoding'], 'aes128gcm');
  assert.equal(captured.init.headers.TTL, '180');
  assert.equal(captured.init.redirect, 'error');
  const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(captured.init.headers.Authorization);
  assert.ok(match);
  assert.equal(match[4], vapid.config.publicKey);
  const claims = JSON.parse(dec.decode(b64urlDecode(match[2])));
  assert.equal(claims.aud, 'https://fcm.googleapis.com');
  assert.equal(claims.sub, 'mailto:ops@example.net');
  assert.ok(claims.exp > Date.now() / 1000 && claims.exp <= Date.now() / 1000 + 24 * 3600);
  assert.equal(JSON.parse(dec.decode(b64urlDecode(match[1]))).alg, 'ES256');
  assert.ok(await crypto.subtle.verify({name: 'ECDSA', hash: 'SHA-256'}, vapid.pair.publicKey, b64urlDecode(match[3]), enc.encode(`${match[1]}.${match[2]}`)));
  assert.equal(JSON.parse(await receive(new Uint8Array(captured.init.body), ua.pair.privateKey, ua.pub, ua.auth)).title, 't');
  assert.equal(await sendPush(ua.sub, {}, vapid.config, async () => new Response(null, {status: 410})), 'gone');
  assert.equal(await sendPush(ua.sub, {}, vapid.config, async () => new Response(null, {status: 404})), 'gone');
  assert.equal(await sendPush(ua.sub, {}, vapid.config, async () => new Response(null, {status: 500})), 'failed');
  assert.equal(await sendPush(ua.sub, {}, vapid.config, async () => { throw new TypeError('network'); }), 'failed');
});

test('VAPID config and subscription validation reject malformed input', async () => {
  const vapid = await vapidKeys();
  assert.deepEqual(vapidConfig({VAPID_PUBLIC_KEY: vapid.config.publicKey, VAPID_PRIVATE_KEY: vapid.config.privateKey, VAPID_SUBJECT: 'mailto:ops@example.net'}), vapid.config);
  assert.equal(vapidConfig({}), null);
  assert.equal(vapidConfig({VAPID_PUBLIC_KEY: 'short', VAPID_PRIVATE_KEY: vapid.config.privateKey, VAPID_SUBJECT: 'mailto:a@b.c'}), null);
  assert.equal(vapidConfig({VAPID_PUBLIC_KEY: vapid.config.publicKey, VAPID_PRIVATE_KEY: vapid.config.privateKey, VAPID_SUBJECT: 'ops'}), null);
  const ua = await uaSubscription();
  assert.ok(validSubscription({endpoint: ua.sub.endpoint, keys: {p256dh: ua.sub.p256dh, auth: ua.sub.auth}}));
  assert.equal(validSubscription({endpoint: 'http://fcm.googleapis.com/x', keys: {p256dh: ua.sub.p256dh, auth: ua.sub.auth}}), null);
  assert.equal(validSubscription({endpoint: ua.sub.endpoint, keys: {p256dh: 'AAAA', auth: ua.sub.auth}}), null);
  assert.equal(validSubscription({endpoint: 'https://user:pw@fcm.googleapis.com/x', keys: {p256dh: ua.sub.p256dh, auth: ua.sub.auth}}), null);
  assert.equal(validSubscription(null), null);
});

test('push endpoints are limited to browser push services (no SSRF)', async () => {
  const ua = await uaSubscription();
  const keys = {p256dh: ua.sub.p256dh, auth: ua.sub.auth};
  for (const endpoint of ['https://10.0.0.5/x', 'https://localhost/x', 'https://example.net/x', 'https://fcm.googleapis.com:8443/x', 'https://fcm.googleapis.com.evil.example/x'])
    assert.equal(validSubscription({endpoint, keys}), null, endpoint);
  for (const endpoint of ['https://fcm.googleapis.com/fcm/send/a', 'https://updates.push.services.mozilla.com/wpush/v2/a', 'https://web.push.apple.com/a'])
    assert.ok(validSubscription({endpoint, keys}), endpoint);
});
