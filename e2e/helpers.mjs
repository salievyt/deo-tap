import { expect } from '@playwright/test';
export const shots = process.env.E2E_SHOTS || '/private/tmp/claude-501/-Users-sm1le-Desktop-DEO-TAP/9e0f62ca-1636-40ca-a870-697e0f6d22a7/scratchpad/e2e-shots';
let seq = 0;
export const uid = (p) => `${p}-${Date.now().toString(36)}-${++seq}`;
export async function login(page, user, email, next = '/app') {
  await page.goto(`/__dev/login?user=${encodeURIComponent(user)}&email=${encodeURIComponent(email)}&next=${encodeURIComponent(next)}`);
}
/** Same-origin JSON call from inside the page (real cookies, Origin and CSRF). */
export async function api(page, path, method = 'GET', body) {
  return page.evaluate(async ({ path, method, body }) => {
    if (!document.cookie.includes('csrftoken=')) await fetch('/api/v1/auth/session');
    const csrf = decodeURIComponent(document.cookie.split('; ').find((c) => c.startsWith('csrftoken='))?.split('=')[1] ?? '');
    const r = await fetch('/api/v1/' + path, { method, headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrf }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, data: await r.json().catch(() => null) };
  }, { path, method, body });
}
export async function noHorizontalOverflow(page) {
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(sw, `horizontal overflow on ${page.url()}`).toBeLessThanOrEqual(cw);
}
/** Owner org + published menu + venue zone/tables/menu via API; returns ids and guest urls. */
export async function seedVenue(page, { tables = 2, dish = { title: 'Плов', price: '333.67' } } = {}) {
  const org = (await api(page, 'organizations', 'POST', { name: uid('Кафе'), business_type: 'cafe', modules: ['menu'] })).data;
  const menu = (await api(page, 'menus', 'POST', { organization: org.id, title: 'Меню', categories: [{ title: 'Горячее', items: [{ ...dish, image_url: '', available: true }] }] })).data;
  await api(page, `menus/${menu.id}/publish`, 'POST', {});
  let setup = (await api(page, `venue/${org.id}/zones`, 'POST', { name: 'Зал' })).data;
  const zone = setup.zones[0].id;
  setup = (await api(page, `venue/${org.id}/tables`, 'POST', { zone_id: zone, names: Array.from({ length: tables }, (_, i) => `Стол ${i + 1}`) })).data;
  setup = (await api(page, `venue/${org.id}/settings`, 'PATCH', { menu_id: menu.id })).data;
  return { org, menu, zone, setup };
}
export async function invite(page, org, zone, display_name = 'Айбек') {
  const r = await api(page, `venue/${org}/invitations`, 'POST', { role: 'waiter', display_name, zone_ids: [zone] });
  return r.data.url.split('/invite/')[1];
}
export async function acceptInvite(page, token) {
  return api(page, 'venue/invitations/accept', 'POST', { token });
}
