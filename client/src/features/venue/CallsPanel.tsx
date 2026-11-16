import { useState } from "react";
import { ArrowUp, ArrowDown } from "lucide-react";
import { venueFetch, type Setup, type VenueSettings } from "../../shared/venue";
import { ActionButton, CallIcon, ErrorBox, errorText, iconLabels } from "./ui";
import type { SetupProps } from "./Venue";

type Field = Exclude<keyof VenueSettings, "timezone">;
const settingLabels: [Field, string, string][] = [
  ["call_renotify_sec", "Повторное уведомление о непринятом вызове", "секунд"],
  ["call_max_notify", "Сколько раз уведомлять о вызове", "раз"],
  ["call_escalate_sec", "Эскалация менеджеру и владельцу через", "секунд"],
  [
    "abandon_after_min",
    "Снимать ложное сканирование без активности через",
    "минут",
  ],
  [
    "stale_visit_min",
    "Отмечать стол без активности как «давно без активности» через",
    "минут",
  ],
];

export function CallsPanel({ org, setup, onSetup }: SetupProps) {
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [name, setName] = useState("");
  const [icon, setIcon] = useState("bell");
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [values, setValues] = useState<Record<Field, number>>(
    () =>
      Object.fromEntries(
        settingLabels.map(([k]) => [k, setup.settings[k]]),
      ) as Record<Field, number>,
  );
  const types = [...setup.call_types].sort(
    (a, b) => a.position - b.position || a.id - b.id,
  );
  async function run(path: string, method: string, body: unknown, ok: string) {
    setError("");
    setNotice("");
    try {
      onSetup(
        await venueFetch<Setup>(`venue/${org}/${path}`, { method, body }),
      );
      setNotice(ok);
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  }
  async function move(index: number, delta: number) {
    const order = [...types];
    const [item] = order.splice(index, 1);
    order.splice(index + delta, 0, item);
    for (const [position, t] of order.entries())
      if (
        t.position !== position &&
        !(await run(
          `call-types/${t.id}`,
          "PATCH",
          { position },
          "Порядок сохранён.",
        ))
      )
        return;
  }
  const invalid = settingLabels.some(([k]) => {
    const [min, max] = setup.setting_bounds[k] ?? [0, 0];
    return !Number.isInteger(values[k]) || values[k] < min || values[k] > max;
  });
  return (
    <div className="ds-stack">
      <ErrorBox error={error} />
      {notice && (
        <div className="ds-alert ds-alert-ok" role="status">
          {notice}
        </div>
      )}
      <section className="ds-card ds-stack">
        <h2>Типы обращений</h2>
        <p className="ds-muted ds-small">
          Гость видит включённые обращения кнопками на странице стола в этом
          порядке. «Позвать официанта» и «Попросить счёт» нельзя удалить, но
          можно переименовать или отключить.
        </p>
        <ul className="venue-list">
          {types.map((t, i) => (
            <li key={t.id} className={t.active ? undefined : "is-off"}>
              <span className="ds-row">
                <CallIcon name={t.icon} />
                {edits[t.id] === undefined ? (
                  <strong>{t.name}</strong>
                ) : (
                  <label className="ds-field" style={{ minWidth: 200 }}>
                    <span className="ds-sr">Название обращения</span>
                    <input
                      className="ds-input"
                      autoFocus
                      value={edits[t.id]}
                      maxLength={60}
                      onChange={(e) =>
                        setEdits({ ...edits, [t.id]: e.target.value })
                      }
                    />
                  </label>
                )}
                {!t.active && (
                  <span className="ds-badge ds-st-free">Отключено</span>
                )}
                {t.kind !== "custom" && (
                  <span className="ds-xs ds-muted">стандартное</span>
                )}
              </span>
              <span className="ds-row">
                <ActionButton
                  className="ds-btn venue-icon-btn"
                  label={`${t.name}: выше`}
                  disabled={i === 0}
                  onAction={() => move(i, -1)}
                >
                  <ArrowUp size={16} />
                </ActionButton>
                <ActionButton
                  className="ds-btn venue-icon-btn"
                  label={`${t.name}: ниже`}
                  disabled={i === types.length - 1}
                  onAction={() => move(i, 1)}
                >
                  <ArrowDown size={16} />
                </ActionButton>
                <label className="ds-field">
                  <span className="ds-sr">Иконка «{t.name}»</span>
                  <select
                    className="ds-select"
                    value={t.icon}
                    onChange={(e) =>
                      void run(
                        `call-types/${t.id}`,
                        "PATCH",
                        { icon: e.target.value },
                        "Иконка сохранена.",
                      )
                    }
                  >
                    {setup.icons.map((ic) => (
                      <option key={ic} value={ic}>
                        {iconLabels[ic] ?? ic}
                      </option>
                    ))}
                  </select>
                </label>
                {edits[t.id] === undefined ? (
                  <button
                    type="button"
                    className="ds-btn"
                    onClick={() => setEdits({ ...edits, [t.id]: t.name })}
                  >
                    Переименовать
                  </button>
                ) : (
                  <>
                    <ActionButton
                      className="ds-btn ds-btn-primary"
                      disabled={!edits[t.id].trim()}
                      onAction={async () => {
                        if (
                          await run(
                            `call-types/${t.id}`,
                            "PATCH",
                            { name: edits[t.id].trim() },
                            "Название сохранено.",
                          )
                        ) {
                          const next = { ...edits };
                          delete next[t.id];
                          setEdits(next);
                        }
                      }}
                    >
                      Сохранить
                    </ActionButton>
                    <button
                      type="button"
                      className="ds-btn"
                      onClick={() => {
                        const next = { ...edits };
                        delete next[t.id];
                        setEdits(next);
                      }}
                    >
                      Отмена
                    </button>
                  </>
                )}
                <ActionButton
                  className="ds-btn"
                  onAction={() =>
                    run(
                      `call-types/${t.id}`,
                      "PATCH",
                      { active: !t.active },
                      t.active ? "Обращение отключено." : "Обращение включено.",
                    )
                  }
                >
                  {t.active ? "Отключить" : "Включить"}
                </ActionButton>
              </span>
            </li>
          ))}
        </ul>
        <form
          className="venue-inline-form"
          onSubmit={(e) => e.preventDefault()}
        >
          <label className="ds-field">
            Новое обращение
            <input
              className="ds-input"
              value={name}
              maxLength={60}
              placeholder="Например, Принести воду"
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="ds-field" style={{ flex: "0 1 180px" }}>
            Иконка
            <select
              className="ds-select"
              value={icon}
              onChange={(e) => setIcon(e.target.value)}
            >
              {setup.icons.map((ic) => (
                <option key={ic} value={ic}>
                  {iconLabels[ic] ?? ic}
                </option>
              ))}
            </select>
          </label>
          <ActionButton
            type="submit"
            className="ds-btn ds-btn-primary"
            disabled={!name.trim()}
            onAction={async () => {
              if (
                await run(
                  "call-types",
                  "POST",
                  { name: name.trim(), icon },
                  "Обращение добавлено.",
                )
              )
                setName("");
            }}
          >
            Добавить обращение
          </ActionButton>
        </form>
      </section>
      <section className="ds-card ds-stack">
        <h2>Повторные сигналы и эскалация</h2>
        <p className="ds-muted ds-small">
          Если вызов не принят, сотрудники получают повторный сигнал. После
          порога эскалации вызов показывается менеджерам и владельцу как
          проблемный; гость видит, что ожидание дольше обычного, без обещания
          точного времени.
        </p>
        <form className="ds-stack" onSubmit={(e) => e.preventDefault()}>
          {settingLabels.map(([key, label, unit]) => {
            const [min, max] = setup.setting_bounds[key] ?? [0, 0];
            const bad =
              !Number.isInteger(values[key]) ||
              values[key] < min ||
              values[key] > max;
            return (
              <label key={key} className="ds-field">
                {label}, {unit}
                <input
                  className="ds-input"
                  type="number"
                  inputMode="numeric"
                  min={min}
                  max={max}
                  value={Number.isNaN(values[key]) ? "" : values[key]}
                  aria-invalid={bad}
                  aria-describedby={`set-${key}`}
                  onChange={(e) =>
                    setValues({ ...values, [key]: e.target.valueAsNumber })
                  }
                  style={{ maxWidth: 200 }}
                />
                <span
                  id={`set-${key}`}
                  className={bad ? "ds-error-text" : "ds-xs ds-muted"}
                >
                  От {min} до {max}
                </span>
              </label>
            );
          })}
          <ActionButton
            type="submit"
            className="ds-btn ds-btn-primary"
            disabled={invalid}
            onAction={() =>
              run("settings", "PATCH", values, "Настройки сохранены.")
            }
          >
            Сохранить настройки
          </ActionButton>
        </form>
      </section>
      <section className="ds-card ds-stack">
        <h2>Push-уведомления</h2>
        {setup.push.configured ? (
          <p className="ds-alert ds-alert-ok">
            Сервер настроен для Web Push. Каждый сотрудник включает уведомления
            на своём устройстве в панели официанта.
          </p>
        ) : (
          <p className="ds-alert ds-alert-warn">
            Web Push на сервере пока не настроен (нет ключей VAPID). Пока
            открыта панель официанта, новые столы и вызовы приходят звуком и на
            экране; при закрытом браузере уведомлений не будет.
          </p>
        )}
        <a href="/wiki/notifications" target="_blank" rel="noopener">
          Как работают уведомления и их ограничения
        </a>
      </section>
    </div>
  );
}
