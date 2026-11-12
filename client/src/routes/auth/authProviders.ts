import type { Session } from "../../shared/api";

export type AuthProviderId = "email" | "google" | "telegram" | "chatgpt";
export type AuthProvider = {
  id: AuthProviderId;
  enabled: boolean;
  kind: "password" | "email_code" | "redirect";
  start_url?: string;
  unavailable_reason?: "not_configured" | "unavailable";
};
export type AuthProvidersResponse = { providers: AuthProvider[] };
export type EmailChallenge = {
  challenge_id: string;
  detail: string;
  code_length: 6;
  expires_in: number;
  resend_after: number;
};

const providerIds: AuthProviderId[] = [
  "email",
  "google",
  "telegram",
  "chatgpt",
];

/** Auth links must start on this site; external OAuth redirects belong to the server. */
export function safeAuthUrl(value: unknown, origin: string): string | null {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    [...value].some(
      (character) =>
        character.charCodeAt(0) <= 32 ||
        character.charCodeAt(0) === 127 ||
        character.charCodeAt(0) === 92,
    )
  )
    return null;
  try {
    const url = new URL(value, origin);
    if (url.origin !== origin || !["https:", "http:"].includes(url.protocol))
      return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

/** Only previously working methods are used if provider discovery is unavailable. */
export function fallbackAuthProviders(hosted: boolean): AuthProvider[] {
  return providerIds.map((id) => ({
    id,
    enabled: hosted ? id === "chatgpt" : id === "email",
    kind: id === "email" ? (hosted ? "email_code" : "password") : "redirect",
    ...(id === "chatgpt" && hosted
      ? { start_url: "/signin-with-chatgpt?return_to=%2Fapp" }
      : {}),
    unavailable_reason: "not_configured",
  }));
}

export function parseAuthProviders(
  value: unknown,
  hosted: boolean,
  origin: string,
): AuthProvider[] {
  if (
    !value ||
    typeof value !== "object" ||
    !Array.isArray((value as AuthProvidersResponse).providers)
  )
    throw new Error("Не удалось получить доступные способы входа.");
  const entries = (value as AuthProvidersResponse).providers;
  const parsed = fallbackAuthProviders(hosted).map((fallback): AuthProvider => {
    const matches = entries.filter(
      (entry) => entry && entry.id === fallback.id,
    );
    if (matches.length !== 1)
      return {
        ...fallback,
        enabled: false,
        start_url: undefined,
        unavailable_reason: "unavailable",
      };
    const entry = matches[0];
    const expectedKind =
      entry.id === "email"
        ? ["password", "email_code"].includes(entry.kind)
        : entry.kind === "redirect";
    const startUrl =
      entry.kind === "redirect" ? safeAuthUrl(entry.start_url, origin) : null;
    return {
      id: fallback.id,
      kind: expectedKind ? entry.kind : fallback.kind,
      enabled:
        entry.enabled === true &&
        expectedKind &&
        (entry.kind !== "redirect" || startUrl !== null),
      ...(startUrl ? { start_url: startUrl } : {}),
      unavailable_reason:
        entry.unavailable_reason === "not_configured"
          ? "not_configured"
          : "unavailable",
    };
  });
  return parsed;
}

export function authCallbackMessage(code: string | null): string {
  if (!code) return "";
  const messages: Record<string, string> = {
    cancelled:
      "Вход отменён. Можно попробовать ещё раз или выбрать другой способ.",
    invalid_state: "Ссылка для входа устарела. Начните вход заново.",
    provider_unavailable:
      "Этот способ входа временно недоступен. Выберите другой или попробуйте позже.",
    authentication_failed:
      "Не удалось завершить вход. Попробуйте ещё раз или выберите другой способ.",
  };
  return messages[code] ?? messages.authentication_failed;
}

export function logoutAction(
  session: Session,
  hosted: boolean,
  origin: string,
): { kind: "redirect"; url: string } | { kind: "post"; path: string } {
  if (session.auth_mode === "chatgpt" || (!session.auth_mode && hosted)) {
    return {
      kind: "redirect",
      url:
        safeAuthUrl(session.logout_url ?? session.sign_out_url, origin) ??
        "/signout-with-chatgpt?return_to=%2F",
    };
  }
  const url = safeAuthUrl(session.logout_url, origin);
  return {
    kind: "post",
    path:
      url === "/api/v1/auth/logout/" || url === "/api/v1/auth/logout"
        ? url.slice("/api/v1/".length).split("/").filter(Boolean).join("/")
        : "auth/logout",
  };
}
