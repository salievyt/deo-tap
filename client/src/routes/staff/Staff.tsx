import { useEffect, useMemo, useRef, useState } from "react";
import { Brand } from "../../shared/Brand";
import {
  Bell,
  BellOff,
  LayoutGrid,
  List,
  Settings2,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  VenueError,
  callStatusLabels,
  elapsed,
  ensureCsrf,
  formatSom,
  roleLabels,
  venueFetch,
  type Board,
  type BoardCall,
  type BoardVisit,
  type Workspace,
} from "../../shared/venue";
import { ActionButton, CallIcon, LoginGate, timeOf, useAction } from "./common";
import { useBoard } from "./useBoard";
import { VisitSheet } from "./VisitSheet";
import {
  audioReady,
  beep,
  setSoundEnabled,
  soundEnabled,
  unlockAudio,
} from "./sound";
import {
  disablePush,
  enablePush,
  pushStatus,
  testPush,
  type PushStatus,
} from "./push";
import "./staff.css";

type Session = { authenticated: boolean; username?: string };

export default function Staff() {
  const [session, setSession] = useState<Session | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[] | null>(null);
  const [org, setOrg] = useState<number | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    document.title = "DEO TAP — панель официанта";
    if (!document.querySelector('link[rel="manifest"]')) {
      const link = document.createElement("link");
      link.rel = "manifest";
      link.href = "/staff.webmanifest";
      document.head.append(link);
    }
    venueFetch<Session>("auth/session")
      .then(async (s) => {
        setSession(s);
        if (!s.authenticated) return;
        const list = await venueFetch<Workspace[]>("venue/workspaces");
        setWorkspaces(list);
        let remembered = 0;
        try {
          remembered = Number(localStorage.getItem("deo-staff-org"));
        } catch {
          remembered = 0;
        }
        const wanted =
          Number(new URLSearchParams(location.search).get("org")) || remembered;
        setOrg(list.find((w) => w.id === wanted)?.id ?? list[0]?.id ?? null);
      })
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(() => {
    if (!org) return;
    try {
      localStorage.setItem("deo-staff-org", String(org));
    } catch {
      /* not remembered */
    }
    const url = new URL(location.href);
    url.searchParams.set("org", String(org));
    history.replaceState(null, "", url);
  }, [org]);

  if (error)
    return (
      <main id="main" className="ds ds-auto staff-center">
        <div className="ds-card ds-stack staff-narrow" role="alert">
          <h1>Панель недоступна</h1>
          <p className="ds-muted">{error}</p>
          <button
            type="button"
            className="ds-btn"
            onClick={() => location.reload()}
          >
            Обновить
          </button>
        </div>
      </main>
    );
  if (!session || (session.authenticated && !workspaces))
    return (
      <main id="main" className="ds ds-auto staff-center" aria-busy="true">
        <p className="ds-muted" role="status">
          Загрузка панели…
        </p>
      </main>
    );
  if (!session.authenticated)
    return (
      <LoginGate
        returnTo={`/staff${location.search}`}
        title="Панель официанта"
        text="Войдите в личный аккаунт, который вы использовали при принятии приглашения."
      />
    );
  if (!workspaces!.length || !org)
    return (
      <main id="main" className="ds ds-auto staff-center">
        <div className="ds-card ds-stack staff-narrow">
          <h1>Нет доступных заведений</h1>
          <p className="ds-muted">
            Попросите у владельца ссылку-приглашение и откройте её, войдя в этот
            аккаунт ({session.username}).
          </p>
          <a className="ds-btn" href="/wiki/staff-accept">
            Как принять приглашение
          </a>
        </div>
      </main>
    );
  return (
    <StaffPanel key={org} org={org} workspaces={workspaces!} onOrg={setOrg} />
  );
}

function urgentOf(board: Board) {
  const calls = board.visits.flatMap((v) =>
    v.calls
      .filter(
        (c) =>
          c.status === "sent" &&
          (v.mine || !v.waiter || board.me.can_supervise),
      )
      .map((c) => ({ c, v })),
  );
  const tables = board.visits.filter((v) => v.status === "waiting");
  return { calls, tables };
}

function StaffPanel({
  org,
  workspaces,
  onOrg,
}: {
  org: number;
  workspaces: Workspace[];
  onOrg: (id: number) => void;
}) {
  const { board, conn, lastOk, stale, fatal, refresh } = useBoard(org);
  const [view, setView] = useState<"map" | "list">(() => {
    try {
      return localStorage.getItem("deo-staff-view") === "map" ? "map" : "list";
    } catch {
      return "list";
    }
  });
  const [open, setOpen] = useState<number | null>(null);
  const [shiftEnd, setShiftEnd] = useState<number | null>(null);
  const [settings, setSettings] = useState(false);
  const [flash, setFlash] = useState<Set<string>>(new Set());
  const [sound, setSound] = useState(soundEnabled());
  const [audioOk, setAudioOk] = useState(audioReady());
  const seen = useRef<Set<string> | null>(null);
  const { busy, error, setError, run } = useAction();
  const [, tick] = useState(0);

  useEffect(() => {
    void ensureCsrf();
    const t = window.setInterval(() => tick((n) => n + 1), 15000);
    return () => window.clearInterval(t);
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem("deo-staff-view", view);
    } catch {
      /* not remembered */
    }
  }, [view]);
  useEffect(() => {
    const unlock = () => {
      unlockAudio();
      window.setTimeout(() => setAudioOk(audioReady()), 50);
    };
    document.addEventListener("pointerdown", unlock);
    document.addEventListener("keydown", unlock);
    return () => {
      document.removeEventListener("pointerdown", unlock);
      document.removeEventListener("keydown", unlock);
    };
  }, []);

  // New waiting tables and new/re-notified calls trigger sound + highlight.
  useEffect(() => {
    if (!board?.configured) return;
    const { calls, tables } = urgentOf(board);
    const keys = new Set([
      ...tables.map((v) => `v${v.id}`),
      ...calls.map(({ c }) => `c${c.id}:${c.notify_count}`),
    ]);
    if (seen.current) {
      const fresh = [...keys].filter((k) => !seen.current!.has(k));
      if (fresh.length) {
        beep(calls.some(({ c }) => c.escalated));
        setFlash(new Set(fresh.map((k) => k.split(":")[0])));
        window.setTimeout(() => setFlash(new Set()), 6000);
      }
    }
    seen.current = keys;
    const pending = calls.length + tables.length;
    document.title = `${pending ? `(${pending}) ` : ""}DEO TAP — панель официанта`;
  }, [board]);

  async function act(key: string, path: string, body: unknown = {}) {
    try {
      await run(key, () =>
        venueFetch(`venue/${org}/${path}`, { method: "POST", body }),
      );
    } catch (e) {
      if (e instanceof VenueError && e.code === "active_visits") {
        setError("");
        setShiftEnd((e.data?.count as number) ?? 1);
      }
    } finally {
      void refresh();
    }
  }

  if (fatal)
    return (
      <main id="main" className="ds ds-auto staff-center">
        <div className="ds-card ds-stack staff-narrow" role="alert">
          <h1>
            {fatal.status === 401
              ? "Сессия истекла"
              : "Нет доступа к заведению"}
          </h1>
          <p className="ds-muted">
            {fatal.status === 401
              ? "Войдите снова, чтобы продолжить работу."
              : fatal.message}
          </p>
          {fatal.status === 401 ? (
            <a
              className="ds-btn ds-btn-primary"
              href="/app"
              onClick={() => {
                try {
                  sessionStorage.setItem("deo_after_login", "/staff");
                } catch {
                  /* manual return */
                }
              }}
            >
              Войти
            </a>
          ) : (
            <button
              type="button"
              className="ds-btn"
              onClick={() => location.reload()}
            >
              Обновить
            </button>
          )}
        </div>
      </main>
    );
  if (!board)
    return (
      <main id="main" className="ds ds-auto staff-center" aria-busy="true">
        <p className="ds-muted" role="status">
          {conn === "offline" ? "Нет связи — повторяем…" : "Загружаем зал…"}
        </p>
      </main>
    );

  const me = board.me;
  const { calls, tables } = urgentOf(board);
  const tableName = (id: number) =>
    board.tables.find((t) => t.id === id)?.name ?? "Стол";
  const zoneName = (id: number) =>
    board.zones.find((z) => z.id === id)?.name ?? "";
  const canClaim = (v: BoardVisit) =>
    me.on_shift && (me.can_supervise || me.zone_ids.includes(v.zone_id));

  return (
    <main id="main" className="ds ds-auto staff">
      <header className="staff-top">
        <div className="staff-brand-row">
          <Brand href="/staff" suffix="Панель официанта" />
        </div>
        <div className="staff-top-row">
          <div className="staff-title">
            {workspaces.length > 1 ? (
              <label>
                <span className="ds-sr">Заведение</span>
                <select
                  className="ds-select"
                  value={org}
                  onChange={(e) => onOrg(Number(e.target.value))}
                >
                  {workspaces.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <strong>{board.organization.name}</strong>
            )}
            <span className="ds-xs ds-muted">
              {roleLabels[me.role]}
              {me.display_name ? ` · ${me.display_name}` : ""}
            </span>
          </div>
          <div className="ds-row">
            <span
              className="ds-conn"
              data-state={conn}
              role="status"
              aria-live="polite"
            >
              {conn === "offline"
                ? "Нет связи"
                : conn === "sync"
                  ? "Синхронизация"
                  : "Онлайн"}
            </span>
            <button
              type="button"
              className="ds-btn ds-btn-ghost"
              aria-label="Уведомления и звук"
              onClick={() => setSettings(true)}
            >
              <Settings2 size={20} aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="staff-top-row">
          {me.on_shift ? (
            <ActionButton
              busy={busy === "end"}
              onClick={() => act("end", "shift/end")}
            >
              Завершить смену
            </ActionButton>
          ) : (
            <ActionButton
              className="ds-btn ds-btn-primary"
              busy={busy === "start"}
              onClick={() => act("start", "shift/start")}
              disabled={!board.configured}
            >
              Начать смену
            </ActionButton>
          )}
          <span className="ds-xs ds-muted">
            {me.on_shift && me.shift_started_at
              ? `Смена с ${timeOf(me.shift_started_at)}`
              : "Вне смены — новые столы брать нельзя"}
          </span>
          <div className="staff-views" role="group" aria-label="Вид">
            <button
              type="button"
              aria-pressed={view === "map"}
              onClick={() => setView("map")}
            >
              <LayoutGrid size={16} aria-hidden="true" /> Схема зала
            </button>
            <button
              type="button"
              aria-pressed={view === "list"}
              onClick={() => setView("list")}
            >
              <List size={16} aria-hidden="true" /> Список
            </button>
          </div>
        </div>
      </header>
      <div className="staff-body ds-stack">
        {stale || conn === "offline" ? (
          <p className="ds-alert ds-alert-warn" role="status">
            Данные могли устареть
            {lastOk
              ? ` (обновлено в ${new Date(lastOk).toLocaleTimeString("ru-RU")})`
              : ""}
            . Повторяем подключение…
          </p>
        ) : null}
        {error ? (
          <p className="ds-alert ds-alert-error" role="alert">
            {error}
          </p>
        ) : null}
        {sound && !audioOk ? (
          <p className="ds-alert ds-small">
            Нажмите в любом месте страницы, чтобы браузер разрешил звуковые
            сигналы.
          </p>
        ) : null}
        {!board.configured ? (
          <div className="ds-card ds-empty">
            <h2>Заведение ещё не настроено</h2>
            <p>
              Владелец должен создать зоны и столы в кабинете: «Заведение» →
              «Зоны и столы».
            </p>
          </div>
        ) : null}
        {me.role === "waiter" && !me.zone_ids.length ? (
          <p className="ds-alert ds-alert-warn">
            Владелец ещё не назначил вам зону. Новые столы появятся после
            назначения.
          </p>
        ) : null}
        <Alerts
          board={board}
          tableName={(visitId) =>
            tableName(board.visits.find((v) => v.id === visitId)?.table_id ?? 0)
          }
          zoneName={zoneName}
        />
        {view === "map" ? (
          <MapView board={board} flash={flash} onOpen={setOpen} />
        ) : (
          <>
            <Section
              title="Новые вызовы"
              count={calls.length}
              empty="Новых вызовов нет."
            >
              {calls
                .sort((x, y) => x.c.created_at.localeCompare(y.c.created_at))
                .map(({ c, v }) => (
                  <CallRow
                    key={c.id}
                    c={c}
                    v={v}
                    table={tableName(v.table_id)}
                    zone={zoneName(v.zone_id)}
                    flash={flash.has(`c${c.id}`)}
                    busy={busy}
                    disabled={!v.waiter && !canClaim(v)}
                    onAccept={() => act(`acc-${c.id}`, `calls/${c.id}/accept`)}
                    onDone={() => act(`done-${c.id}`, `calls/${c.id}/done`)}
                    onOpen={() => setOpen(v.id)}
                  />
                ))}
            </Section>
            {(() => {
              // Accepted calls stay one tap away from "Выполнено" for the waiter who took them.
              const accepted = board.visits.flatMap((v) =>
                v.calls
                  .filter((c) => c.status === "accepted" && (v.mine || board.me.can_supervise))
                  .map((c) => ({ c, v })),
              );
              return accepted.length ? (
                <Section title="Принятые вызовы" count={accepted.length} empty="">
                  {accepted
                    .sort((x, y) => x.c.created_at.localeCompare(y.c.created_at))
                    .map(({ c, v }) => (
                      <CallRow
                        key={c.id}
                        c={c}
                        v={v}
                        table={tableName(v.table_id)}
                        zone={zoneName(v.zone_id)}
                        flash={false}
                        busy={busy}
                        disabled={false}
                        onAccept={() => undefined}
                        onDone={() => act(`done-${c.id}`, `calls/${c.id}/done`)}
                        onOpen={() => setOpen(v.id)}
                      />
                    ))}
                </Section>
              ) : null;
            })()}
            <Section
              title="Новые столы"
              count={tables.length}
              empty="Свободных столов, ожидающих официанта, нет."
            >
              {tables
                .sort((x, y) => x.opened_at.localeCompare(y.opened_at))
                .map((v) => (
                  <div
                    key={v.id}
                    className={`ds-card staff-row${flash.has(`v${v.id}`) ? " is-new" : ""}`}
                  >
                    <button
                      type="button"
                      className="staff-row-main"
                      onClick={() => setOpen(v.id)}
                    >
                      <strong>{tableName(v.table_id)}</strong>
                      <span className="ds-xs ds-muted">
                        {zoneName(v.zone_id)} · ждёт {elapsed(v.opened_at)}
                      </span>
                    </button>
                    <span className="ds-badge ds-st-wait">Ожидает</span>
                    <ActionButton
                      className="ds-btn ds-btn-primary"
                      busy={busy === `claim-${v.id}`}
                      disabled={!canClaim(v)}
                      onClick={() =>
                        act(`claim-${v.id}`, `visits/${v.id}/claim`)
                      }
                    >
                      Взять стол
                    </ActionButton>
                  </div>
                ))}
              {tables.length && !me.on_shift ? (
                <p className="ds-xs ds-muted">
                  Начните смену, чтобы брать столы.
                </p>
              ) : null}
            </Section>
            <Section
              title="Мои столы"
              count={board.visits.filter((v) => v.mine).length}
              empty="За вами пока нет столов."
            >
              {board.visits
                .filter((v) => v.mine)
                .sort((x, y) =>
                  x.last_activity_at.localeCompare(y.last_activity_at),
                )
                .map((v) => (
                  <VisitRow
                    key={v.id}
                    v={v}
                    table={tableName(v.table_id)}
                    zone={zoneName(v.zone_id)}
                    onOpen={() => setOpen(v.id)}
                  />
                ))}
            </Section>
            {me.can_supervise ? (
              <Section
                title="Все активные"
                count={
                  board.visits.filter((v) => v.status === "serving" && !v.mine)
                    .length
                }
                empty="Других обслуживаемых столов нет."
              >
                {board.visits
                  .filter((v) => v.status === "serving" && !v.mine)
                  .map((v) => (
                    <VisitRow
                      key={v.id}
                      v={v}
                      table={tableName(v.table_id)}
                      zone={zoneName(v.zone_id)}
                      onOpen={() => setOpen(v.id)}
                    />
                  ))}
              </Section>
            ) : null}
          </>
        )}
        <p className="ds-xs ds-muted staff-foot">
          Обновлено{" "}
          {lastOk ? new Date(lastOk).toLocaleTimeString("ru-RU") : "—"} ·{" "}
          <a href="/wiki/waiter-shift">Как работать в панели</a>
        </p>
      </div>
      {open ? (
        <VisitSheet
          org={org}
          visitId={open}
          board={board}
          onClose={() => setOpen(null)}
          onChanged={() => void refresh()}
        />
      ) : null}
      {shiftEnd !== null ? (
        <ShiftEndDialog
          org={org}
          board={board}
          count={shiftEnd}
          onDone={() => {
            setShiftEnd(null);
            void refresh();
          }}
        />
      ) : null}
      {settings ? (
        <NotifySettings
          org={org}
          board={board}
          sound={sound}
          onSound={(on) => {
            setSound(on);
            setSoundEnabled(on);
            if (on) {
              unlockAudio();
              beep();
            }
          }}
          onClose={() => setSettings(false)}
        />
      ) : null}
    </main>
  );
}

function Section({
  title,
  count,
  empty,
  children,
}: {
  title: string;
  count: number;
  empty: string;
  children: React.ReactNode;
}) {
  return (
    <section className="ds-stack" aria-label={title}>
      <h2 className="staff-h2">
        {title} <span className="ds-badge ds-st-free">{count}</span>
      </h2>
      {count ? children : <p className="ds-small ds-muted">{empty}</p>}
    </section>
  );
}
function CallRow({
  c,
  v,
  table,
  zone,
  flash,
  busy,
  disabled,
  onAccept,
  onDone,
  onOpen,
}: {
  c: BoardCall;
  v: BoardVisit;
  table: string;
  zone: string;
  flash: boolean;
  busy: string | null;
  disabled: boolean;
  onAccept: () => void;
  onDone: () => void;
  onOpen: () => void;
}) {
  return (
    <div
      className={`ds-card staff-row${flash ? " is-new" : ""}${c.escalated ? " is-escalated" : ""}`}
    >
      <button type="button" className="staff-row-main" onClick={onOpen}>
        <span className="ds-row">
          <CallIcon name={c.icon} />{" "}
          <strong>
            {table}: {c.name}
          </strong>
        </span>
        <span className="ds-xs ds-muted">
          {zone} · ждёт {elapsed(c.created_at)}
          {c.notify_count > 1 ? ` · напоминаний: ${c.notify_count - 1}` : ""}
          {v.waiter
            ? ` · ${v.mine ? "ваш стол" : v.waiter.name}`
            : " · стол не закреплён"}
        </span>
      </button>
      <span className={`ds-badge ${c.escalated ? "ds-st-call" : "ds-st-wait"}`}>
        {c.escalated ? "Долго ждёт" : callStatusLabels[c.status]}
      </span>
      <div className="ds-row">
        {c.status === "sent" ? (
          <ActionButton
            busy={busy === `acc-${c.id}`}
            disabled={disabled}
            onClick={onAccept}
          >
            Принять
          </ActionButton>
        ) : null}
        <ActionButton
          className="ds-btn ds-btn-primary"
          busy={busy === `done-${c.id}`}
          disabled={disabled}
          onClick={onDone}
        >
          Выполнено
        </ActionButton>
      </div>
    </div>
  );
}
function VisitRow({
  v,
  table,
  zone,
  onOpen,
}: {
  v: BoardVisit;
  table: string;
  zone: string;
  onOpen: () => void;
}) {
  const accepted = v.calls.filter((c) => c.status === "accepted");
  return (
    <button
      type="button"
      className="ds-card staff-row staff-row-btn"
      onClick={onOpen}
    >
      <span className="staff-row-main as-text">
        <strong>{table}</strong>
        <span className="ds-xs ds-muted">
          {zone} · {v.waiter?.name ?? ""} · {v.items_count} поз. ·{" "}
          {formatSom(v.total_cents)}
          {v.guest_count ? ` · гостей: ${v.guest_count}` : ""}
        </span>
      </span>
      <span className="ds-row">
        {accepted.length ? (
          <span className="ds-badge ds-st-info">
            Принято вызовов: {accepted.length}
          </span>
        ) : null}
        {v.stale ? (
          <span className="ds-badge ds-st-wait">Давно без активности</span>
        ) : (
          <span className="ds-badge ds-st-serve">Обслуживается</span>
        )}
      </span>
    </button>
  );
}

function MapView({
  board,
  flash,
  onOpen,
}: {
  board: Board;
  flash: Set<string>;
  onOpen: (id: number) => void;
}) {
  const visits = new Map(board.visits.map((v) => [v.id, v]));
  if (!board.zones.length)
    return <p className="ds-empty">Вам пока не назначены зоны.</p>;
  return (
    <div className="ds-stack">
      <p className="ds-xs ds-muted">
        Схематическое расположение по порядку столов, без реальной геометрии
        зала.
      </p>
      {board.zones.map((z) => (
        <section key={z.id} className="ds-stack" aria-label={`Зона ${z.name}`}>
          <h2 className="staff-h2">
            {z.name}{" "}
            <span className="ds-xs ds-muted">
              официантов на смене: {z.staff_on_shift}
            </span>
          </h2>
          <div className="ds-map">
            {board.tables
              .filter((t) => t.zone_id === z.id)
              .map((t) => {
                const v = t.visit_id ? visits.get(t.visit_id) : undefined;
                const call = v?.calls.find((c) => c.status === "sent");
                const state = v ? v.status : "free";
                const label = !v
                  ? "Свободен"
                  : call
                    ? `Вызов: ${call.name}`
                    : v.status === "waiting"
                      ? "Ожидает официанта"
                      : v.mine
                        ? "Мой стол"
                        : `Обслуживает ${v.waiter?.name ?? ""}`;
                const tile = (
                  <>
                    <strong>{t.name}</strong>
                    <span
                      className={`ds-badge ${!v ? "ds-st-free" : call ? "ds-st-call" : v.status === "waiting" ? "ds-st-wait" : "ds-st-serve"}`}
                    >
                      {label}
                    </span>
                    {v ? (
                      <span className="ds-xs ds-muted">
                        {elapsed(
                          call?.created_at ??
                            (v.status === "waiting"
                              ? v.opened_at
                              : (v.claimed_at ?? v.opened_at)),
                        )}
                        {v.items_count ? ` · ${formatSom(v.total_cents)}` : ""}
                      </span>
                    ) : null}
                  </>
                );
                return v ? (
                  <button
                    key={t.id}
                    type="button"
                    className={`ds-tile${flash.has(`v${v.id}`) || (call && flash.has(`c${call.id}`)) ? " is-new" : ""}${v.mine ? " is-mine" : ""}`}
                    data-state={state}
                    data-call={!!call}
                    onClick={() => onOpen(v.id)}
                    aria-label={`${t.name}: ${label}`}
                  >
                    {tile}
                  </button>
                ) : (
                  <div key={t.id} className="ds-tile is-free" data-state="free">
                    {tile}
                  </div>
                );
              })}
          </div>
        </section>
      ))}
    </div>
  );
}

function Alerts({
  board,
  tableName,
  zoneName,
}: {
  board: Board;
  tableName: (visitId: number) => string;
  zoneName: (id: number) => string;
}) {
  if (!board.alerts.length) return null;
  return (
    <section
      className="ds-stack"
      aria-label="Требует внимания"
      aria-live="polite"
    >
      {board.alerts.map((a, k) => (
        <p
          key={k}
          className={`ds-alert ${a.kind === "visit_stale" ? "ds-alert-warn" : "ds-alert-error"}`}
        >
          {a.kind === "zone_unstaffed"
            ? `В зоне «${zoneName(a.zone_id)}» нет официантов на смене, а ожидающих столов или вызовов: ${a.count}. Примите их сами или назначьте сотрудника.`
            : a.kind === "call_escalated"
              ? `${tableName(a.visit_id)}: вызов долго не принят.`
              : `${tableName(a.visit_id)}: давно нет активности. Проверьте, не пора ли завершить обслуживание.`}
        </p>
      ))}
    </section>
  );
}

function ShiftEndDialog({
  org,
  board,
  count,
  onDone,
}: {
  org: number;
  board: Board;
  count: number;
  onDone: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [to, setTo] = useState("");
  const { busy, error, run } = useAction();
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const others = board.staff_on_shift.filter(
    (s) => s.user_id !== board.me.user_id,
  );
  async function end(body: unknown) {
    try {
      await run("end", () =>
        venueFetch(`venue/${org}/shift/end`, { method: "POST", body }),
      );
      ref.current?.close();
    } catch {
      /* shown */
    }
  }
  return (
    <dialog
      ref={ref}
      className="ds-dialog"
      aria-labelledby="shift-end-title"
      onClose={onDone}
    >
      <div className="staff-sheet ds-stack">
        <h2 id="shift-end-title">Завершение смены</h2>
        <p>
          За вами {count} активных столов. Передайте их коллеге или верните в
          очередь — заказы, вызовы и история сохранятся.
        </p>
        {error ? (
          <p className="ds-alert ds-alert-error" role="alert">
            {error}
          </p>
        ) : null}
        <label className="ds-field">
          Передать коллеге
          <select
            className="ds-select"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          >
            <option value="">Выберите сотрудника на смене</option>
            {others.map((s) => (
              <option key={s.user_id} value={s.user_id}>
                {s.name} · {roleLabels[s.role]}
              </option>
            ))}
          </select>
        </label>
        {!others.length ? (
          <p className="ds-xs ds-muted">
            Сейчас на смене нет других сотрудников.
          </p>
        ) : null}
        <div className="ds-row">
          <ActionButton
            className="ds-btn ds-btn-primary"
            busy={busy === "end"}
            disabled={!to}
            onClick={() => end({ mode: "transfer", to })}
          >
            Передать коллеге
          </ActionButton>
          <ActionButton
            busy={busy === "end"}
            onClick={() => end({ mode: "release" })}
          >
            Вернуть в очередь
          </ActionButton>
          <button
            type="button"
            className="ds-btn ds-btn-ghost"
            onClick={() => ref.current?.close()}
          >
            Отмена
          </button>
        </div>
      </div>
    </dialog>
  );
}

function NotifySettings({
  org,
  board,
  sound,
  onSound,
  onClose,
}: {
  org: number;
  board: Board;
  sound: boolean;
  onSound: (on: boolean) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [key, setKey] = useState<string | null | undefined>(undefined);
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [message, setMessage] = useState("");
  const { busy, error, run } = useAction();
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  useEffect(() => {
    venueFetch<{ public_key: string | null }>("venue/push-key")
      .then(async (r) => {
        setKey(r.public_key);
        setStatus(await pushStatus(r.public_key));
      })
      .catch(() => setKey(null));
  }, []);
  const iosLike = useMemo(() => /iP(hone|ad|od)/.test(navigator.userAgent), []);
  const standalone = useMemo(
    () => matchMedia("(display-mode: standalone)").matches,
    [],
  );
  async function toggle() {
    setMessage("");
    try {
      await run("push", async () => {
        if (status === "on") await disablePush(org);
        else await enablePush(org, key!);
      });
    } catch {
      /* shown */
    }
    setStatus(await pushStatus(key ?? null));
  }
  async function test() {
    setMessage("");
    try {
      const r = await run("test", () => testPush(org));
      if (r)
        setMessage(
          r.sent
            ? `Отправлено на устройств: ${r.sent} из ${r.targets ?? r.sent}. Проверьте уведомление.`
            : "Сервер не смог доставить уведомление ни на одно ваше устройство. Включите push заново.",
        );
    } catch {
      /* shown */
    }
  }
  return (
    <dialog
      ref={ref}
      className="ds-dialog"
      aria-labelledby="notify-title"
      onClose={onClose}
    >
      <div className="staff-sheet ds-stack">
        <h2 id="notify-title">Уведомления</h2>
        <section className="ds-stack">
          <h3>Звук в открытой панели</h3>
          <button
            type="button"
            className="ds-btn"
            aria-pressed={sound}
            onClick={() => onSound(!sound)}
          >
            {sound ? (
              <Volume2 size={18} aria-hidden="true" />
            ) : (
              <VolumeX size={18} aria-hidden="true" />
            )}{" "}
            {sound ? "Звук включён" : "Звук выключен"}
          </button>
          <p className="ds-xs ds-muted">
            Сигнал звучит при новом столе и новом или повторном вызове, пока
            панель открыта. Браузер разрешает звук только после нажатия на
            страницу. Режим «Без звука» телефона может заглушить сигнал.
          </p>
        </section>
        <section className="ds-stack">
          <h3>Web Push на этом устройстве</h3>
          {key === undefined || status === null ? (
            <div className="ds-skeleton" style={{ height: 44 }} />
          ) : status === "unconfigured" ? (
            <p className="ds-alert">
              Push не настроен на сервере. Работают звук и подсветка в открытой
              панели.
            </p>
          ) : status === "unsupported" ? (
            <p className="ds-alert">
              Этот браузер не поддерживает push-уведомления.
              {iosLike && !standalone
                ? " На iPhone и iPad добавьте панель на экран «Домой» (iOS 16.4+) и откройте её оттуда."
                : ""}
            </p>
          ) : status === "denied" ? (
            <p className="ds-alert ds-alert-warn">
              Уведомления запрещены в настройках браузера для этого сайта.
              Разрешите их там и обновите страницу.
            </p>
          ) : (
            <div className="ds-row">
              <ActionButton
                className={status === "on" ? "ds-btn" : "ds-btn ds-btn-primary"}
                busy={busy === "push"}
                onClick={toggle}
              >
                {status === "on" ? (
                  <>
                    <BellOff size={18} aria-hidden="true" /> Отключить push
                  </>
                ) : (
                  <>
                    <Bell size={18} aria-hidden="true" /> Включить push на этом
                    устройстве
                  </>
                )}
              </ActionButton>
              {status === "on" ? (
                <ActionButton busy={busy === "test"} onClick={test}>
                  Проверить
                </ActionButton>
              ) : null}
            </div>
          )}
          {error ? (
            <p className="ds-alert ds-alert-error" role="alert">
              {error}
            </p>
          ) : null}
          {message ? (
            <p className="ds-alert ds-alert-ok" role="status">
              {message}
            </p>
          ) : null}
          <p className="ds-xs ds-muted">
            О новых столах и вызовах push получают сотрудники на смене в своей
            зоне; владелец и менеджер — также при эскалации или если в зоне
            никого нет. Устройство должно быть подключено к интернету. При
            закрытом браузере доставка зависит от системы и не гарантируется; на
            iOS — только из приложения на экране «Домой». Разрешение можно
            отозвать в настройках браузера. Не полагайтесь только на push —
            держите панель открытой.
          </p>
        </section>
        <button
          type="button"
          className="ds-btn"
          onClick={() => ref.current?.close()}
        >
          Готово
        </button>
      </div>
    </dialog>
  );
}
