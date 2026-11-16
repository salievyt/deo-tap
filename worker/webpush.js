// Web Push sender: VAPID (RFC 8292) + aes128gcm payload encryption (RFC 8291).
// WebCrypto only, so the same code runs in Node (Vercel) and in Workers.
const encoder = new TextEncoder();
export function b64urlDecode(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]*$/.test(value)) throw new TypeError('base64url');
  const padded = value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - value.length % 4) % 4);
  return Uint8Array.from(atob(padded), char => char.charCodeAt(0));
}
export function b64urlEncode(bytes) {
  let binary = '';
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
function concat(...parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}
async function hmac(key, data) {
  const imported = await crypto.subtle.importKey('raw', key, {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', imported, data));
}
/** Validates VAPID configuration; returns null when push is not configured. */
export function vapidConfig(env) {
  const publicKey = env?.VAPID_PUBLIC_KEY, privateKey = env?.VAPID_PRIVATE_KEY, subject = env?.VAPID_SUBJECT;
  try {
    if (b64urlDecode(publicKey).length !== 65 || b64urlDecode(privateKey).length !== 32) return null;
  } catch { return null; }
  if (typeof subject !== 'string' || !/^(mailto:[^\s@]+@[^\s@]+|https:\/\/\S+)$/.test(subject)) return null;
  return {publicKey, privateKey, subject};
}
// Only real browser push services may be contacted (prevents SSRF via a forged endpoint).
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^[a-z0-9-]+\.push\.services\.mozilla\.com$/, /^[a-z0-9.-]+\.notify\.windows\.com$/, /^web\.push\.apple\.com$/, /^[a-z0-9-]+\.push\.apple\.com$/];
export function pushHost(hostname) { return PUSH_HOSTS.some(pattern => pattern.test(hostname)); }
export function validSubscription(value) {
  if (!value || typeof value !== 'object') return null;
  const {endpoint, keys} = value;
  if (typeof endpoint !== 'string' || endpoint.length > 1024) return null;
  let url;
  try { url = new URL(endpoint); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') || !pushHost(url.hostname)) return null;
  try {
    if (b64urlDecode(keys?.p256dh).length !== 65 || b64urlDecode(keys?.auth).length !== 16) return null;
  } catch { return null; }
  return {endpoint: url.href, p256dh: keys.p256dh, auth: keys.auth};
}
async function vapidHeader(endpoint, vapid) {
  const pub = b64urlDecode(vapid.publicKey);
  const key = await crypto.subtle.importKey('jwk', {kty: 'EC', crv: 'P-256', d: vapid.privateKey, x: b64urlEncode(pub.slice(1, 33)), y: b64urlEncode(pub.slice(33, 65)), ext: true}, {name: 'ECDSA', namedCurve: 'P-256'}, false, ['sign']);
  const header = b64urlEncode(encoder.encode(JSON.stringify({typ: 'JWT', alg: 'ES256'})));
  const claims = b64urlEncode(encoder.encode(JSON.stringify({aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: vapid.subject})));
  const signature = await crypto.subtle.sign({name: 'ECDSA', hash: 'SHA-256'}, key, encoder.encode(`${header}.${claims}`));
  return `vapid t=${header}.${claims}.${b64urlEncode(signature)}, k=${vapid.publicKey}`;
}
/** RFC 8291 encryption; returns the complete aes128gcm request body. */
export async function encryptPayload(subscription, plaintext, {salt = crypto.getRandomValues(new Uint8Array(16)), serverKeys} = {}) {
  const uaPublic = b64urlDecode(subscription.p256dh), authSecret = b64urlDecode(subscription.auth);
  const pair = serverKeys || await crypto.subtle.generateKey({name: 'ECDH', namedCurve: 'P-256'}, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, {name: 'ECDH', namedCurve: 'P-256'}, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({name: 'ECDH', public: uaKey}, pair.privateKey, 256));
  const prkKey = await hmac(authSecret, ecdhSecret);
  const ikm = await hmac(prkKey, concat(encoder.encode('WebPush: info\0'), uaPublic, asPublic, new Uint8Array([1])));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concat(encoder.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, concat(encoder.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);
  const data = typeof plaintext === 'string' ? encoder.encode(plaintext) : plaintext;
  if (data.length > 3000) throw new RangeError('Push payload too large');
  const aes = await crypto.subtle.importKey('raw', cek, {name: 'AES-GCM'}, false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv: nonce}, aes, concat(data, new Uint8Array([2]))));
  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = asPublic.length;
  return concat(header, asPublic, cipher);
}
/**
 * Sends one push. Resolves to 'ok', 'gone' (subscription must be deleted) or
 * 'failed'. Never throws and never logs endpoints or keys.
 */
export async function sendPush(subscription, message, vapid, transport = fetch) {
  try {
    const body = await encryptPayload(subscription, JSON.stringify(message));
    const response = await transport(subscription.endpoint, {method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000), headers: {'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', 'TTL': '180', 'Urgency': 'high', 'Authorization': await vapidHeader(subscription.endpoint, vapid)}, body});
    if (response.status === 404 || response.status === 410) return 'gone';
    return response.ok ? 'ok' : 'failed';
  } catch { return 'failed'; }
}
