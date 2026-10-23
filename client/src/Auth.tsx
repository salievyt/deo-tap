import { useState } from "react";
import { ArrowRight, Waves, Mail, Check } from "lucide-react";
import { api, type Session } from "./api";
type Mode = "login" | "register" | "forgot" | "resend" | "verify" | "reset";
export function Auth({
  onLogin,
}: {
  onLogin: (session: Session) => Promise<void>;
}) {
  const params = new URLSearchParams(location.search);
  const [mode, setMode] = useState<Mode>(
    params.has("verify")
      ? "verify"
      : params.has("reset")
        ? "reset"
        : params.get("mode") === "register"
          ? "register"
          : "login",
  );
  const [token] = useState(params.get("verify") ?? params.get("reset") ?? "");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const titles: Record<Mode, string> = {
    login: "С возвращением.",
    register: "Начнём с вас.",
    forgot: "Вернём доступ.",
    resend: "Новое письмо.",
    verify: "Подтвердите email.",
    reset: "Новый пароль.",
  };
  function switchMode(next: Mode) {
    setMode(next);
    setError("");
    setMessage("");
    history.replaceState(null, "", "/app");
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (mode === "login") {
        const session = await api<Session>("auth/login", "POST", data);
        await onLogin(session);
      } else {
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
  return (
    <main className="auth-page" id="main">
      <a className="back" href="/">
        ← На главную
      </a>
      <section className="auth-card">
        <a className="logo" href="/">
          <span className="logo-icon">
            <Waves size={23} />
          </span>
          DEO<span className="logo-light">TAP</span>
        </a>
        <span className="eyebrow">ВАШЕ ПРОСТРАНСТВО DEO TAP</span>
        <h1>{titles[mode]}</h1>
        <p>
          {mode === "login"
            ? "Войдите, чтобы управлять бизнесом, страницами и метками."
            : mode === "register"
              ? "Создайте аккаунт. Подтвердите email и добавьте свою организацию."
              : mode === "verify"
                ? "Нажмите кнопку ниже, чтобы подтвердить адрес из письма."
                : mode === "reset"
                  ? "Придумайте надёжный пароль для своего аккаунта."
                  : "Укажите email — отправим ссылку для продолжения."}
        </p>
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        {message && (
          <div className="success" role="status">
            <Check size={18} />
            {message}
          </div>
        )}
        <form key={mode} onSubmit={submit}>
          {!["verify", "reset"].includes(mode) && (
            <label>
              {mode === "login" ? "Email или логин" : "Email"}
              <input
                type={mode === "login" ? "text" : "email"}
                name={mode === "login" ? "username" : "email"}
                autoComplete="username"
                required
                maxLength={254}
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
              />
            </label>
          )}
          {["register", "reset"].includes(mode) && (
            <p className="helper">
              Минимум 8 символов. Избегайте распространённых паролей и сочетаний
              только из цифр.
            </p>
          )}
          <button className="button primary" disabled={busy}>
            {busy
              ? "Подождите…"
              : mode === "login"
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
          </button>
        </form>
        <div className="auth-links">
          {mode === "login" ? (
            <>
              <button
                className="text-link"
                onClick={() => switchMode("register")}
              >
                Создать аккаунт <ArrowRight size={16} />
              </button>
              <button
                className="text-link"
                onClick={() => switchMode("forgot")}
              >
                Забыли пароль?
              </button>
              <button
                className="text-link"
                onClick={() => switchMode("resend")}
              >
                Повторить письмо подтверждения
              </button>
            </>
          ) : (
            <button className="text-link" onClick={() => switchMode("login")}>
              ← Вернуться ко входу
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
