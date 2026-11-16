import { useState } from "react";
import { Copy, UserPlus } from "lucide-react";
import {
  venueFetch,
  roleLabels,
  type Setup,
  type SetupStaff,
  type SetupZone,
} from "../../shared/venue";
import {
  ActionButton,
  Dialog,
  ErrorBox,
  copyText,
  errorText,
  fmtDate,
} from "./ui";
import type { SetupProps } from "./Venue";

const inviteStatus: Record<string, [string, string]> = {
  pending: ["ds-st-info", "Ожидает принятия"],
  accepted: ["ds-st-serve", "Принято"],
  revoked: ["ds-st-free", "Отозвано"],
  expired: ["ds-st-free", "Истекло"],
};

function ZonePicker({
  zones,
  value,
  onChange,
  legend,
}: {
  zones: SetupZone[];
  value: number[];
  onChange: (v: number[]) => void;
  legend: string;
}) {
  return (
    <fieldset className="ds-field" style={{ border: 0, padding: 0, margin: 0 }}>
      <legend style={{ marginBottom: 4 }}>{legend}</legend>
      {zones.length ? (
        <div className="venue-zones-check">
          {zones.map((z) => (
            <label key={z.id}>
              <input
                type="checkbox"
                checked={value.includes(z.id)}
                onChange={(e) =>
                  onChange(
                    e.target.checked
                      ? [...value, z.id]
                      : value.filter((x) => x !== z.id),
                  )
                }
              />
              {z.name}
              {z.active ? "" : " (отключена)"}
            </label>
          ))}
        </div>
      ) : (
        <span className="ds-muted ds-small">
          Сначала создайте зону во вкладке «Зоны и столы».
        </span>
      )}
    </fieldset>
  );
}

export function StaffPanel({ org, setup, onSetup, dark }: SetupProps) {
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [edit, setEdit] = useState<SetupStaff | null>(null);
  const zoneName = (id: number) =>
    setup.zones.find((z) => z.id === id)?.name ?? "—";
  async function patch(user: string, body: object, ok: string) {
    setError("");
    setNotice("");
    try {
      onSetup(
        await venueFetch<Setup>(
          `venue/${org}/staff/${encodeURIComponent(user)}`,
          { method: "PATCH", body },
        ),
      );
      setNotice(ok);
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  }
  return (
    <div className="ds-stack">
      <ErrorBox error={error} />
      {notice && (
        <div className="ds-alert ds-alert-ok" role="status">
          {notice}
        </div>
      )}
      <div className="ds-spread">
        <h2>Сотрудники</h2>
        <button
          type="button"
          className="ds-btn ds-btn-primary"
          onClick={() => setInviteOpen(true)}
        >
          <UserPlus size={16} />
          Пригласить сотрудника
        </button>
      </div>
      <p className="ds-muted ds-small">
        Сотрудник создаёт личный аккаунт DEO TAP и принимает приглашение по
        индивидуальной ссылке. Официант видит только панель официанта своих зон
        — страницы, меню, подписка и настройки ему недоступны.
      </p>
      {setup.staff.length === 0 ? (
        <p className="ds-empty">
          Сотрудников пока нет. Создайте приглашение и отправьте ссылку
          официанту.
        </p>
      ) : (
        <div className="ds-scroll-x">
          <table className="ds-table">
            <thead>
              <tr>
                <th>Сотрудник</th>
                <th>Роль</th>
                <th>Зоны</th>
                <th>Статус</th>
                <th>
                  <span className="ds-sr">Действия</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {setup.staff.map((s) => (
                <tr key={s.user_id}>
                  <td>
                    <strong>{s.display_name || s.email}</strong>
                    {s.display_name && (
                      <div className="ds-xs ds-muted">{s.email}</div>
                    )}
                  </td>
                  <td>{roleLabels[s.role]}</td>
                  <td>
                    {s.role === "manager"
                      ? "Все зоны"
                      : s.zone_ids.map(zoneName).join(", ") || (
                          <span className="ds-badge ds-st-wait">Нет зоны</span>
                        )}
                  </td>
                  <td>
                    {s.status === "disabled" ? (
                      <span className="ds-badge ds-st-free">Отключён</span>
                    ) : s.on_shift ? (
                      <span className="ds-badge ds-st-serve">На смене</span>
                    ) : (
                      <span className="ds-badge ds-st-info">Активен</span>
                    )}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="ds-btn"
                      onClick={() => setEdit(s)}
                    >
                      Изменить
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <h3>Приглашения</h3>
      {setup.invitations.length === 0 ? (
        <p className="ds-muted">Приглашений нет.</p>
      ) : (
        <ul className="venue-list">
          {setup.invitations.map((i) => (
            <li key={i.id}>
              <span>
                <strong>{i.display_name || roleLabels[i.role]}</strong>{" "}
                <span className="ds-small ds-muted">
                  · {roleLabels[i.role]} · создано {fmtDate(i.created_at)} · до{" "}
                  {fmtDate(i.expires_at)}
                </span>
              </span>
              <span className="ds-row">
                <span className={`ds-badge ${inviteStatus[i.status][0]}`}>
                  {inviteStatus[i.status][1]}
                </span>
                {i.status === "pending" && (
                  <ActionButton
                    className="ds-btn ds-btn-danger"
                    onAction={async () => {
                      setError("");
                      try {
                        onSetup(
                          await venueFetch<Setup>(
                            `venue/${org}/invitations/${i.id}/revoke`,
                            { method: "POST", body: {} },
                          ),
                        );
                        setNotice(
                          "Приглашение отозвано: ссылка больше не работает.",
                        );
                      } catch (e) {
                        setError(errorText(e));
                      }
                    }}
                  >
                    Отозвать
                  </ActionButton>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={inviteOpen}
        title="Пригласить сотрудника"
        onClose={() => setInviteOpen(false)}
        dark={dark}
      >
        {inviteOpen && (
          <InviteForm
            org={org}
            setup={setup}
            onCreated={async () => {
              try {
                onSetup(await venueFetch<Setup>(`venue/${org}/setup`));
              } catch {
                /* list refresh is best effort */
              }
            }}
          />
        )}
      </Dialog>
      <Dialog
        open={!!edit}
        title="Сотрудник"
        onClose={() => setEdit(null)}
        dark={dark}
      >
        {edit && (
          <StaffEditor
            staff={edit}
            setup={setup}
            onSave={async (body, ok) => {
              if (await patch(edit.user_id, body, ok)) setEdit(null);
            }}
          />
        )}
      </Dialog>
    </div>
  );
}

function InviteForm({
  org,
  setup,
  onCreated,
}: {
  org: number;
  setup: Setup;
  onCreated: () => Promise<void>;
}) {
  const [role, setRole] = useState<"waiter" | "manager">("waiter");
  const [name, setName] = useState("");
  const [zones, setZones] = useState<number[]>(
    setup.zones.filter((z) => z.active).length === 1
      ? [setup.zones.find((z) => z.active)!.id]
      : [],
  );
  const [result, setResult] = useState<{
    url: string;
    expires_at: string;
  } | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  if (result)
    return (
      <div className="ds-stack">
        <div className="ds-alert ds-alert-warn" role="status">
          Ссылка показывается только один раз. Скопируйте её и отправьте
          сотруднику лично (WhatsApp, Telegram). Ссылка действует до{" "}
          {fmtDate(result.expires_at)} и принимается один раз.
        </div>
        <div className="venue-link-box">
          <span style={{ flex: 1 }}>{result.url}</span>
        </div>
        <button
          type="button"
          className="ds-btn ds-btn-primary"
          onClick={async () =>
            setCopied(
              (await copyText(result.url))
                ? "Ссылка скопирована."
                : "Скопируйте ссылку вручную.",
            )
          }
        >
          <Copy size={16} />
          Скопировать
        </button>
        <p aria-live="polite" className="ds-small">
          {copied}
        </p>
      </div>
    );
  return (
    <form className="ds-stack" onSubmit={(e) => e.preventDefault()}>
      <ErrorBox error={error} />
      <label className="ds-field">
        Роль
        <select
          className="ds-select"
          value={role}
          onChange={(e) => setRole(e.target.value as "waiter" | "manager")}
        >
          <option value="waiter">Официант</option>
          {setup.role === "owner" && <option value="manager">Менеджер</option>}
        </select>
      </label>
      <label className="ds-field">
        Имя для гостей и коллег (необязательно)
        <input
          className="ds-input"
          value={name}
          maxLength={80}
          placeholder="Например, Айбек"
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      {role === "waiter" ? (
        <ZonePicker
          zones={setup.zones}
          value={zones}
          onChange={setZones}
          legend="Зоны официанта"
        />
      ) : (
        <p className="ds-small ds-muted">
          Менеджер видит все зоны, может передавать и закрывать столы, смотреть
          историю и аналитику. Настройки заведения ему недоступны.
        </p>
      )}
      {role === "waiter" && !zones.length && (
        <p className="ds-small ds-muted">
          Без зоны официант не сможет начать смену — зону можно назначить и
          позже.
        </p>
      )}
      <ActionButton
        type="submit"
        className="ds-btn ds-btn-primary"
        onAction={async () => {
          setError("");
          try {
            setResult(
              await venueFetch<{ url: string; expires_at: string }>(
                `venue/${org}/invitations`,
                {
                  method: "POST",
                  body: {
                    role,
                    display_name: name.trim(),
                    zone_ids: role === "waiter" ? zones : [],
                  },
                },
              ),
            );
            await onCreated();
          } catch (e) {
            setError(errorText(e));
          }
        }}
      >
        Создать приглашение
      </ActionButton>
    </form>
  );
}

function StaffEditor({
  staff,
  setup,
  onSave,
}: {
  staff: SetupStaff;
  setup: Setup;
  onSave: (body: object, ok: string) => Promise<void>;
}) {
  const [name, setName] = useState(staff.display_name);
  const [role, setRole] = useState(staff.role);
  const [zones, setZones] = useState(staff.zone_ids);
  const [confirm, setConfirm] = useState(false);
  const owner = setup.role === "owner";
  return (
    <div className="ds-stack">
      <p className="ds-muted ds-small">{staff.email}</p>
      <label className="ds-field">
        Имя
        <input
          className="ds-input"
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label className="ds-field">
        Роль
        <select
          className="ds-select"
          value={role}
          disabled={!owner && staff.role === "manager"}
          onChange={(e) => setRole(e.target.value as "waiter" | "manager")}
        >
          <option value="waiter">Официант</option>
          {(owner || staff.role === "manager") && (
            <option value="manager">Менеджер</option>
          )}
        </select>
      </label>
      {role === "waiter" && (
        <ZonePicker
          zones={setup.zones}
          value={zones}
          onChange={setZones}
          legend="Зоны"
        />
      )}
      <ActionButton
        className="ds-btn ds-btn-primary"
        onAction={() =>
          onSave(
            { display_name: name.trim(), role, zone_ids: zones },
            "Изменения сохранены.",
          )
        }
      >
        Сохранить
      </ActionButton>
      {staff.status === "active" ? (
        <div className="ds-alert ds-alert-warn ds-stack">
          <strong>Отключение сотрудника</strong>
          <span>
            Активные столы вернутся в очередь, доступ закроется сразу — даже в
            уже открытой вкладке.
          </span>
          {!confirm ? (
            <button
              type="button"
              className="ds-btn ds-btn-danger"
              onClick={() => setConfirm(true)}
            >
              Отключить сотрудника
            </button>
          ) : (
            <div className="ds-row">
              <ActionButton
                className="ds-btn ds-btn-danger"
                onAction={() =>
                  onSave({ status: "disabled" }, "Сотрудник отключён.")
                }
              >
                Да, отключить
              </ActionButton>
              <button
                type="button"
                className="ds-btn"
                onClick={() => setConfirm(false)}
              >
                Отмена
              </button>
            </div>
          )}
        </div>
      ) : (
        <ActionButton
          className="ds-btn"
          onAction={() =>
            onSave({ status: "active" }, "Доступ сотрудника восстановлен.")
          }
        >
          Восстановить доступ
        </ActionButton>
      )}
    </div>
  );
}
