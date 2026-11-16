// Full owner → waiter → guest cycle through the real UI on the local dev server.
import { test, expect, devices } from '@playwright/test';
import { login, api, uid, shots, noHorizontalOverflow } from './helpers.mjs';

const som = (text) => new RegExp(text.replace(/ /g, '\\s'));

for (const mobile of [false, true]) {
  test(`full service cycle${mobile ? ' (iPhone 13)' : ''}`, async ({ browser }) => {
    const iphone = mobile ? (({ defaultBrowserType, ...d }) => d)(devices['iPhone 13']) : {};
    const ownerCtx = await browser.newContext();
    const waiterCtx = await browser.newContext(iphone);
    const guestCtx = await browser.newContext(iphone);
    const owner = await ownerCtx.newPage(), waiter = await waiterCtx.newPage(), guest = await guestCtx.newPage();
    const tag = mobile ? 'm' : 'd';
    const ownerId = uid('owner'), waiterId = uid('waiter');

    // Owner: sign in, create the organization through the cabinet UI.
    await login(owner, ownerId, `${ownerId}@example.net`, '/app');
    await owner.getByRole('button', { name: 'Создать организацию' }).first().click();
    const orgName = uid('Кафе Тест');
    await owner.getByLabel('Название организации').fill(orgName);
    await owner.getByRole('button', { name: 'Создать и продолжить' }).click();
    await expect(owner.getByText('Организация создана.')).toBeVisible();
    const org = (await api(owner, 'organizations')).data.find((o) => o.name === orgName);
    // Menu content is created through the existing API (the menu editor is covered by its own tests).
    const menu = (await api(owner, 'menus', 'POST', { organization: org.id, title: 'Меню', categories: [{ title: 'Горячее', items: [{ title: 'Плов', price: '333.67', image_url: '', available: true }] }] })).data;
    expect((await api(owner, `menus/${menu.id}/publish`, 'POST', {})).status).toBe(200);

    // Venue: zone, tables, menu, invitation.
    await owner.goto('/app/venue');
    await owner.getByRole('tab', { name: 'Зоны и столы' }).click();
    await owner.getByLabel('Новая зона').fill('Зал');
    await owner.getByRole('button', { name: 'Добавить зону' }).click();
    await owner.getByLabel('Добавить столы').fill('Стол 1-3');
    await owner.getByRole('button', { name: /Добавить \(3\)/ }).click();
    await expect(owner.getByText('Стол 3', { exact: true })).toBeVisible();
    await owner.screenshot({ path: `${shots}/${tag}-venue-tables.png`, fullPage: true });
    await owner.getByRole('tab', { name: 'Меню' }).click();
    await owner.getByLabel('Привязанное меню').selectOption({ label: 'Меню' });
    await owner.getByRole('button', { name: 'Сохранить' }).click();
    await expect(owner.getByText('Меню привязано к заведению.')).toBeVisible();
    await owner.getByRole('tab', { name: 'Сотрудники' }).click();
    await owner.getByRole('button', { name: 'Пригласить сотрудника' }).first().click();
    await owner.getByLabel('Имя для гостей и коллег (необязательно)').fill('Айбек');
    await owner.getByRole('checkbox', { name: 'Зал' }).check();
    await owner.getByRole('button', { name: 'Создать приглашение' }).click();
    const link = (await owner.locator('.venue-link-box').innerText()).trim();
    expect(link).toMatch(/\/invite\/[A-Za-z0-9_-]{43}$/);
    await owner.getByRole('dialog', { name: 'Пригласить сотрудника' }).getByRole('button', { name: 'Закрыть' }).first().click();
    await expect(owner.getByRole('dialog', { name: 'Пригласить сотрудника' })).toHaveCount(0);
    const setup = (await api(owner, `venue/${org.id}/setup`)).data;
    const table1 = setup.tables.find((t) => t.name === 'Стол 1');
    const guestPath = new URL(table1.guest_url).pathname;

    // Waiter: account, accept invitation, start shift.
    await login(waiter, waiterId, `${waiterId}@example.net`, new URL(link).pathname);
    await waiter.getByRole('button', { name: 'Принять приглашение' }).click();
    await waiter.getByRole('link', { name: 'Открыть панель официанта' }).click();
    await waiter.getByRole('button', { name: 'Начать смену' }).click();
    await expect(waiter.getByRole('button', { name: 'Завершить смену' })).toBeVisible();
    await waiter.getByRole('button', { name: 'Список' }).click();

    // Guest scans the table QR.
    await guest.goto(guestPath);
    await expect(guest.getByText('Ожидаем официанта')).toBeVisible();
    await expect(guest.getByText(orgName)).toBeVisible();
    await guest.screenshot({ path: `${shots}/${tag}-guest-waiting.png`, fullPage: true });

    // Table appears for the waiter; claim it.
    const newTables = waiter.getByRole('region', { name: 'Новые столы' });
    await expect(newTables.getByText('Стол 1')).toBeVisible({ timeout: 20_000 });
    await waiter.screenshot({ path: `${shots}/${tag}-staff-list.png`, fullPage: true });
    await newTables.getByRole('button', { name: 'Взять стол' }).click();
    await expect(waiter.getByRole('region', { name: 'Мои столы' }).getByText('Стол 1')).toBeVisible();

    // Guest calls the waiter; one tap, one call.
    await expect(guest.getByText(/Вас обслуживает Айбек/)).toBeVisible({ timeout: 20_000 });
    await guest.getByRole('button', { name: 'Позвать официанта' }).click();
    await expect(guest.getByText('Отправлен', { exact: true })).toBeVisible();

    // Waiter accepts and completes the call.
    const calls = waiter.getByRole('region', { name: 'Новые вызовы' });
    await expect(calls.getByText(/Стол 1: Позвать официанта/)).toBeVisible({ timeout: 20_000 });
    await calls.getByRole('button', { name: 'Принять' }).click();
    await expect(guest.getByText('Принят', { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(calls.getByText(/Стол 1: Позвать официанта/)).toHaveCount(0);
    // Accepted calls are completed from the table card.
    await waiter.getByRole('region', { name: 'Мои столы' }).getByRole('button', { name: /Стол 1/ }).first().click();
    await waiter.getByRole('region', { name: 'Активные вызовы' }).getByRole('button', { name: 'Выполнено' }).click();
    await expect(guest.getByText('Выполнен', { exact: true }).first()).toBeVisible({ timeout: 20_000 });
    await waiter.getByRole('button', { name: 'Добавить из меню' }).click();
    await waiter.getByRole('button', { name: /Плов/ }).click();
    await waiter.getByRole('button', { name: 'Больше', exact: true }).click();
    await waiter.getByRole('button', { name: 'Больше', exact: true }).click();
    await waiter.getByRole('button', { name: 'Добавить в счёт' }).click();
    await expect(waiter.getByText(som('1 001,01 сом')).first()).toBeVisible();
    await waiter.screenshot({ path: `${shots}/${tag}-staff-visit.png`, fullPage: true });
    await waiter.getByRole('button', { name: 'Закрыть' }).first().click();
    await waiter.getByRole('button', { name: 'Схема зала' }).click();
    await waiter.screenshot({ path: `${shots}/${tag}-staff-map.png`, fullPage: true });
    await waiter.getByRole('button', { name: 'Список' }).click();

    // Guest sees the bill and splits it.
    await guest.getByRole('navigation', { name: 'Разделы' }).getByRole('button', { name: 'Счёт', exact: true }).click();
    await expect(guest.getByText(som('1 001,01 сом')).first()).toBeVisible({ timeout: 20_000 });
    await guest.getByRole('button', { name: 'Рассчитать' }).click();
    const shares = guest.locator('.guest-shares li');
    await expect(shares).toHaveCount(2);
    await expect(shares.nth(0)).toContainText(som('500,51 сом'));
    await expect(shares.nth(1)).toContainText(som('500,50 сом'));
    await guest.getByRole('button', { name: 'Больше гостей' }).click();
    await expect(shares).toHaveCount(3);
    for (let i = 0; i < 3; i++) await expect(shares.nth(i)).toContainText(som('333,67 сом'));
    await guest.screenshot({ path: `${shots}/${tag}-guest-bill.png`, fullPage: true });
    if (mobile) await noHorizontalOverflow(guest);
    if (mobile) await noHorizontalOverflow(waiter);

    // Waiter closes the service; the guest sees it finished.
    await waiter.getByRole('region', { name: 'Мои столы' }).getByRole('button', { name: /Стол 1/ }).first().click();
    await waiter.getByRole('button', { name: 'Завершить обслуживание' }).click();
    await expect(guest.getByText('Обслуживание завершено. Спасибо!')).toBeVisible({ timeout: 25_000 });
    // Reload keeps the finished state; it does not reopen the table.
    await guest.reload();
    await expect(guest.getByText('Обслуживание завершено. Спасибо!')).toBeVisible();

    // Owner: history and analytics.
    await owner.getByRole('tab', { name: 'История' }).click();
    await expect(owner.getByRole('cell', { name: 'Стол 1' }).first()).toBeVisible();
    await owner.getByRole('tab', { name: 'Аналитика' }).click();
    await expect(owner.getByText('Обслужено посещений')).toBeVisible();
    await owner.screenshot({ path: `${shots}/${tag}-venue-analytics.png`, fullPage: true });
    const stats = (await api(owner, `venue/${org.id}/analytics?days=1`)).data;
    expect(stats.visits.served).toBe(1);
    expect(stats.bill_total_cents).toBe(100101);
    if (mobile) {
      const ownerMobile = await (await browser.newContext(iphone)).newPage();
      await login(ownerMobile, ownerId, `${ownerId}@example.net`, '/app/venue');
      for (const tab of ['Обзор', 'Зоны и столы', 'Сотрудники', 'Обращения', 'Меню', 'История', 'Аналитика']) {
        await ownerMobile.getByRole('tab', { name: tab }).click();
        await ownerMobile.waitForTimeout(300);
        await noHorizontalOverflow(ownerMobile);
      }
      await ownerMobile.goto('/wiki');
      await noHorizontalOverflow(ownerMobile);
    }
    await Promise.all([ownerCtx.close(), waiterCtx.close(), guestCtx.close()]);
  });
}
