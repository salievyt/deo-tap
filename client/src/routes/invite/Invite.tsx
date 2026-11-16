import { useEffect, useState } from "react";
import { Brand } from "../../shared/Brand";
import { CheckCircle2 } from "lucide-react";
import {
  VenueError,
  ensureCsrf,
  roleLabels,
  venueFetch,
  type InvitationPreview,
} from "../../shared/venue";
import { ActionButton, LoginGate, useAction } from "../staff/common";
import "../staff/staff.css";

const statusText: Record<string, string> = {
  expired:
    "Срок действия приглашения истёк. Попросите владельца отправить новое.",
  accepted:
    "Это приглашение уже использовано. Если это были вы — откройте панель официанта.",
  revoked: "Владелец отозвал это приглашение.",
};

export default function Invite({ token }: { token: string | null }) {
  const [auth, setAuth] = useState<boolean | null>(null);
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [loadError, setLoadError] = useState("");
  const [accepted, setAccepted] = useState<{
    organization: { id: number; name: string };
    role: string;
  } | null>(null);
  const { busy, error, run } = useAction();

  useEffect(() => {
    document.title = "Приглашение в DEO TAP";
    venueFetch<{ authenticated: boolean }>("auth/session")
      .then(async (s) => {
        setAuth(s.authenticated);
        if (s.authenticated)
          setPreview(
            await venueFetch<InvitationPreview>("venue/invitations/preview", { method: "POST", body: { token } }),
          );
      })
      .catch((e: Error) =>
        setLoadError(
          e instanceof VenueError && e.status === 404
            ? "Приглашение не найдено. Проверьте, что ссылка скопирована полностью."
            : e.message,
        ),
      );
  }, [token]);

  async function accept() {
    try {
      await ensureCsrf();
      const r = await run("accept", () =>
        venueFetch<{
          organization: { id: number; name: string };
          role: string;
        }>("venue/invitations/accept", { method: "POST", body: { token } }),
      );
      if (r) setAccepted(r);
    } catch {
      /* shown */
    }
  }

  if (auth === false)
    return (
      <LoginGate
        returnTo={`/invite/${token}`}
        title="Приглашение в команду"
        text="Чтобы принять приглашение, войдите или зарегистрируйтесь — создайте личный аккаунт по email или через Google. После входа вы вернётесь на эту страницу."
      />
    );
  return (
    <main id="main" className="ds ds-auto staff-center">
      <div className="ds-card ds-stack staff-narrow" aria-live="polite">
        {loadError ? (
          <>
            <h1>Приглашение недоступно</h1>
            <p className="ds-alert ds-alert-error" role="alert">
              {loadError}
            </p>
          </>
        ) : !preview ? (
          <p className="ds-muted" role="status">
            Проверяем приглашение…
          </p>
        ) : accepted ? (
          <>
            <CheckCircle2
              size={40}
              aria-hidden="true"
              color="var(--ds-serve)"
            />
            <h1>Готово</h1>
            <p>
              Вы в команде «{accepted.organization.name}» как{" "}
              {roleLabels[accepted.role as "waiter"] ?? accepted.role}.
            </p>
            <a
              className="ds-btn ds-btn-primary ds-btn-lg"
              href={`/staff?org=${accepted.organization.id}`}
            >
              Открыть панель официанта
            </a>
          </>
        ) : (
          <>
            <Brand />
            <p className="ds-eyebrow">Приглашение в команду</p>
            <h1>{preview.organization_name}</h1>
            <p>
              Роль: <strong>{roleLabels[preview.role]}</strong>
            </p>
            {preview.status === "pending" ? (
              <>
                <p className="ds-small ds-muted">
                  Действует до{" "}
                  {new Date(preview.expires_at).toLocaleString("ru-RU", {
                    day: "numeric",
                    month: "long",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                  . Приглашение одноразовое и привязывается к аккаунту, в
                  который вы вошли.
                </p>
                {error ? (
                  <p className="ds-alert ds-alert-error" role="alert">
                    {error}
                  </p>
                ) : null}
                <ActionButton
                  className="ds-btn ds-btn-primary ds-btn-lg"
                  busy={busy === "accept"}
                  onClick={accept}
                >
                  Принять приглашение
                </ActionButton>
              </>
            ) : (
              <>
                <p className="ds-alert ds-alert-warn">
                  {statusText[preview.status]}
                </p>
                {preview.status === "accepted" ? (
                  <a className="ds-btn" href="/staff">
                    Открыть панель официанта
                  </a>
                ) : null}
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}
