# E2E, доступность и нагрузка (только локально)

Все наборы работают с `scripts/dev-server.mjs` и новой SQLite-базой. Production не затрагивается. Данные вымышленные (`@example.net`). В `npm run ci` эти проверки не входят, потому что Vercel-сборка не скачивает браузеры.

```sh
# 1. Клиент без tsc, в отдельный каталог
(cd client && npx vite build --outDir /tmp/deo-e2e-dist --emptyOutDir)
# 2. Все наборы: flow, resilience, regression, a11y
DEO_DEV_STATIC=/tmp/deo-e2e-dist npm run e2e
# 3. Нагрузка: отдельный dev-сервер, затем скрипт
node scripts/dev-server.mjs /tmp/deo-load.sqlite --port 8790 &
node e2e/load.mjs http://127.0.0.1:8790 60 30 50   # секунды, панели, гости
```

Браузер Chromium ревизии 1254 соответствует `@playwright/test@1.65.0`. Если браузера нет, установите его командой `npx playwright install chromium`.

Скриншоты и результаты axe сохраняются в `E2E_SHOTS` (по умолчанию scratchpad).

Нагрузочный скрипт измеряет только локальную SQLite без моста Sites. Реальная задержка Vercel → мост → D1 здесь не учитывается.
