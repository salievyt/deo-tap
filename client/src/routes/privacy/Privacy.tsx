import { ArrowLeft, ArrowUpRight, Waves } from "lucide-react";
import { businessDetails as business } from "../../shared/businessDetails";
import "./privacy.css";

export function Privacy() {
  return (
    <div className="privacy-page">
      <header className="privacy-header">
        <a className="logo" href="/" aria-label="DEO TAP — главная">
          <span className="logo-icon">
            <Waves size={23} />
          </span>
          <span>
            DEO<span className="logo-light"> TAP</span>
          </span>
        </a>
        <a href="/app">
          В кабинет <ArrowUpRight size={16} aria-hidden="true" />
        </a>
      </header>
      <main id="main" className="privacy-content">
        <a className="privacy-back" href="/">
          <ArrowLeft size={16} aria-hidden="true" /> На главную
        </a>
        <div className="privacy-heading">
          <span className="privacy-eyebrow">DEO TAP · ИНФОРМАЦИЯ О ДАННЫХ</span>
          <h1>Конфиденциальность</h1>
          <p className="privacy-date">
            Обновлено <time dateTime="2026-10-24">24 октября 2026 года</time>
          </p>
          <p>
            Здесь описано, какие данные использует опубликованный сервис DEO TAP
            для входа в кабинет, управления организацией и публикации страниц и
            меню.
          </p>
        </div>

        <section aria-labelledby="privacy-publisher">
          <h2 id="privacy-publisher">Кто отвечает за сервис</h2>
          <p>
            Сервис предоставляет {business.legalName}. По вопросам данных и
            доступа к аккаунту:{" "}
            <a href={`mailto:${business.email}`}>{business.email}</a>,{" "}
            <a href={`tel:${business.phone}`}>{business.phone}</a>.
          </p>
        </section>

        <section aria-labelledby="privacy-signin">
          <h2 id="privacy-signin">Данные при входе</h2>
          <p>
            Доступные способы показаны на странице входа. Способы с пометкой
            «Ещё не подключён» не используются для входа.
          </p>
          <ul>
            <li>
              <strong>Email:</strong> адрес, который вы укажете для получения
              одноразового кода.
            </li>
            <li>
              <strong>Google:</strong> идентификатор аккаунта у Google и
              подтверждённый email.
            </li>
            <li>
              <strong>Telegram:</strong> идентификатор аккаунта и отображаемое
              имя. Для связи с записью аккаунта используется внутренний
              технический адрес; email и телефон Telegram мы не запрашиваем.
              Разрешение на сообщения от бота не запрашивается.
            </li>
            <li>
              <strong>ChatGPT:</strong> идентификатор и email аккаунта,
              переданные сервису через механизм входа платформы Sites.
            </li>
          </ul>
          <p>
            Эти данные нужны для подтверждения входа и доступа к вашим
            организациям. Совпадение email у разных способов входа не объединяет
            аккаунты автоматически. Если у вас уже есть кабинет, используйте
            прежний способ входа.
          </p>
          <p>
            Пароли Google, Telegram и ChatGPT вводятся на стороне
            соответствующего сервиса. DEO TAP их не получает. Токены доступа и
            ID-токены Google и Telegram, а также коды авторизации не сохраняются
            в базе аккаунтов.
          </p>
        </section>

        <section aria-labelledby="privacy-content">
          <h2 id="privacy-content">Организации, страницы и меню</h2>
          <p>
            Мы храним данные, которые вы сохраняете в кабинете: сведения об
            организации, состав участников и их доступ, страницы, ссылки, меню,
            описания блюд, цены и ссылки на изображения. Они используются для
            работы кабинета и показа созданного вами содержимого.
          </p>
          <p>
            Страница или меню становятся публичными после действия
            «Опубликовать». Опубликованное содержимое доступно по ссылке без
            входа. Учитывайте это перед добавлением личных или закрытых
            сведений.
          </p>
        </section>

        <section aria-labelledby="privacy-services">
          <h2 id="privacy-services">Какие сервисы участвуют</h2>
          <p>
            Приложение размещается на Sites с инфраструктурой Cloudflare, где
            обрабатываются запросы и хранятся данные приложения. При выборе
            внешнего способа входа данные авторизации обрабатывает
            соответствующий провайдер.
          </p>
          <p>
            Если подключён вход по email и вы запросили код, адрес получателя и
            письмо с кодом передаются сервису Resend для отправки служебного
            письма. Запрос кода не подписывает вас на рассылку.
          </p>
        </section>

        <section aria-labelledby="privacy-cookies">
          <h2 id="privacy-cookies">Сессии и сроки хранения</h2>
          <p>
            Для входа и защиты запросов используются технические cookie. Сессия
            DEO TAP для входа по email, Google или Telegram действует до 14
            дней; временные проверки одноразового кода и внешнего входа — до 10
            минут. Одноразовый email-код хранится в виде защищённой проверочной
            записи, а не открытого кода. Сессией входа через ChatGPT
            дополнительно управляет платформа Sites.
          </p>
          <p>
            Данные аккаунта и организаций сохраняются для использования
            кабинета. Для запроса сведений о ваших данных, исправления или
            удаления напишите на{" "}
            <a href={`mailto:${business.email}`}>{business.email}</a>. Запрос
            рассматривается вручную; для защиты аккаунта может потребоваться
            подтверждение доступа. Удаление не происходит автоматически после
            отправки письма или выхода из кабинета.
          </p>
        </section>

        <aside
          className="privacy-contact"
          aria-label="Связаться по вопросам данных"
        >
          <h2>Вопрос о ваших данных?</h2>
          <p>
            Напишите с адреса, которым пользуетесь для входа, или укажите
            прежний способ входа. Не отправляйте пароли и одноразовые коды.
          </p>
          <a href={`mailto:${business.email}`}>
            {business.email} <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        </aside>
      </main>
      <footer className="privacy-footer">
        <span>© {new Date().getFullYear()} DEO TAP / DEO-CORE</span>
        <a href="/">На главную</a>
      </footer>
    </div>
  );
}
