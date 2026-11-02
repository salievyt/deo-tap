/**
 * A successful login response only proves that moment. Reloads are restored
 * from the HttpOnly session cookie, so we remember that a sign-in was started
 * and can explain the failure when the browser refuses to keep that cookie
 * (private window, in-app webview, blocked cookies).
 */
const LOGIN_MARKER = "deo-login-attempt";
const SESSION_SEEN = "deo-session-seen";

export const SESSION_LOST_MESSAGE =
  "Браузер не сохранил вход. Обычно так бывает, если файлы cookie заблокированы, сайт открыт во встроенном браузере (например, из Telegram или Instagram) или в приватном окне. Откройте этот сайт в обычном окне Safari, Chrome или Firefox и войдите снова.";

const COOKIES_BLOCKED_MESSAGE =
  "Вход не удерживается: браузер не сохраняет файлы cookie. В Safari проверьте «Настройки» → «Safari» → «Блокировать все cookie», отключите приватный режим и войдите снова.";

const COOKIE_MISSING_MESSAGE =
  "Сессия была сохранена, но браузер не отправил её cookie. Проверьте, что кабинет открыт по адресу tap.deo-core.codes, а не из предпросмотра или мессенджера, и что данные сайта не очищаются. Затем войдите снова.";

export function markLoginAttempt() {
  try {
    sessionStorage.setItem(LOGIN_MARKER, "1");
  } catch {
    // Storage can be unavailable; the login itself must still work.
  }
}

export function clearLoginAttempt() {
  try {
    sessionStorage.removeItem(LOGIN_MARKER);
  } catch {
    // Ignore unavailable storage.
  }
}

export function hadLoginAttempt() {
  try {
    return sessionStorage.getItem(LOGIN_MARKER) === "1";
  } catch {
    return false;
  }
}

/** Marks that this browser has held an authenticated cabinet before. */
export function rememberSession() {
  try {
    localStorage.setItem(SESSION_SEEN, "1");
  } catch {
    // Storage can be unavailable; this only affects the diagnostic hint.
  }
}

export function forgetSession() {
  try {
    localStorage.removeItem(SESSION_SEEN);
  } catch {
    // Ignore unavailable storage.
  }
}

/**
 * Explains a cabinet that silently lost a previously working session. Runs after
 * `/auth/session` answered unauthenticated, so `document.cookie` shows whether
 * this browser stores cookies at all.
 */
export function sessionLostHint(): string {
  let seen = false;
  try {
    seen = localStorage.getItem(SESSION_SEEN) === "1";
  } catch {
    return "";
  }
  if (!seen) return "";
  const keepsCookies = document.cookie
    .split(";")
    .some((part) => part.trim().startsWith("csrftoken="));
  // Show the explanation once; a successful login arms it again.
  forgetSession();
  return keepsCookies ? COOKIE_MISSING_MESSAGE : COOKIES_BLOCKED_MESSAGE;
}
