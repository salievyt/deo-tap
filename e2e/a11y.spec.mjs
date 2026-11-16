// axe WCAG 2 A/AA on the new surfaces with real data, plus a keyboard check.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { writeFileSync } from 'node:fs';
import { login, api, uid, seedVenue, invite, acceptInvite, shots } from './helpers.mjs';

const results = {};
async function audit(page, name) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  results[name] = r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, help: v.help, targets: v.nodes.slice(0, 3).map((n) => n.target.join(' ')), summary: v.nodes[0]?.failureSummary }));
  return r.violations;
}
test('axe on guest, staff, venue tabs, invite and wiki', async ({ browser }) => {
  const ownerCtx = await browser.newContext(), wCtx = await browser.newContext(), gCtx = await browser.newContext();
  const owner = await ownerCtx.newPage(), w = await wCtx.newPage(), g = await gCtx.newPage();
  const o = uid('owner'); await login(owner, o, `${o}@example.net`, '/app');
  const { org, zone, setup } = await seedVenue(owner);
  const pendingToken = await invite(owner, org.id, zone, 'Второй');
  const token = await invite(owner, org.id, zone);
  const wid = uid('w'); await login(w, wid, `${wid}@example.net`, `/invite/${pendingToken}`);
  await expect(w.getByRole('button', { name: 'Принять приглашение' })).toBeVisible();
  await audit(w, 'invite');
  await acceptInvite(w, token);
  await w.goto(`/staff?org=${org.id}`);
  await w.getByRole('button', { name: 'Начать смену' }).click();
  await g.goto(new URL(setup.tables[0].guest_url).pathname);
  await expect(g.getByText('Ожидаем официанта')).toBeVisible();
  // Keyboard: Tab to «Позвать официанта», Enter sends the call.
  let reached = false;
  for (let i = 0; i < 25 && !reached; i++) {
    await g.keyboard.press('Tab');
    reached = await g.evaluate(() => document.activeElement?.textContent?.includes('Позвать официанта') ?? false);
  }
  expect(reached, 'Tab reaches «Позвать официанта»').toBe(true);
  await g.keyboard.press('Enter');
  await expect(g.getByText('Отправлен', { exact: true })).toBeVisible();
  await audit(g, 'guest-service');
  await g.getByRole('navigation', { name: 'Разделы' }).getByRole('button', { name: 'Меню', exact: true }).click();
  await audit(g, 'guest-menu');
  await g.getByRole('navigation', { name: 'Разделы' }).getByRole('button', { name: 'Счёт', exact: true }).click();
  await audit(g, 'guest-bill');
  await w.getByRole('button', { name: 'Список' }).click();
  await expect(w.getByRole('region', { name: 'Новые вызовы' }).getByText(/Стол 1/)).toBeVisible({ timeout: 20_000 });
  await audit(w, 'staff-list');
  await w.getByRole('button', { name: 'Схема зала' }).click();
  await audit(w, 'staff-map');
  await w.getByRole('region', { name: 'Новые вызовы' }).count();
  await w.getByRole('button', { name: 'Список' }).click();
  await w.getByRole('region', { name: 'Новые столы' }).getByRole('button', { name: 'Взять стол' }).click();
  await w.getByRole('region', { name: 'Мои столы' }).getByRole('button', { name: /Стол 1/ }).first().click();
  await expect(w.getByRole('button', { name: 'Добавить из меню' })).toBeVisible();
  await audit(w, 'staff-visit-sheet');
  await owner.goto('/app/venue');
  for (const tab of ['Обзор', 'Зоны и столы', 'Сотрудники', 'Обращения', 'Меню', 'История', 'Аналитика']) {
    await owner.getByRole('tab', { name: tab }).click();
    await owner.waitForTimeout(700);
    await audit(owner, `venue-${tab}`);
  }
  await owner.goto('/wiki');
  await owner.waitForTimeout(500);
  await audit(owner, 'wiki');
  writeFileSync(`${shots}/axe-results.json`, JSON.stringify(results, null, 2));
  const total = Object.values(results).reduce((s, v) => s + v.length, 0);
  console.log('AXE', JSON.stringify(Object.fromEntries(Object.entries(results).map(([k, v]) => [k, v.map((x) => `${x.id}(${x.nodes})`)]))));
  expect(total, JSON.stringify(results, null, 1)).toBe(0);
  await Promise.all([ownerCtx, wCtx, gCtx].map((c) => c.close()));
});
