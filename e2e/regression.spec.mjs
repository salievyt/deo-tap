// Existing product surfaces keep working next to the venue module.
import { test, expect } from '@playwright/test';
import { login, api, uid } from './helpers.mjs';

test('cabinet, pages, menus, public pages, subscription, landing and privacy', async ({ page, request }) => {
  for (const path of ['/', '/privacy', '/wiki']) expect((await request.get(path)).status()).toBe(200);
  const o = uid('owner'); await login(page, o, `${o}@example.net`, '/app');
  await expect(page.getByRole('button', { name: 'Создать организацию' }).first()).toBeVisible();
  const org = (await api(page, 'organizations', 'POST', { name: uid('Регресс'), business_type: 'cafe', modules: ['menu', 'page'] })).data;
  const p = (await api(page, 'pages', 'POST', { organization: org.id, title: 'Страница', blocks: [{ kind: 'link', title: 'Сайт', value: 'https://example.net' }] })).data;
  const m = (await api(page, 'menus', 'POST', { organization: org.id, title: 'Меню', categories: [{ title: 'Кофе', items: [{ title: 'Капучино', price: '180', image_url: '', available: true }] }] })).data;
  expect((await api(page, `pages/${p.id}/publish`, 'POST', {})).status).toBe(200);
  expect((await api(page, `menus/${m.id}/publish`, 'POST', {})).status).toBe(200);
  await page.goto('/app');
  await expect(page.getByRole('navigation', { name: 'Кабинет' }).getByRole('button', { name: 'Организации', exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'Кабинет' }).getByRole('button', { name: 'Организации', exact: true }).click();
  await expect(page.locator('.organization-cell').filter({ hasText: org.name })).toBeVisible();
  await page.getByRole('navigation', { name: 'Кабинет' }).getByRole('button', { name: 'Подписка', exact: true }).click();
  await expect(page.getByRole('heading').filter({ hasText: /Подписка|тариф/i }).first()).toBeVisible();
  await page.getByRole('navigation', { name: 'Кабинет' }).getByRole('button', { name: 'Меню', exact: true }).click();
  await expect(page.getByText('Меню', { exact: true }).first()).toBeVisible();
  const menuPage = await page.context().newPage();
  await menuPage.goto(`/m/${m.slug}`);
  await expect(menuPage.getByText('Капучино')).toBeVisible();
  await menuPage.goto(`/p/${p.slug}`);
  await expect(menuPage.getByRole('heading', { name: 'Страница' })).toBeVisible();
});
