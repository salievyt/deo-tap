// Return path after sign-in for /staff and /invite/<token>. Strictly validated
// (same-origin path, fixed prefixes) so it can never become an open redirect.
const KEY = "deo_after_login";
const SAFE = /^\/(staff(\?org=\d{1,20})?|invite\/[A-Za-z0-9_-]{20,80})$/;
export function consumeAfterLogin(): boolean {
  let value: string | null = null;
  try {
    value = sessionStorage.getItem(KEY);
    if (value !== null) sessionStorage.removeItem(KEY);
  } catch {
    return false;
  }
  if (!value || !SAFE.test(value)) return false;
  location.assign(value);
  return true;
}
