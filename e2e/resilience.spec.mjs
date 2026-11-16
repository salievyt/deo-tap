// Concurrency, network loss, error states and session expiry.
import { test, expect } from '@playwright/test';
import { login, api, uid, seedVenue, invite, acceptInvite } from './helpers.mjs';

test('two waiters press «Взять стол» at the same time: exactly one wins', async ({ browser }) => {
  const ownerCtx = await browser.newContext(), aCtx = await browser.newContext(), bCtx = await browser.newContext(), gCtx = await browser.newContext();
  const owner = await ownerCtx.newPage(), a = await aCtx.newPage(), b = await bCtx.newPage(), g = await gCtx.newPage();
  const o = uid('owner'); await login(owner, o, `${o}@example.net`, '/app');
  const { org, zone, setup } = await seedVenue(owner);
  for (const [page, id] of [[a, uid('wa')], [b, uid('wb')]]) {
    const token = await invite(owner, org.id, zone, id);
    await login(page, id, `${id}@example.net`, '/staff');
    expect((await acceptInvite(page, token)).status).toBe(200);
    await page.goto(`/staff?org=${org.id}`);
    await page.getByRole('button', { name: 'Начать смену' }).click();
    await page.getByRole('button', { name: 'Список' }).click();
  }
  await g.goto(new URL(setup.tables[0].guest_url).pathname);
  await expect(g.getByText('Ожидаем официанта')).toBeVisible();
  for (const p of [a, b]) await expect(p.getByRole('region', { name: 'Новые столы' }).getByRole('button', { name: 'Взять стол' })).toBeVisible({ timeout: 20_000 });
  await Promise.all([a, b].map((p) => p.getByRole('region', { name: 'Новые столы' }).getByRole('button', { name: 'Взять стол' }).click()));
  await a.waitForTimeout(1500);
  const board = (await api(owner, `venue/${org.id}/board`)).data;
  expect(board.visits).toHaveLength(1);
  expect(board.visits[0].status).toBe('serving');
  const winner = board.visits[0].waiter.user_id;
  const loser = winner.startsWith('wa') ? b : a;
  await expect(loser.getByText(/Стол уже взял другой сотрудник|другой сотрудник/).first()).toBeVisible();
  await Promise.all([ownerCtx, aCtx, bCtx, gCtx].map((c) => c.close()));
});

test('network loss and recovery on guest and staff pages; reload resumes the same visit', async ({ browser }) => {
  const ownerCtx = await browser.newContext(), wCtx = await browser.newContext(), gCtx = await browser.newContext();
  const owner = await ownerCtx.newPage(), w = await wCtx.newPage(), g = await gCtx.newPage();
  const o = uid('owner'); await login(owner, o, `${o}@example.net`, '/app');
  const { org, zone, setup } = await seedVenue(owner);
  const wid = uid('w'); const token = await invite(owner, org.id, zone);
  await login(w, wid, `${wid}@example.net`, '/staff'); await acceptInvite(w, token);
  await w.goto(`/staff?org=${org.id}`);
  await w.getByRole('button', { name: 'Начать смену' }).click();
  const path = new URL(setup.tables[0].guest_url).pathname;
  await g.goto(path);
  await expect(g.getByText('Ожидаем официанта')).toBeVisible();
  const before = (await api(owner, `venue/${org.id}/board`)).data.visits.map((v) => v.id);
  await gCtx.setOffline(true); await wCtx.setOffline(true);
  await expect(g.getByText('Нет связи — повторяем…')).toBeVisible({ timeout: 40_000 });
  await expect(w.getByText('Нет связи').first()).toBeVisible({ timeout: 40_000 });
  await gCtx.setOffline(false); await wCtx.setOffline(false);
  await g.evaluate(() => window.dispatchEvent(new Event('online')));
  await w.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(g.getByText('Нет связи — повторяем…')).toHaveCount(0, { timeout: 40_000 });
  await expect(w.locator('.ds-conn[data-state="online"]')).toBeVisible({ timeout: 40_000 });
  await g.reload();
  await expect(g.getByText('Ожидаем официанта')).toBeVisible();
  const after = (await api(owner, `venue/${org.id}/board`)).data.visits.map((v) => v.id);
  expect(after).toEqual(before);
  await Promise.all([ownerCtx, wCtx, gCtx].map((c) => c.close()));
});

test('error states: unknown table, reused and invalid invitation, expired session', async ({ browser }) => {
  const ownerCtx = await browser.newContext(), wCtx = await browser.newContext(), gCtx = await browser.newContext();
  const owner = await ownerCtx.newPage(), w = await wCtx.newPage(), g = await gCtx.newPage();
  await g.goto('/g/' + 'A'.repeat(32));
  await expect(g.getByText('Стол не найден').first()).toBeVisible();
  const o = uid('owner'); await login(owner, o, `${o}@example.net`, '/app');
  const { org, zone } = await seedVenue(owner);
  const token = await invite(owner, org.id, zone);
  const wid = uid('w'); await login(w, wid, `${wid}@example.net`, `/invite/${token}`);
  await w.getByRole('button', { name: 'Принять приглашение' }).click();
  await expect(w.getByRole('heading', { name: 'Готово' })).toBeVisible();
  await w.goto(`/invite/${token}`);
  await expect(w.getByText(/уже использовано|уже принято|принято/i).first()).toBeVisible();
  await w.goto('/invite/' + 'B'.repeat(43));
  await expect(w.getByText(/не найдено/i).first()).toBeVisible();
  await wCtx.clearCookies();
  await w.goto('/staff');
  await expect(w.getByRole('button', { name: 'Войти' })).toBeVisible();
  await Promise.all([ownerCtx, wCtx, gCtx].map((c) => c.close()));
});
