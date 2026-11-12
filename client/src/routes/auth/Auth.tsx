import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  LoaderCircle,
  Mail,
  MessageCircle,
  Send,
} from "lucide-react";
import { api, ApiError, type Session } from "../../shared/api";
import {
  authCallbackMessage,
  fallbackAuthProviders,
  parseAuthProviders,
  type AuthProvider,
  type EmailChallenge,
} from "./authProviders";
import "./auth.css";
import {
  clearLoginAttempt,
  hadLoginAttempt,
  markLoginAttempt,
  SESSION_LOST_MESSAGE,
} from "./loginMarker";

type Mode = "login" | "register" | "forgot" | "resend" | "verify" | "reset";
type AuthProps = {
  onLogin?: (session: Session) => Promise<void>;
  hosted?: boolean;
  initialError?: string;
};

function ProviderIcon({ id }: { id: AuthProvider["id"] }) {
  if (id === "google")
    return (
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path
          fill="#4285F4"
          d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-1.99 3.02v2.51h3.23c1.89-1.74 2.98-4.3 2.98-7.36Z"
        />
        <path
          fill="#34A853"
          d="M12 22c2.7 0 4.96-.9 6.62-2.41l-3.23-2.51c-.9.6-2.04.96-3.39.96-2.61 0-4.82-1.76-5.61-4.12H3.05v2.59A10 10 0 0 0 12 22Z"
        />
        <path
          fill="#FBBC05"
          d="M6.39 13.92A6 6 0 0 1 6.08 12c0-.67.11-1.31.31-1.92V7.49H3.05A10 10 0 0 0 2 12c0 1.61.38 3.14 1.05 4.51l3.34-2.59Z"
        />
        <path
          fill="#EA4335"
          d="M12 5.96c1.47 0 2.79.51 3.82 1.51l2.87-2.87A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.95 5.49l3.34 2.59C7.18 7.72 9.39 5.96 12 5.96Z"
        />
      </svg>
    );
  if (id === "telegram") return <Send size={19} aria-hidden="true" />;
  if (id === "chatgpt") return <MessageCircle size={20} aria-hidden="true" />;
  return <Mail size={20} aria-hidden="true" />;
}

export function Auth({
  onLogin,
  hosted = false,
  initialError = "",
}: AuthProps) {
  const params = new URLSearchParams(location.search);
  const initialMode: Mode =
    !hosted && params.has("verify")
      ? "verify"
      : !hosted && params.has("reset")
        ? "reset"
        : !hosted && params.get("mode") === "register"
          ? "register"
          : "login";
  const [mode, setMode] = useState<Mode>(initialMode);
  const [token] = useState(params.get("verify") ?? params.get("reset") ?? "");
  const [emailSelected, setEmailSelected] = useState(
    !hosted && initialMode !== "login",
  );
  const [providers, setProviders] = useState(() =>
    fallbackAuthProviders(hosted),
  );
  const [providerLoading, setProviderLoading] = useState(true);
  const [providerError, setProviderError] = useState("");
  const [providerAttempt, setProviderAttempt] = useState(0);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(
      () => authCallbackMessage(params.get("auth_error")) || initialError,
    ),
    [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState<EmailChallenge | null>(null);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const codeRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const emailProvider = providers.find((provider) => provider.id === "email");
  const emailAvailable = emailProvider?.enabled === true;
  const showEmail = emailSelected && emailAvailable;
  const otp = showEmail && emailProvider.kind === "email_code";
  const remaining = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const providerNames = {
    email: "По электронной почте",
    google: "Google",
    telegram: "Telegram",
    chatgpt: "ChatGPT",
  };
  const titles: Record<Mode, string> = {
    login: "С возвращением.",
    register: "Начнём с вас.",
    forgot: "Вернём доступ.",
    resend: "Новое письмо.",
    verify: "Подтвердите email.",
    reset: "Новый пароль.",
  };

  useEffect(() => {
    let active = true;
    setProviderLoading(true);
    setProviderError("");
    api<unknown>("auth/providers")
      .then((value) => {
        const parsed = parseAuthProviders(value, hosted, location.origin);
        if (active) setProviders(parsed);
      })
      .catch((e) => {
        if (active) {
          setProviders(fallbackAuthProviders(hosted));
          // Legacy Django already has working password auth but no discovery endpoint.
          setProviderError(
            !hosted && e instanceof ApiError && e.status === 404
              ? ""
              : (e as Error).message,
          );
        }
      })
      .finally(() => {
        if (active) setProviderLoading(false);
      });
    return () => {
      active = false;
    };
  }, [hosted, providerAttempt]);
  useEffect(() => {
    if (params.has("auth_error")) history.replaceState(null, "", "/app");
  }, []);
  useEffect(() => {
    // Landing back on the login screen after starting an external sign-in means
    // the browser dropped the session cookie between the two page loads.
    if (params.has("auth_error") || !hadLoginAttempt()) return;
    clearLoginAttempt();
    setError((current) => current || SESSION_LOST_MESSAGE);
  }, []);
  useEffect(() => {
    if (!resendAt) return;
    setNow(Date.now());
    const timer = window.setInterval(() => {
      const tick = Date.now();
      setNow(tick);
      if (tick >= resendAt) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendAt]);
  useEffect(() => {
    if (challenge) codeRef.current?.focus();
  }, [challenge]);
  useEffect(() => {
    if (showEmail && !challenge) emailRef.current?.focus();
  }, [showEmail, mode, challenge]);

  function switchMode(next: Mode) {
    setMode(next);
    setError("");
    setMessage("");
    setEmailSelected(true);
    history.replaceState(null, "", "/app");
  }
  function chooseEmail() {
    clearLoginAttempt();
    setEmailSelected(true);
    setError("");
    setMessage("");
  }
  function chooseAnother() {
    setEmailSelected(false);
    setMode("login");
    setChallenge(null);
    setCode("");
    setError("");
    setMessage("");
    history.replaceState(null, "", "/app");
  }
  async function finishLogin(session: Session) {
    if (!session.authenticated)
      throw new Error("Вход не подтверждён. Попробуйте ещё раз.");
    // Re-read the session from the server: this call only succeeds if the
    // browser actually stored the HttpOnly cookie that reloads rely on.
    let confirmed: Session;
    try {
      confirmed = await api<Session>("auth/session");
    } catch {
      throw new Error(
        "Не удалось проверить вход. Проверьте подключение и повторите.",
      );
    }
    if (!confirmed.authenticated) throw new Error(SESSION_LOST_MESSAGE);
    clearLoginAttempt();
    if (onLogin) await onLogin(confirmed);
    else location.assign("/app");
  }
  async function submitPassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!emailAvailable || emailProvider.kind !== "password" || busy) return;
    const data = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (mode === "login")
        await finishLogin(await api<Session>("auth/login", "POST", data));
      else {
        const result = await api<{ detail: string }>(`auth/${mode}`, "POST", {
          ...data,
          token,
        });
        setMessage(result.detail);
        if (mode === "verify" || mode === "reset") {
          setMode("login");
          history.replaceState(null, "", "/app");
        }
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function requestCode(e?: React.FormEvent<HTMLFormElement>) {
    e?.preventDefault();
    if (
      !emailAvailable ||
      emailProvider.kind !== "email_code" ||
      busy ||
      (challenge && remaining > 0)
    )
      return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api<Session>("auth/session");
      const result = await api<EmailChallenge>("auth/email/request", "POST", {
        email: email.trim(),
      });
      if (
        typeof result.challenge_id !== "string" ||
        !result.challenge_id ||
        result.code_length !== 6 ||
        !Number.isFinite(result.resend_after) ||
        result.resend_after < 0
      )
        throw new Error(
          "Не удалось подготовить код для входа. Попробуйте ещё раз.",
        );
      setChallenge(result);
      setCode("");
      setResendAt(Date.now() + result.resend_after * 1000);
      setNow(Date.now());
      setMessage(result.detail);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function verifyCode(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (
      !challenge ||
      busy ||
      !emailAvailable ||
      emailProvider.kind !== "email_code"
    )
      return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await finishLogin(
        await api<Session>("auth/email/verify", "POST", {
          challenge_id: challenge.challenge_id,
          code,
        }),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page auth-unified" id="main">
      <a className="back" href="/">
        ← На главную
      </a>
      <section
        className="auth-card auth-unified-card"
        aria-labelledby="auth-title"
      >
        <a className="logo" href="/" aria-label="DEO TAP — главная">
          <span className="auth-brand-mark">
            <img src="/images/brand/deocore-logo.svg" alt="" width="42" height="42" />
          </span>
          DEO<span className="logo-light">TAP</span>
        </a>
        <span className="eyebrow">ВАШ БИЗНЕС. ВАШЕ ПРОСТРАНСТВО.</span>
        <h1 id="auth-title">
          {!showEmail ? (
            <>
              Начинается
              <br />с вас.
            </>
          ) : otp ? (
            challenge ? (
              "Проверьте почту."
            ) : (
              "Войти по email."
            )
          ) : (
            titles[mode]
          )}
        </h1>
        <p className="auth-intro">
          {!showEmail ? (
            "Выберите удобный способ входа в кабинет DEO TAP."
          ) : otp ? (
            challenge ? (
              <>
                Введите 6 цифр из письма на <strong>{email}</strong>.
              </>
            ) : (
              "Пришлём код для входа или создания аккаунта. Пароль не нужен."
            )
          ) : mode === "login" ? (
            "Войдите, чтобы управлять страницами и меню вашего бизнеса."
          ) : mode === "register" ? (
            "Создайте аккаунт, подтвердите email и добавьте свою организацию."
          ) : mode === "verify" ? (
            "Подтвердите адрес электронной почты из письма."
          ) : mode === "reset" ? (
            "Придумайте надёжный пароль для своего аккаунта."
          ) : (
            "Укажите email — отправим ссылку для продолжения."
          )}
        </p>
        {!showEmail && (
          <p className="auth-existing-account">
            Если у вас уже есть кабинет, используйте прежний способ входа.
          </p>
        )}
        {error && (
          <div className="error auth-feedback" role="alert">
            {error}
          </div>
        )}
        {message && (
          <div className="success auth-feedback" role="status">
            <Check size={17} />
            <span>{message}</span>
          </div>
        )}
        {!showEmail ? (
          <>
            <div className="auth-methods" aria-label="Способы входа">
              {[...providers]
                .sort((a, b) => Number(b.enabled) - Number(a.enabled))
                .map((provider) => {
                  const content = (
                    <>
                      <span
                        className={`auth-method-icon auth-method-icon-${provider.id}`}
                      >
                        <ProviderIcon id={provider.id} />
                      </span>
                      <span className="auth-method-label">
                        {providerNames[provider.id]}
                      </span>
                      {provider.enabled ? (
                        <ChevronRight size={17} aria-hidden="true" />
                      ) : (
                        <span className="auth-method-status">
                          {provider.unavailable_reason === "not_configured"
                            ? "Ещё не подключён"
                            : "Пока недоступен"}
                        </span>
                      )}
                    </>
                  );
                  return provider.enabled && provider.kind === "redirect" ? (
                    <a
                      key={provider.id}
                      className="auth-method"
                      href={provider.start_url}
                      target="_top"
                      onClick={() => markLoginAttempt()}
                    >
                      {content}
                    </a>
                  ) : (
                    <button
                      key={provider.id}
                      type="button"
                      className="auth-method"
                      disabled={!provider.enabled || busy}
                      onClick={chooseEmail}
                    >
                      {content}
                    </button>
                  );
                })}
            </div>
            {providerLoading && (
              <p className="auth-provider-state" role="status">
                Проверяем доступные способы…
              </p>
            )}
            {providerError && (
              <div className="auth-provider-warning" role="status">
                <p>Не удалось обновить способы входа. {providerError}</p>
                <button
                  type="button"
                  className="text-link"
                  onClick={() => setProviderAttempt((n) => n + 1)}
                  disabled={providerLoading}
                >
                  Попробовать снова <ArrowRight size={14} />
                </button>
              </div>
            )}
            <p className="auth-privacy">
              При выборе внешнего сервиса вход проходит на его странице. Пароль
              от Google, Telegram или ChatGPT здесь не запрашивается.
            </p>
          </>
        ) : (
          <>
            <button
              className="text-link auth-another"
              type="button"
              onClick={chooseAnother}
              disabled={busy}
            >
              <ArrowLeft size={15} />
              Другой способ входа
            </button>
            {otp ? (
              !challenge ? (
                <form onSubmit={requestCode} aria-label="Получить код по email">
                  <label>
                    Email
                    <input
                      ref={emailRef}
                      type="email"
                      name="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      autoComplete="email"
                      required
                      maxLength={254}
                      placeholder="you@company.kg"
                      disabled={busy}
                    />
                  </label>
                  <button
                    className="button primary auth-submit"
                    disabled={busy}
                  >
                    {busy ? (
                      <>
                        <LoaderCircle size={18} className="spin" />
                        Отправляем…
                      </>
                    ) : (
                      <>
                        Получить код <ArrowRight size={18} />
                      </>
                    )}
                  </button>
                </form>
              ) : (
                <form onSubmit={verifyCode} aria-label="Ввести код из письма">
                  <label>
                    Код из письма
                    <input
                      ref={codeRef}
                      className="auth-code"
                      placeholder="000000"
                      size={6}
                      spellCheck={false}
                      type="text"
                      name="code"
                      value={code}
                      onChange={(e) =>
                        setCode(
                          e.target.value.replace(/[^0-9]/g, "").slice(0, 6),
                        )
                      }
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      minLength={6}
                      maxLength={6}
                      required
                      disabled={busy}
                      aria-describedby="auth-code-help"
                    />
                  </label>
                  <p className="helper" id="auth-code-help">
                    Если письма пока нет, проверьте папку «Спам». Используйте
                    код из последнего письма.
                  </p>
                  <button
                    className="button primary auth-submit"
                    disabled={busy}
                  >
                    {busy ? (
                      <>
                        <LoaderCircle size={18} className="spin" />
                        Проверяем…
                      </>
                    ) : (
                      <>
                        Войти в кабинет <ArrowRight size={18} />
                      </>
                    )}
                  </button>
                  <div className="auth-code-actions">
                    <button
                      type="button"
                      className="text-link"
                      disabled={busy || remaining > 0}
                      onClick={() => requestCode()}
                    >
                      {remaining > 0
                        ? `Отправить повторно через ${remaining} с`
                        : "Отправить код ещё раз"}
                    </button>
                    <button
                      type="button"
                      className="text-link"
                      disabled={busy}
                      onClick={() => {
                        setChallenge(null);
                        setCode("");
                        setError("");
                        setMessage("");
                      }}
                    >
                      Изменить email
                    </button>
                  </div>
                </form>
              )
            ) : (
              <>
                <form
                  key={mode}
                  onSubmit={submitPassword}
                  aria-label="Вход по email и паролю"
                >
                  {!["verify", "reset"].includes(mode) && (
                    <label>
                      {mode === "login" ? "Email или логин" : "Email"}
                      <input
                        ref={emailRef}
                        type={mode === "login" ? "text" : "email"}
                        name={mode === "login" ? "username" : "email"}
                        autoComplete="username"
                        required
                        maxLength={254}
                        disabled={busy}
                      />
                    </label>
                  )}
                  {["login", "register", "reset"].includes(mode) && (
                    <label>
                      Пароль
                      <input
                        type="password"
                        name="password"
                        autoComplete={
                          mode === "login" ? "current-password" : "new-password"
                        }
                        minLength={mode === "login" ? undefined : 8}
                        required
                        maxLength={128}
                        disabled={busy}
                      />
                    </label>
                  )}
                  {["register", "reset"].includes(mode) && (
                    <p className="helper">
                      Минимум 8 символов. Избегайте распространённых паролей и
                      сочетаний только из цифр.
                    </p>
                  )}
                  <button
                    className="button primary auth-submit"
                    disabled={busy}
                  >
                    {busy ? (
                      <>
                        <LoaderCircle size={18} className="spin" />
                        Подождите…
                      </>
                    ) : (
                      <>
                        {mode === "login"
                          ? "Войти"
                          : mode === "register"
                            ? "Создать аккаунт"
                            : mode === "verify"
                              ? "Подтвердить email"
                              : mode === "reset"
                                ? "Сохранить пароль"
                                : "Отправить письмо"}
                        {mode === "forgot" || mode === "resend" ? (
                          <Mail size={18} />
                        ) : (
                          <ArrowRight size={18} />
                        )}
                      </>
                    )}
                  </button>
                </form>
                <div className="auth-links">
                  {mode === "login" ? (
                    <>
                      <button
                        type="button"
                        className="text-link"
                        onClick={() => switchMode("register")}
                      >
                        Создать аккаунт <ArrowRight size={16} />
                      </button>
                      <button
                        type="button"
                        className="text-link"
                        onClick={() => switchMode("forgot")}
                      >
                        Забыли пароль?
                      </button>
                      <button
                        type="button"
                        className="text-link"
                        onClick={() => switchMode("resend")}
                      >
                        Повторить письмо подтверждения
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="text-link"
                      onClick={() => switchMode("login")}
                    >
                      ← Вернуться ко входу
                    </button>
                  )}
                </div>
              </>
            )}
          </>
        )}
        <div className="auth-public-note">
          <span className="auth-note-dot" aria-hidden="true" />
          <p>
            Аккаунт нужен для управления бизнесом. Ваши гости открывают
            опубликованные страницы и меню без входа.
          </p>
        </div>
        <a className="auth-privacy-link" href="/privacy">
          Конфиденциальность и данные аккаунта
        </a>
        <a
          className="text-link auth-preview-link"
          href={hosted ? "/demo/menu" : "/#demo"}
        >
          Сначала посмотреть пример <ArrowRight size={15} />
        </a>
      </section>
    </main>
  );
}
