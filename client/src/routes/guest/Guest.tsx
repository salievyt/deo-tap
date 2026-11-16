import { useCallback, useEffect, useRef, useState } from "react";
import { Brand } from "../../shared/Brand";
import { Minus, Plus, RotateCcw, Search, WifiOff } from "lucide-react";
import {
  VENUE_POLL,
  VenueError,
  callStatusLabels,
  elapsed,
  formatSom,
  venueFetch,
  type GuestCall,
  type GuestMenu,
  type GuestState,
} from "../../shared/venue";
import { ActionButton, CallIcon, timeOf, useAction } from "../staff/common";
import "./guest.css";

type Tab = "service" | "menu" | "bill";
type Fatal = { title: string; text: string } | null;

function fatalFor(error: unknown): Fatal {
  if (!(error instanceof VenueError)) return null;
  if (error.status === 404)
    return {
      title: "Стол не найден",
      text: "Ссылка устарела или QR-код повреждён. Попросите персонал проверить QR-код или NFC-метку на столе.",
    };
  if (error.code === "venue_not_enabled")
    return {
      title: "Скоро заработает",
      text: "Вызов официанта через DEO TAP в этом заведении ещё подключается. Пожалуйста, обратитесь к персоналу.",
    };
  if (error.status === 402)
    return {
      title: "Обращения временно недоступны",
      text: "Заведение временно не принимает обращения через DEO TAP. Обратитесь к персоналу.",
    };
  return null;
}

export default function Guest({ token }: { token: string | null }) {
  const base = `guest/${token}`;
  const [state, setState] = useState<GuestState | null>(null);
  const [fatal, setFatal] = useState<Fatal>(null);
  const [offline, setOffline] = useState(false);
  const [tab, setTab] = useState<Tab>("service");
  const [guests, setGuests] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const { busy, error, setError, run } = useAction();
  const inFlight = useRef(false);
  const failures = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const guestsRef = useRef<number | null>(null);
  guestsRef.current = guests;
  const opened = useRef(false);

  const schedule = useCallback((fn: () => void) => {
    window.clearTimeout(timer.current);
    const hidden = document.visibilityState === "hidden";
    const baseDelay = hidden
      ? VENUE_POLL.guest_hidden
      : VENUE_POLL.guest_active;
    const delay = failures.current
      ? Math.min(VENUE_POLL.backoff_max, baseDelay * 2 ** failures.current)
      : baseDelay;
    timer.current = window.setTimeout(fn, delay);
  }, []);

  const sync = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      let next: GuestState;
      if (!opened.current) {
        next = await venueFetch<GuestState>(`${base}/visit`, {
          method: "POST",
          body: {},
          guest: true,
        });
        opened.current = true;
      } else {
        const g = guestsRef.current;
        next = await venueFetch<GuestState>(
          // visible=1 marks real presence; a hidden tab does not keep a false scan alive.
          `${base}/state?visible=${document.visibilityState === "visible" ? 1 : 0}${g ? `&guests=${g}` : ""}`,
          { guest: true },
        );
      }
      setState(next);
      setOffline(false);
      failures.current = 0;
    } catch (e) {
      const f = fatalFor(e);
      if (f) {
        setFatal(f);
        return;
      }
      if (e instanceof VenueError && e.status === 429)
        failures.current = Math.max(failures.current, 3);
      else failures.current = Math.min(failures.current + 1, 6);
      if (e instanceof VenueError && e.offline) setOffline(true);
      else if (e instanceof VenueError) setError(e.message);
    } finally {
      inFlight.current = false;
    }
    schedule(() => void sync());
  }, [base, schedule, setError]);

  useEffect(() => {
    void sync();
    const wake = () => {
      if (document.visibilityState === "visible") {
        failures.current = 0;
        void sync();
      }
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    const clock = window.setInterval(() => setNow(Date.now()), 15000);
    return () => {
      window.clearTimeout(timer.current);
      window.clearInterval(clock);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
    };
  }, [sync]);

  useEffect(() => {
    if (state)
      document.title = `${state.table.name} · ${state.organization.name}`;
  }, [state]);

  async function act(key: string, path: string, body: unknown = {}) {
    try {
      const next = await run(key, () =>
        venueFetch<GuestState>(path, { method: "POST", body, guest: true }),
      );
      if (next) setState(next);
    } catch (e) {
      const f = fatalFor(e);
      if (f) setFatal(f);
      else if (e instanceof VenueError && e.status === 410) void sync();
    }
  }
  async function restart() {
    await act("restart", `${base}/visit`, { restart: true });
  }
  async function changeGuests(value: number) {
    const n = Math.max(1, Math.min(50, value));
    setGuests(n);
    guestsRef.current = n;
    try {
      const next = await venueFetch<GuestState>(`${base}/state?guests=${n}`, {
        guest: true,
      });
      setState(next);
    } catch (e) {
      if (e instanceof VenueError && e.offline) setOffline(true);
    }
  }

  if (fatal)
    return (
      <main id="main" className="ds ds-auto guest">
        <div className="guest-wrap">
          <div className="ds-card ds-stack" role="alert">
            <h1>{fatal.title}</h1>
            <p className="ds-muted">{fatal.text}</p>
          </div>
        </div>
      </main>
    );
  if (!state)
    return (
      <main id="main" className="ds ds-auto guest" aria-busy="true">
        <div className="guest-wrap ds-stack">
          <div className="ds-skeleton" style={{ height: 28, width: "60%" }} />
          <div className="ds-skeleton" style={{ height: 64 }} />
          <div className="ds-skeleton" style={{ height: 64 }} />
          <p className="ds-muted ds-small" role="status">
            {offline ? "Нет связи — повторяем…" : "Открываем стол…"}
          </p>
        </div>
      </main>
    );

  const visit = state.visit;
  const finished = visit && !visit.open;
  return (
    <main id="main" className="ds ds-auto guest">
      <div className="guest-wrap">
        <header className="guest-head">
          <p className="ds-eyebrow">{state.organization.name}</p>
          <h1>{state.table.name}</h1>
        </header>
        {offline ? (
          <p className="ds-alert ds-alert-warn guest-conn" role="status">
            <WifiOff size={16} aria-hidden="true" /> Нет связи — повторяем…
            Показаны последние полученные данные.
          </p>
        ) : null}
        {error ? (
          <p className="ds-alert ds-alert-error" role="alert">
            {error}
          </p>
        ) : null}
        {finished ? (
          <section
            className="ds-card ds-stack guest-finished"
            aria-live="polite"
          >
            <h2>Обслуживание завершено. Спасибо!</h2>
            <p className="ds-muted">
              Стол закрыт сотрудником
              {visit.closed_at ? ` в ${timeOf(visit.closed_at)}` : ""}. Если вы
              всё ещё за этим столом, начните новое обслуживание.
            </p>
            <ActionButton
              className="ds-btn ds-btn-primary ds-btn-lg ds-btn-block"
              busy={busy === "restart"}
              onClick={restart}
            >
              <RotateCcw size={18} aria-hidden="true" /> Я за этим столом —
              начать заново
            </ActionButton>
          </section>
        ) : (
          <>
            <VisitStatus state={state} now={now} />
            <nav className="guest-tabs" aria-label="Разделы">
              {(
                [
                  ["service", "Обслуживание"],
                  ["menu", "Меню"],
                  ["bill", "Счёт"],
                ] as [Tab, string][]
              )
                .filter(([t]) => t !== "menu" || state.has_menu)
                .map(([t, label]) => (
                  <button
                    key={t}
                    type="button"
                    aria-current={tab === t ? "page" : undefined}
                    onClick={() => setTab(t)}
                  >
                    {label}
                  </button>
                ))}
            </nav>
            {tab === "service" ? (
              <Service
                state={state}
                busy={busy}
                now={now}
                onCall={(id) =>
                  act(`call-${id}`, `${base}/calls`, { call_type_id: id })
                }
                onCancel={(id) =>
                  act(`cancel-${id}`, `${base}/calls/${id}/cancel`)
                }
              />
            ) : null}
            {tab === "menu" ? <MenuView base={base} /> : null}
            {tab === "bill" ? (
              <BillView state={state} guests={guests} onGuests={changeGuests} />
            ) : null}
          </>
        )}
        <footer className="guest-foot ds-xs ds-muted">
          <Brand />
          <span>Сервис вызова персонала. Оплата производится в заведении.</span>
        </footer>
      </div>
    </main>
  );
}

function VisitStatus({ state, now }: { state: GuestState; now: number }) {
  const v = state.visit;
  if (!v)
    return (
      <p className="ds-alert ds-alert-warn" role="status">
        Браузер не сохранил данные стола. Разрешите cookies для этого сайта (или
        выйдите из режима «Инкогнито») и отсканируйте QR-код ещё раз.
      </p>
    );
  return (
    <section className="ds-card guest-status" aria-live="polite">
      {v.status === "serving" ? (
        <>
          <span className="ds-badge ds-st-serve">Обслуживается</span>
          <p>Вас обслуживает {v.waiter_name ?? "официант"}.</p>
        </>
      ) : (
        <>
          <span className="ds-badge ds-st-wait">Ожидаем официанта</span>
          <p>
            Персонал видит ваш стол. Ожидание: {elapsed(v.opened_at, now)}. Если
            нужно, позовите официанта кнопкой ниже.
          </p>
        </>
      )}
    </section>
  );
}

function callTone(c: GuestCall) {
  return c.status === "sent"
    ? "ds-st-wait"
    : c.status === "accepted"
      ? "ds-st-info"
      : c.status === "done"
        ? "ds-st-serve"
        : "ds-st-free";
}
function Service({
  state,
  busy,
  now,
  onCall,
  onCancel,
}: {
  state: GuestState;
  busy: string | null;
  now: number;
  onCall: (id: number) => void;
  onCancel: (id: number) => void;
}) {
  const active = (typeId: number) =>
    state.calls.find(
      (c) =>
        c.type_id === typeId &&
        (c.status === "sent" || c.status === "accepted"),
    );
  const history = state.calls
    .filter((c) => c.status === "done" || c.status === "cancelled")
    .slice(0, 5);
  return (
    <section className="ds-stack" aria-label="Обращения">
      {state.call_types.length === 0 ? (
        <p className="ds-empty">Заведение пока не настроило обращения.</p>
      ) : null}
      {state.call_types.map((t) => {
        const call = active(t.id);
        if (!call)
          return (
            <ActionButton
              key={t.id}
              className="ds-btn ds-btn-lg ds-btn-block guest-call"
              busy={busy === `call-${t.id}`}
              onClick={() => onCall(t.id)}
            >
              <CallIcon name={t.icon} size={22} /> {t.name}
            </ActionButton>
          );
        return (
          <div
            key={t.id}
            className="ds-card guest-active ds-pop"
            aria-live="polite"
          >
            <div className="ds-spread">
              <span className="ds-row">
                <CallIcon name={t.icon} /> <strong>{t.name}</strong>
              </span>
              <span className={`ds-badge ${callTone(call)}`}>
                {callStatusLabels[call.status]}
              </span>
            </div>
            <p className="ds-small ds-muted">
              {call.status === "sent"
                ? `Отправлено ${elapsed(call.created_at, now)} назад. Сотрудник ещё не принял вызов.`
                : `Сотрудник принял вызов в ${timeOf(call.accepted_at!)} и подойдёт к вам.`}
            </p>
            {call.delayed ? (
              <p className="ds-alert ds-alert-warn ds-small">
                Ожидание дольше обычного. Сотрудники получили повторное
                уведомление.
              </p>
            ) : null}
            {call.status === "sent" ? (
              <ActionButton
                className="ds-btn ds-btn-ghost"
                busy={busy === `cancel-${call.id}`}
                onClick={() => onCancel(call.id)}
              >
                Отменить
              </ActionButton>
            ) : null}
          </div>
        );
      })}
      {history.length ? (
        <div className="ds-stack">
          <h2 className="ds-small ds-muted">Недавние обращения</h2>
          <ul className="guest-history">
            {history.map((c) => (
              <li key={c.id}>
                <span>
                  {c.name} · {timeOf(c.created_at)}
                </span>
                <span className={`ds-badge ${callTone(c)}`}>
                  {callStatusLabels[c.status]}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

type Lang = "ru" | "kg" | "en";
function MenuView({ base }: { base: string }) {
  const [menu, setMenu] = useState<GuestMenu["menu"] | undefined>(undefined);
  const [failed, setFailed] = useState("");
  const [lang, setLang] = useState<Lang>("ru");
  const [query, setQuery] = useState("");
  const load = useCallback(() => {
    setFailed("");
    venueFetch<GuestMenu>(`${base}/menu`, { guest: true })
      .then((r) => setMenu(r.menu))
      .catch((e: Error) => setFailed(e.message));
  }, [base]);
  useEffect(load, [load]);
  if (failed)
    return (
      <div className="ds-alert ds-alert-error" role="alert">
        {failed}{" "}
        <button type="button" className="ds-btn" onClick={load}>
          Повторить
        </button>
      </div>
    );
  if (menu === undefined)
    return (
      <div className="ds-stack" aria-busy="true">
        <div className="ds-skeleton" style={{ height: 80 }} />
        <div className="ds-skeleton" style={{ height: 80 }} />
      </div>
    );
  if (!menu) return <p className="ds-empty">Меню пока не опубликовано.</p>;
  const pick = (o: object, f: string) => {
    const r = o as Record<string, unknown>;
    return String((lang === "ru" ? r[f] : r[`${f}_${lang}`]) || r[f] || "");
  };
  const q = query.trim().toLocaleLowerCase();
  const cats = menu.categories
    .map((c) => ({
      c,
      items: c.items.filter(
        (i) =>
          !q ||
          `${pick(i, "title")} ${pick(i, "description")}`
            .toLocaleLowerCase()
            .includes(q),
      ),
    }))
    .filter((x) => x.items.length);
  return (
    <section className="ds-stack" aria-label="Меню">
      <div className="ds-spread">
        <h2>{pick(menu, "title")}</h2>
        <div className="guest-langs" role="group" aria-label="Язык меню">
          {(["ru", "kg", "en"] as Lang[]).map((l) => (
            <button
              key={l}
              type="button"
              aria-pressed={lang === l}
              onClick={() => setLang(l)}
            >
              {l.toUpperCase()}
            </button>
          ))}
        </div>
      </div>
      <label className="ds-field guest-search">
        <span className="ds-sr">Поиск по меню</span>
        <Search size={18} aria-hidden="true" />
        <input
          className="ds-input"
          type="search"
          placeholder="Поиск по меню"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <p className="ds-xs ds-muted">
        Заказ принимает официант. Позовите его кнопкой на вкладке
        «Обслуживание».
      </p>
      {cats.length === 0 ? (
        <p className="ds-empty" role="status">
          Ничего не найдено.
        </p>
      ) : null}
      {cats.map(({ c, items }, ci) => (
        <div key={ci} className="ds-stack">
          <h3>{pick(c, "title")}</h3>
          {items.map((i, ii) => (
            <article
              key={ii}
              className={`ds-card guest-dish${i.available ? "" : " is-off"}`}
            >
              {i.image_url ? (
                <img
                  src={i.image_url}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                />
              ) : null}
              <div className="ds-stack">
                <div className="ds-spread">
                  <strong>{pick(i, "title")}</strong>
                  <span className="ds-num guest-price">
                    {i.price.replace(/\.00$/, "").replace(".", ",")} сом
                  </span>
                </div>
                {pick(i, "description") ? (
                  <p className="ds-small ds-muted">{pick(i, "description")}</p>
                ) : null}
                {!i.available ? (
                  <span className="ds-badge ds-st-free">Нет в наличии</span>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      ))}
    </section>
  );
}

function BillView({
  state,
  guests,
  onGuests,
}: {
  state: GuestState;
  guests: number | null;
  onGuests: (n: number) => void;
}) {
  const bill = state.bill;
  if (!bill) return null;
  const count = guests ?? bill.guests ?? 2;
  return (
    <section className="ds-stack" aria-label="Счёт">
      <div className="ds-card ds-stack">
        <h2>Счёт</h2>
        {bill.items.length === 0 ? (
          <p className="ds-muted">Официант ещё не добавил позиции.</p>
        ) : (
          <ul className="guest-bill">
            {bill.items.map((i, k) => (
              <li key={k}>
                <span>
                  {i.title} × {i.quantity}
                </span>
                <span className="ds-num">{formatSom(i.total_cents)}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="ds-spread guest-total">
          <strong>Итого</strong>
          <strong className="ds-num">{formatSom(bill.total_cents)}</strong>
        </div>
        <p className="ds-xs ds-muted">
          Счёт формирует официант. Если сумма не совпадает с заказом, позовите
          официанта.
        </p>
      </div>
      <div className="ds-card ds-stack">
        <h2>Разделить поровну</h2>
        <div className="ds-row" role="group" aria-label="Количество гостей">
          <button
            type="button"
            className="ds-btn"
            aria-label="Меньше гостей"
            onClick={() => onGuests(count - 1)}
            disabled={count <= 1}
          >
            <Minus size={18} aria-hidden="true" />
          </button>
          <span className="guest-count ds-num" aria-live="polite">
            {count}{" "}
            {count % 10 === 1 && count % 100 !== 11
              ? "гость"
              : count % 10 >= 2 &&
                  count % 10 <= 4 &&
                  (count % 100 < 12 || count % 100 > 14)
                ? "гостя"
                : "гостей"}
          </span>
          <button
            type="button"
            className="ds-btn"
            aria-label="Больше гостей"
            onClick={() => onGuests(count + 1)}
            disabled={count >= 50}
          >
            <Plus size={18} aria-hidden="true" />
          </button>
          {guests === null ? (
            <button
              type="button"
              className="ds-btn ds-btn-primary"
              onClick={() => onGuests(count)}
            >
              Рассчитать
            </button>
          ) : null}
        </div>
        {bill.shares ? (
          <ol className="guest-shares" aria-live="polite">
            {bill.shares.map((s, k) => (
              <li key={k}>
                <span>Гость {k + 1}</span>
                <span className="ds-num">{formatSom(s)}</span>
              </li>
            ))}
          </ol>
        ) : null}
        <p className="ds-xs ds-muted">
          Доли считаются в тыйынах; если сумма не делится ровно, первые доли
          больше на 1 тыйын, и сумма долей точно равна итогу. Это расчёт, а не
          оплата: DEO TAP не принимает деньги, оплатите счёт в заведении.
        </p>
      </div>
    </section>
  );
}
