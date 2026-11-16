import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  venueFetch,
  VENUE_POLL,
  elapsed,
  type Board,
  type BoardUnchanged,
} from "../../shared/venue";
import { ErrorBox, Skeleton, errorText } from "./ui";
import { VisitDialog } from "./VisitDialog";
import type { SetupProps, VenueTab } from "./Venue";

/** Live board polling: one request at a time, paused in hidden tabs, version cursor, backoff. */
function useBoard(org: number) {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState("");
  const [online, setOnline] = useState(true);
  const version = useRef(0);
  useEffect(() => {
    let stopped = false,
      timer = 0,
      failures = 0,
      running = false;
    const schedule = (ms: number) => {
      window.clearTimeout(timer);
      if (!stopped) timer = window.setTimeout(tick, ms);
    };
    async function tick() {
      if (running || stopped) return;
      if (document.hidden) return schedule(VENUE_POLL.staff_hidden);
      running = true;
      try {
        const next = await venueFetch<Board | BoardUnchanged>(
          `venue/${org}/board${version.current ? `?since=${version.current}` : ""}`,
        );
        if (!next.unchanged) {
          setBoard(next);
          version.current = next.version;
        }
        failures = 0;
        setError("");
        setOnline(true);
        schedule(VENUE_POLL.staff_idle);
      } catch (e) {
        failures++;
        setError(errorText(e));
        setOnline(false);
        schedule(
          Math.min(
            VENUE_POLL.backoff_max,
            VENUE_POLL.staff_idle * 2 ** failures,
          ),
        );
      } finally {
        running = false;
      }
    }
    const wake = () => {
      if (!document.hidden) {
        window.clearTimeout(timer);
        void tick();
      }
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    void tick();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
    };
  }, [org]);
  return { board, error, online };
}

const wiki = (slug: string, text: string) => (
  <a href={`/wiki/${slug}`} target="_blank" rel="noopener">
    {text}
  </a>
);

export function Overview({
  org,
  setup,
  goTo,
  dark,
}: SetupProps & { goTo: (tab: VenueTab) => void }) {
  const { board, error, online } = useBoard(org);
  const [visit, setVisit] = useState<number | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 15000);
    return () => window.clearInterval(t);
  }, []);
  const activeTables = setup.tables.filter((t) => t.active).length;
  const steps: [boolean, string, VenueTab | null, ReactNode][] = [
    [
      setup.zones.some((z) => z.active),
      "Создайте зоны зала",
      "tables",
      wiki("setup-zones", "Как создать зоны"),
    ],
    [
      activeTables > 0,
      "Добавьте столы и распечатайте QR",
      "tables",
      wiki("qr-print", "Печать QR"),
    ],
    [
      setup.menu_id !== null,
      "Привяжите опубликованное меню",
      "menu",
      wiki("setup-menu", "Привязка меню"),
    ],
    [
      setup.staff.some((s) => s.status === "active"),
      "Пригласите официанта",
      "staff",
      wiki("staff-invite", "Приглашение сотрудника"),
    ],
    [
      !!board && board.staff_on_shift.length > 0,
      "Откройте смену в панели официанта",
      null,
      wiki("waiter-shift", "Начало смены"),
    ],
    [
      setup.tables.some((t) => t.visit_status) || !!board?.visits.length,
      "Отсканируйте QR стола для проверки",
      null,
      wiki("troubleshooting", "Если стол не появился"),
    ],
  ];
  const done = steps.filter((s) => s[0]).length;
  const zoneName = (id: number) =>
    board?.zones.find((z) => z.id === id)?.name ??
    setup.zones.find((z) => z.id === id)?.name ??
    "зона";
  const tableName = (visitId: number) => {
    const v = board?.visits.find((x) => x.id === visitId);
    return board?.tables.find((t) => t.id === v?.table_id)?.name ?? "Стол";
  };
  if (!setup.zones.length)
    return (
      <div className="ds-card ds-stack">
        <h2>Создайте первую зону</h2>
        <p className="ds-muted">
          Зона — часть зала: «Основной зал», «Терраса», «VIP». В каждой зоне
          будут столы с собственным QR-кодом, а официанты получат новые столы
          своей зоны.
        </p>
        <div className="ds-row">
          <button
            type="button"
            className="ds-btn ds-btn-primary"
            onClick={() => goTo("tables")}
          >
            Перейти к зонам и столам
          </button>
          {wiki("setup-zones", "Инструкция")}
        </div>
      </div>
    );
  const waiting = board?.visits.filter((v) => v.status === "waiting") ?? [];
  const newCalls =
    board?.visits.flatMap((v) => v.calls.filter((c) => c.status === "sent")) ??
    [];
  return (
    <div className="ds-stack">
      <div className="ds-spread">
        <span
          className="ds-conn"
          data-state={online ? "online" : "offline"}
          aria-live="polite"
        >
          {online
            ? "Данные обновляются автоматически"
            : "Нет связи — показаны последние данные"}
        </span>
        <a className="ds-btn" href="/staff">
          Открыть панель официанта
        </a>
      </div>
      {error && !online && <ErrorBox error={error} />}
      {!board ? (
        <Skeleton lines={2} />
      ) : (
        <>
          <div className="venue-kpis" aria-live="polite">
            <div className="venue-kpi">
              <strong>{board.visits.length}</strong>
              <span>Активные посещения</span>
            </div>
            <div className="venue-kpi">
              <strong>
                {new Set(board.visits.map((v) => v.table_id)).size} /{" "}
                {activeTables}
              </strong>
              <span>Занято столов</span>
            </div>
            <div className="venue-kpi">
              <strong>{waiting.length}</strong>
              <span>Ждут официанта</span>
            </div>
            <div className="venue-kpi">
              <strong>{newCalls.length}</strong>
              <span>Новые обращения</span>
            </div>
            <div className="venue-kpi">
              <strong>{board.staff_on_shift.length}</strong>
              <span>Сотрудников на смене</span>
            </div>
          </div>
          {board.alerts.length > 0 && (
            <div
              className="ds-stack"
              role="region"
              aria-label="Требует внимания"
            >
              {board.alerts.map((alert, i) =>
                alert.kind === "zone_unstaffed" ? (
                  <div key={i} className="ds-alert ds-alert-warn" role="alert">
                    В зоне «{zoneName(alert.zone_id)}» нет сотрудников на смене,
                    ждут обслуживания: {alert.count}. Назначьте официанта в зону
                    или откройте смену.
                  </div>
                ) : (
                  <div
                    key={i}
                    className={`ds-alert ${alert.kind === "call_escalated" ? "ds-alert-error" : "ds-alert-warn"} ds-spread`}
                    role="alert"
                  >
                    <span>
                      {alert.kind === "call_escalated"
                        ? `${tableName(alert.visit_id)}: вызов долго не принят`
                        : `${tableName(alert.visit_id)}: давно нет активности — проверьте, не забыли ли закрыть стол`}
                    </span>
                    <button
                      type="button"
                      className="ds-btn"
                      onClick={() => setVisit(alert.visit_id)}
                    >
                      Открыть посещение
                    </button>
                  </div>
                ),
              )}
            </div>
          )}
          <div className="venue-grid-2">
            <div className="ds-card ds-stack">
              <h3>Сейчас в зале</h3>
              {board.visits.length === 0 ? (
                <p className="ds-empty">Свободно: активных посещений нет.</p>
              ) : (
                <ul className="venue-list">
                  {board.visits.map((v) => {
                    const sent = v.calls.filter((c) => c.status === "sent");
                    return (
                      <li key={v.id}>
                        <span>
                          <strong>
                            {board.tables.find((t) => t.id === v.table_id)
                              ?.name ?? "Стол"}
                          </strong>{" "}
                          <span className="ds-muted ds-small">
                            · {zoneName(v.zone_id)} · {elapsed(v.opened_at)}
                          </span>
                        </span>
                        <span className="ds-row">
                          {v.status === "waiting" ? (
                            <span className="ds-badge ds-st-wait">
                              Ждёт официанта
                            </span>
                          ) : (
                            <span className="ds-badge ds-st-serve">
                              {v.waiter?.name ?? "Обслуживается"}
                            </span>
                          )}
                          {sent.length > 0 && (
                            <span className="ds-badge ds-st-call">
                              Вызовов: {sent.length}
                            </span>
                          )}
                          <button
                            type="button"
                            className="ds-btn"
                            onClick={() => setVisit(v.id)}
                          >
                            Подробнее
                          </button>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <div className="ds-card ds-stack">
              <h3>На смене</h3>
              {board.staff_on_shift.length === 0 ? (
                <p className="ds-empty">
                  Никто не на смене. Сотрудник начинает смену в панели
                  официанта.
                </p>
              ) : (
                <ul className="venue-list">
                  {board.staff_on_shift.map((s) => (
                    <li key={s.user_id}>
                      <span>{s.name}</span>
                      <span className="ds-small ds-muted">
                        {s.all_zones
                          ? "все зоны"
                          : s.zone_ids.map(zoneName).join(", ") ||
                            "без зоны"}{" "}
                        · с{" "}
                        {new Date(s.started_at).toLocaleTimeString("ru-RU", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </>
      )}
      <div className="ds-card ds-stack">
        <div className="ds-spread">
          <h3>Первичная настройка</h3>
          <span className="ds-small ds-muted">
            {done} из {steps.length}
          </span>
        </div>
        <ol className="venue-checklist">
          {steps.map(([ok, title, target, link], i) => (
            <li key={title} data-done={ok}>
              <span className="mark" aria-hidden="true">
                {ok ? "✓" : i + 1}
              </span>
              <span>
                {title}
                <span className="ds-sr">
                  {ok ? " — выполнено" : " — не выполнено"}
                </span>{" "}
                <span className="ds-small">· {link}</span>
              </span>
              {target && !ok ? (
                <button
                  type="button"
                  className="ds-btn"
                  onClick={() => goTo(target)}
                >
                  Настроить
                </button>
              ) : (
                <span />
              )}
            </li>
          ))}
        </ol>
      </div>
      <VisitDialog
        org={org}
        visitId={visit}
        onClose={() => setVisit(null)}
        dark={dark}
      />
    </div>
  );
}
