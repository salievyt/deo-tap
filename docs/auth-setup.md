# Подключение входа в DEO TAP

Реализация поддерживает два независимых источника авторизации: штатный вход через ChatGPT и дополнительный вход приложения через email, Google или Telegram. При отсутствии серверной конфигурации дополнительные способы отключены. Кнопка не означает, что провайдер уже подключён. Локальный Django сохраняет свою существующую регистрацию по паролю; его база и сессии не переносятся в D1.

## Серверная конфигурация

Все значения ниже задаются только как runtime secrets/environment на сервере Sites. Не помещать их в `VITE_*`, исходники, клиентский JavaScript, скриншоты, журнал команд или сообщения. Публичными являются origin, идентификатор OAuth-клиента и адрес callback; секреты остаются на сервере.

Общие параметры для каждого нового способа:

| Параметр | Значение |
| --- | --- |
| `AUTH_ORIGIN` | `https://tap.deo-core.codes` — строго origin без завершающего `/` |
| `AUTH_SECRET` | Не менее 32 криптографически случайных байт, в base64url без `=` (43 символа) либо hex (64 символа) |
| `DB` | Существующая D1-привязка из manifest `d1: "DB"` |

Миграции `drizzle/0000_exotic_nitro.sql` и новая `drizzle/0001_shallow_taskmaster.sql` применяются стандартным процессом подготовки Sites. Не создавать таблицы при обработке HTTP и не редактировать историю уже применённых миграций. Новая миграция добавляет только `auth_identities`, `app_sessions`, `auth_email_challenges`, `auth_oauth_transactions` и их индексы. Старые пользователи, организации, роли, страницы, меню и служебный канал сохраняются.

Новые способы включаются только на `AUTH_ORIGIN`. На исходном домене Sites и preview-доменах они отключены, если origin отличается. `AUTH_ORIGIN` является частью идентичности email-аккаунта; смену домена необходимо сопровождать отдельной миграцией идентичностей. Не менять его произвольно.

### Email через Resend

1. Создать рабочую учётную запись Resend, добавить домен отправки и завершить его подтверждение DNS (SPF/DKIM) по инструкции сервиса.
2. Получить серверный API key с разрешением отправки писем. Указать runtime `RESEND_API_KEY`.
3. Указать runtime `MAIL_FROM`, например `DEO TAP <login@tap.deo-core.codes>`, только если этот отправитель разрешён и домен подтверждён в Resend.
4. Проверить реальную доставку на контрольный адрес, в том числе папку спама, и полный ввод кода в том же браузере. До такой проверки не заявлять, что вход через email работает публично.

Тестовый sender Resend и фиктивные домены не включают email. SMTP и пароли от почтового ящика не используются. HTTP 202 с `challenge_id` возвращается только после успешного ответа Resend с ID письма; это подтверждает принятие сервисом, а не получение человеком. Ошибка отправки даёт 503 без создания аккаунта или действующего challenge. Не выводить код письма в журнал.

Код содержит 6 цифр, действует 10 минут, допускает до 5 попыток и связан с браузерной cookie. Повторная отправка — не чаще одного раза в 60 секунд, не более 3 отправок на email за 10 минут и 10 отправок с edge IP за 10 минут. Все ограничения хранятся в D1, в том числе атомарная минутная блокировка. Новый код для того же браузера аннулирует предыдущий. После успешной проверки код расходуется атомарно.

### Google

1. В Google Cloud настроить OAuth consent screen: название DEO TAP, реальные контакты, основной домен, опубликованные домашняя страница и политика конфиденциальности. Выбор тестового или production-доступа зависит от фактической настройки проекта; в тестовом режиме добавить контрольных пользователей.
2. Создать OAuth client типа **Web application**.
3. Указать Authorized JavaScript origin: `https://tap.deo-core.codes`.
4. Указать единственный используемый Authorized redirect URI в точности:
   `https://tap.deo-core.codes/api/v1/auth/google/callback`
5. Передать Client ID и Client Secret в runtime `GOOGLE_CLIENT_ID` и `GOOGLE_CLIENT_SECRET`. Клиентский secret нельзя помещать в браузер.
6. Проверить реальный вход, выход, повторный вход и отсутствие доступа к чужому кабинету. Проверить доступ обычного пользователя, если приложение переведено из тестового режима.

Сервер запрашивает только `openid email profile`, использует authorization code + PKCE S256 + state + nonce. Проверяются подпись RS256 по официальному JWKS, issuer, audience, срок токена, nonce и `email_verified=true`. Access/refresh tokens не сохраняются и не передаются в интерфейс.

Google допускает два точных значения issuer: `https://accounts.google.com` и `accounts.google.com`. Оба проверяются oauth4webapi и jose; другие варианты, в том числе lookalike-домены, HTTP и URL с завершающим `/`, отклоняются. В D1 оба варианта всегда сохраняются под каноническим issuer `https://accounts.google.com`, поэтому повторный вход не создаёт новый аккаунт и сохраняет memberships. Предварительное декодирование ID-token используется только для выбора из этих двух констант; сессия создаётся исключительно после проверки подписи и остальных обязательных claims.

### Telegram

Используется официальный **Telegram OIDC**, а не старый Login Widget с HMAC bot token. Нужны OIDC Client ID и Client Secret, выданные в настройках бота через BotFather для Telegram Login.

1. Создать принадлежащего DEO TAP бота и открыть настройки Telegram Login / Web Login в BotFather.
2. Зарегистрировать основной origin `https://tap.deo-core.codes` и разрешённый redirect URL в точности:
   `https://tap.deo-core.codes/api/v1/auth/telegram/callback`
3. Указать полученные OIDC значения в runtime `TELEGRAM_CLIENT_ID` и `TELEGRAM_CLIENT_SECRET`. Обычный bot token этим значениям не равен и не подходит.
4. Проверить настоящий вход Telegram, отказ пользователя и повторный вход. Приложение запрашивает только `openid profile`; разрешение писать сообщения и номер телефона не запрашиваются.

Сервер использует фиксированный issuer `https://oauth.telegram.org`, authorization endpoint `/auth`, token endpoint `/token` и официальный `/.well-known/jwks.json`. Проверки code/PKCE/state/nonce/RS256 соответствуют Google. Telegram не обязан сообщать email: для внутренней совместимости создаётся непубличный технический адрес в `identity.deo-tap.invalid`, который не является адресом доставки.

## API и сессии

| Метод | Маршрут | Результат |
| --- | --- | --- |
| GET | `/api/v1/auth/providers` | Фактические `enabled`, `kind`, `start_url` подключённых способов |
| GET | `/api/v1/auth/session` | Текущая сессия и cookie `csrftoken`, в том числе для анонимного браузера |
| POST | `/api/v1/auth/email/request` | JSON `{email}` → 202 `{challenge_id,detail,code_length:6,expires_in:600,resend_after:60}` после принятия Resend |
| POST | `/api/v1/auth/email/verify` | JSON `{challenge_id,code}` → сессия приложения |
| GET | `/api/v1/auth/google/start?return_to=%2Fapp` | Начало Google OIDC |
| GET | `/api/v1/auth/telegram/start?return_to=%2Fapp` | Начало Telegram OIDC |
| GET | `/api/v1/auth/{google\|telegram}/callback` | Callback; успешный возврат только в `/app` или вложенный путь |
| POST | `/api/v1/auth/logout` | Отзыв текущей сессии приложения и удаление её cookies |

Перед каждым POST интерфейс получает `/auth/session`, затем передаёт same-origin `Origin`, cookie `csrftoken` и заголовок `X-CSRFToken` с её значением. Это требуется также для запроса/проверки кода и выхода. Сессия приложения возвращает `auth_mode: "app"`, `provider`, `logout_url: "/api/v1/auth/logout"`. Для `auth_mode: "chatgpt"` используется обычная верхнеуровневая ссылка `logout_url` / `sign_out_url` на штатный выход Sites.

Cookie сессии: `__Host-deo_session`, `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, без `Domain`, срок 14 дней. В D1 хранится HMAC токена, не сам токен. Logout отзывает запись на сервере. Срок проверяется на каждом запросе. Ротация `AUTH_SECRET` немедленно инвалидирует прежние сессии, email challenges и OAuth transactions; идентичности и данные организаций остаются.

OAuth transactions одноразовые и действуют 10 минут. State и браузерная привязка хешируются HMAC, PKCE verifier зашифрован с помощью AES-GCM, callback атомарно расходует transaction до обмена кода. Повторяющиеся параметры callback, чужой origin, неверная browser cookie и внешний `return_to` отклоняются. Ошибки возвращаются только как `auth_error=cancelled|invalid_state|provider_unavailable|authentication_failed`; сырые ответы и токены провайдера не попадают в URL или логи.

Новые аккаунты идентифицируются по `(provider, issuer, subject)`. Совпадение email у ChatGPT, email и Google не объединяет аккаунты и не даёт роли. Всем новым аккаунтам устанавливается `is_staff=false`, включая email владельца. Доступ к старой организации остаётся у прежнего аккаунта; входить в неё нужно прежним способом. Явное связывание аккаунтов не реализовано. При нескольких аккаунтах с одинаковым email приглашение сотрудника возвращает 409 и никому не выдаёт роль.

При одновременном наличии trusted identity Sites и app cookie приоритет имеет Sites. Создание новой app-сессии при действующем входе Sites отклоняется; штатные `/signin-with-chatgpt`, `/signout-with-chatgpt`, `/callback` принадлежат Sites и не меняются. `/internal/v1/**` по-прежнему использует только сильный служебный Bearer и не принимает app cookies.

Истёкшие временные записи чистятся небольшими ограниченными пакетами при операциях входа. Отсутствие фонового трафика не делает истёкший код или сессию действующими. Основные аккаунты и идентичности продолжают храниться как данные кабинета; процедуры их удаления требуют отдельной реализации.

## Проверка перед включением

Локальные интеграционные тесты: `node --test worker/api.test.mjs worker/auth.test.mjs`. Они применяют все SQL-миграции к SQLite-адаптеру D1 и заменяют только сетевые ответы провайдеров. OIDC mock использует настоящую RSA-подпись, официальный issuer и проверку PKCE; production-код не содержит тестового режима или подменяемых endpoint URL.

После серверной конфигурации обязательна отдельная реальная проверка каждого включённого провайдера в браузере на основном домене. До настройки и реальной проверки корректный результат — отключённые дополнительные методы и доступный штатный ChatGPT.

## Безопасная диагностика ошибок провайдеров

Событие серверного журнала `deo_auth_failure` содержит исключительно поля `provider`, `stage`, `code` и, когда доступны, числовой HTTP `status` и имя `claim`. Все строковые значения выбираются из фиксированных allowlist в исходниках. В журнал не передаются Error object, message/cause целиком, email, URL, body, cookies, коды, токены, sender, provider message или credentials. Незнакомая ошибка сводится к фиксированному общему коду. Ответ клиенту остаётся прежним и не раскрывает эти внутренние сведения.

| Код / этап | Что проверять |
| --- | --- |
| `AUTH_RUNTIME_UNAVAILABLE` | Runtime не смог создать обязательный timeout signal; внешний fetch ещё не начался |
| `AUTH_NETWORK_TYPE_ERROR` | Fetch отклонён с TypeError; сырое сообщение не сохраняется |
| `AUTH_NETWORK_TIMEOUT` | Внешний запрос отменён/истёк timeout |
| `AUTH_NETWORK_FAILED` | Прочая транспортная ошибка без раскрытия её содержимого |
| `AUTH_ENDPOINT_REJECTED` | Запрошенный URL не входит в фиксированный список серверных endpoint |
| `AUTH_REDIRECT_REJECTED` | Серверный endpoint вернул 3xx; переход не выполнен, credentials не пересланы |
| `token_exchange` без `status` | Сбой при внешнем обмене кода; ответа провайдера ещё нет |
| `token_validation`, `status=400`, `invalid_grant` | Провайдер ответил и отклонил код; начать новый одноразовый flow |
| `signature` | Проверка подписанного токена / получение официального JWKS |
| `identity` или `session` | Провайдер уже проверен, сбой при работе с D1/сессией |
| `resend_request` без `status` | Отправка не получила HTTP-ответа Resend; проверить runtime/transport |
| `resend_response` со `status` | Resend ответил; `validation_error` и другие известные машинные коды сохраняются без сообщения/body |

Подтверждённая отправка с другого хоста не доказывает работоспособность fetch внутри Worker. При общем сбое Google и email сначала сопоставить фиксированные transport-коды их серверных событий. Не отключать TLS, timeout, проверку issuer/подписи или origin ради диагностики. Проверка отсутствия утечки в журнал включена в интеграционные тесты.

Cloudflare workerd принимает только `redirect: "manual"` или `"follow"`; переданный `"error"` вызывает TypeError ещё до отправки запроса. Поэтому общий transport использует `manual` и сам отклоняет любой HTTP 3xx. Это сохраняет запрет редиректов для Resend, token endpoints и JWKS, вместе с HTTPS allowlist и timeout 8 секунд. Поведение подтверждено [исходником Cloudflare workerd](https://github.com/cloudflare/workerd/blob/main/src/workerd/api/http.c%2B%2B); mock успешных сетевых сценариев также воспроизводит ограничение redirect режима, а отдельный тест проверяет отсутствие переходов на 3xx.

Первичные инструкции: [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect), [Telegram Login / OIDC](https://core.telegram.org/bots/telegram-login), [Resend Send Email API](https://resend.com/docs/api-reference/emails/send-email).
