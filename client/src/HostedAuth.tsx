import { ArrowRight, Waves } from "lucide-react";

/** Hosted production only. The local Django application keeps its email Auth. */
export function HostedAuth() {
  return (
    <main className="auth-page" id="main">
      <a className="back" href="/">
        ← На главную
      </a>
      <section className="auth-card" aria-labelledby="hosted-auth-title">
        <a className="logo" href="/" aria-label="DEO TAP — главная">
          <span className="logo-icon">
            <Waves size={23} />
          </span>
          DEO<span className="logo-light">TAP</span>
        </a>
        <span className="eyebrow">ВАШЕ ПРОСТРАНСТВО DEO TAP</span>
        <h1 id="hosted-auth-title">
          Ваш бизнес.
          <br />
          Ваш кабинет.
        </h1>
        <p>
          Войдите через свой аккаунт ChatGPT, чтобы управлять организациями,
          страницами и меню.
        </p>
        <a
          className="button primary"
          href="/signin-with-chatgpt?return_to=/app"
          target="_top"
        >
          Войти через ChatGPT <ArrowRight size={18} />
        </a>
        <small>
          Вход откроется на странице авторизации ChatGPT. Пароль от аккаунта
          вводится там; DEO TAP его не запрашивает. После входа вы вернётесь в
          кабинет.
        </small>
        <small>
          Аккаунт нужен для управления бизнесом. Посетители открывают ваши
          опубликованные страницы и меню без регистрации и входа.
        </small>
        <div className="auth-links">
          <a className="text-link" href="/#demo">
            Посмотреть пример <ArrowRight size={16} />
          </a>
          <a className="text-link" href="/#pilot">
            Подключить с нашей помощью <ArrowRight size={16} />
          </a>
        </div>
      </section>
    </main>
  );
}
