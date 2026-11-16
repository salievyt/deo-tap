import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Minus, Plus, X } from "lucide-react";
import {
  VenueError,
  callStatusLabels,
  elapsed,
  formatSom,
  venueFetch,
  visitStatusLabels,
  type Board,
  type StaffMenu,
  type VisitDetail,
} from "../../shared/venue";
import { ActionButton, CallIcon, timeOf, useAction } from "./common";

const eventLabels: Record<string, string> = {
  visit_opened: "Гость открыл стол",
  visit_claimed: "Стол взят",
  visit_transferred: "Стол передан",
  visit_released: "Возвращён в очередь",
  visit_closed: "Обслуживание завершено",
  visit_dismissed: "Снят как ложное сканирование",
  visit_abandoned: "Снят по таймауту",
  call_created: "Новый вызов",
  call_accepted: "Вызов принят",
  call_done: "Вызов выполнен",
  call_cancelled: "Вызов отменён",
  call_renotified: "Повторное уведомление",
  call_escalated: "Эскалация менеджеру",
  item_added: "Добавлена позиция",
  item_quantity_changed: "Изменено количество",
  item_voided: "Позиция отменена",
  guest_count_set: "Указано число гостей",
};
const statusTone = {
  waiting: "ds-st-wait",
  serving: "ds-st-serve",
  closed: "ds-st-free",
  abandoned: "ds-st-free",
} as const;

export function VisitSheet({
  org,
  visitId,
  board,
  onClose,
  onChanged,
}: {
  org: number;
  visitId: number;
  board: Board;
  onClose: () => void;
  onChanged: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [detail, setDetail] = useState<VisitDetail | null>(null);
  const [loadError, setLoadError] = useState("");
  const [mode, setMode] = useState<"main" | "menu">("main");
  const [confirm, setConfirm] = useState<"force" | "dismiss" | null>(null);
  const [transferTo, setTransferTo] = useState("");
  const [guests, setGuests] = useState("");
  const { busy, error, setError, run } = useAction();
  const base = `venue/${org}`;

  const load = useCallback(async () => {
    try {
      const d = await venueFetch<VisitDetail>(`${base}/visits/${visitId}`);
      setDetail(d);
      setLoadError("");
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, [base, visitId]);
  useEffect(() => {
    void load();
  }, [load, board.version]);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);
  useEffect(() => {
    if (detail)
      setGuests(
        detail.visit.guest_count ? String(detail.visit.guest_count) : "",
      );
  }, [detail?.visit.guest_count]); // eslint-disable-line react-hooks/exhaustive-deps

  async function act(
    key: string,
    path: string,
    method: string,
    body: unknown = {},
  ) {
    try {
      const d = await run(key, () =>
        venueFetch<VisitDetail>(`${base}/${path}`, { method, body }),
      );
      if (d) setDetail(d);
      onChanged();
      return d;
    } catch (e) {
      if (e instanceof VenueError && e.code === "open_calls") {
        setError("");
        setConfirm("force");
      }
      onChanged();
      void load();
      return undefined;
    }
  }

  const v = detail?.visit;
  const activeCalls =
    detail?.calls.filter(
      (c) => c.status === "sent" || c.status === "accepted",
    ) ?? [];
  const activeItems = detail?.items.filter((i) => i.status === "active") ?? [];
  const others = board.staff_on_shift.filter(
    (s) =>
      s.user_id !== v?.waiter?.user_id &&
      (s.all_zones || (v && s.zone_ids.includes(v.zone_id))),
  );
  const canClaim =
    v?.status === "waiting" &&
    board.me.on_shift &&
    (board.me.can_supervise || board.me.zone_ids.includes(v.zone_id));
  const operate = v?.can_operate && v.status === "serving";

  return (
    <dialog
      ref={dialog}
      className="ds-dialog"
      aria-labelledby="visit-title"
      onClose={onClose}
      onCancel={onClose}
    >
      <div className="staff-sheet ds-stack">
        <div className="ds-spread">
          {mode === "menu" ? (
            <button
              type="button"
              className="ds-btn ds-btn-ghost"
              onClick={() => setMode("main")}
            >
              <ArrowLeft size={18} aria-hidden="true" /> К столу
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            className="ds-btn ds-btn-ghost"
            aria-label="Закрыть"
            onClick={() => dialog.current?.close()}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        {!detail ? (
          loadError ? (
            <p className="ds-alert ds-alert-error" role="alert">
              {loadError}
            </p>
          ) : (
            <div
              className="ds-skeleton"
              style={{ height: 120 }}
              aria-busy="true"
            />
          )
        ) : (
          <>
            <header className="ds-stack">
              <h2 id="visit-title">{v!.table_name}</h2>
              <div className="ds-row">
                <span className={`ds-badge ${statusTone[v!.status]}`}>
                  {visitStatusLabels[v!.status]}
                </span>
                <span className="ds-small ds-muted">
                  {v!.waiter
                    ? `Официант: ${v!.waiter.name}${v!.mine ? " (вы)" : ""}`
                    : "Официант не закреплён"}
                </span>
                <span className="ds-small ds-muted">
                  Открыт {timeOf(v!.opened_at)} · {elapsed(v!.opened_at)}
                </span>
              </div>
            </header>
            {error ? (
              <p className="ds-alert ds-alert-error" role="alert">
                {error}
              </p>
            ) : null}
            {mode === "menu" ? (
              <MenuPicker
                org={org}
                busy={busy}
                onAdd={(body) =>
                  act("add", `visits/${v!.id}/items`, "POST", body).then(
                    (d) => {
                      if (d) setMode("main");
                      return d;
                    },
                  )
                }
              />
            ) : (
              <>
                {v!.status === "waiting" ? (
                  <div className="ds-stack">
                    {canClaim ? (
                      <ActionButton
                        className="ds-btn ds-btn-primary ds-btn-lg"
                        busy={busy === "claim"}
                        onClick={() =>
                          act("claim", `visits/${v!.id}/claim`, "POST")
                        }
                      >
                        Взять стол
                      </ActionButton>
                    ) : (
                      <p className="ds-alert ds-small">
                        {board.me.on_shift
                          ? "Стол не в вашей зоне."
                          : "Начните смену, чтобы взять стол."}
                      </p>
                    )}
                    {confirm === "dismiss" ? (
                      <div
                        className="ds-alert ds-alert-warn ds-stack"
                        role="alertdialog"
                        aria-label="Подтверждение"
                      >
                        <p>
                          Снять стол как ложное сканирование? Стол станет
                          свободным.
                        </p>
                        <div className="ds-row">
                          <ActionButton
                            className="ds-btn ds-btn-danger"
                            busy={busy === "dismiss"}
                            onClick={() =>
                              act(
                                "dismiss",
                                `visits/${v!.id}/close`,
                                "POST",
                              ).then(() => setConfirm(null))
                            }
                          >
                            Снять
                          </ActionButton>
                          <button
                            type="button"
                            className="ds-btn"
                            onClick={() => setConfirm(null)}
                          >
                            Отмена
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="ds-btn ds-btn-ghost"
                        onClick={() => setConfirm("dismiss")}
                      >
                        Снять (ложное сканирование)
                      </button>
                    )}
                  </div>
                ) : null}

                {activeCalls.length ? (
                  <section className="ds-stack" aria-label="Активные вызовы">
                    <h3>Вызовы</h3>
                    {activeCalls.map((c) => (
                      <div key={c.id} className="ds-card staff-call ds-spread">
                        <span className="ds-row">
                          <CallIcon name={c.icon} /> <strong>{c.name}</strong>{" "}
                          <span
                            className={`ds-badge ${c.status === "sent" ? "ds-st-call" : "ds-st-info"}`}
                          >
                            {callStatusLabels[c.status]}
                          </span>{" "}
                          <span className="ds-xs ds-muted">
                            {elapsed(c.created_at)}
                            {c.escalated ? " · эскалация" : ""}
                          </span>
                        </span>
                        <span className="ds-row">
                          {c.status === "sent" ? (
                            <ActionButton
                              busy={busy === `acc-${c.id}`}
                              onClick={() =>
                                act(
                                  `acc-${c.id}`,
                                  `calls/${c.id}/accept`,
                                  "POST",
                                )
                              }
                            >
                              Принять
                            </ActionButton>
                          ) : null}
                          <ActionButton
                            className="ds-btn ds-btn-primary"
                            busy={busy === `done-${c.id}`}
                            onClick={() =>
                              act(`done-${c.id}`, `calls/${c.id}/done`, "POST")
                            }
                          >
                            Выполнено
                          </ActionButton>
                        </span>
                      </div>
                    ))}
                  </section>
                ) : null}

                {v!.status !== "waiting" ? (
                  <section className="ds-stack" aria-label="Счёт">
                    <div className="ds-spread">
                      <h3>Счёт</h3>
                      {operate ? (
                        <button
                          type="button"
                          className="ds-btn ds-btn-primary"
                          onClick={() => setMode("menu")}
                        >
                          <Plus size={18} aria-hidden="true" /> Добавить из меню
                        </button>
                      ) : null}
                    </div>
                    {activeItems.length === 0 ? (
                      <p className="ds-muted ds-small">
                        Позиции ещё не добавлены.
                      </p>
                    ) : (
                      <ul className="staff-items">
                        {activeItems.map((i) => (
                          <li key={i.id}>
                            <div className="staff-item-title">
                              <strong>{i.title}</strong>
                              <span className="ds-xs ds-muted ds-num">
                                {formatSom(i.unit_price_cents)} × {i.quantity}
                              </span>
                            </div>
                            {operate ? (
                              <div className="ds-row">
                                <ActionButton
                                  aria-label={`Уменьшить: ${i.title}`}
                                  busy={busy === `q-${i.id}-`}
                                  disabled={i.quantity <= 1}
                                  onClick={() =>
                                    act(
                                      `q-${i.id}-`,
                                      `items/${i.id}`,
                                      "PATCH",
                                      {
                                        quantity: i.quantity - 1,
                                        if_updated_at: i.updated_at,
                                      },
                                    )
                                  }
                                >
                                  <Minus size={16} aria-hidden="true" />
                                </ActionButton>
                                <span className="ds-num staff-qty">
                                  {i.quantity}
                                </span>
                                <ActionButton
                                  aria-label={`Увеличить: ${i.title}`}
                                  busy={busy === `q-${i.id}+`}
                                  disabled={i.quantity >= 99}
                                  onClick={() =>
                                    act(
                                      `q-${i.id}+`,
                                      `items/${i.id}`,
                                      "PATCH",
                                      {
                                        quantity: i.quantity + 1,
                                        if_updated_at: i.updated_at,
                                      },
                                    )
                                  }
                                >
                                  <Plus size={16} aria-hidden="true" />
                                </ActionButton>
                                <ActionButton
                                  className="ds-btn ds-btn-ghost ds-btn-danger"
                                  busy={busy === `void-${i.id}`}
                                  onClick={() =>
                                    act(
                                      `void-${i.id}`,
                                      `items/${i.id}/void`,
                                      "POST",
                                      { reason: "" },
                                    )
                                  }
                                >
                                  Отменить позицию
                                </ActionButton>
                              </div>
                            ) : null}
                            <span className="ds-num staff-line">
                              {formatSom(i.total_cents)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="ds-spread staff-total">
                      <strong>Итого</strong>
                      <strong className="ds-num">
                        {formatSom(detail.bill.total_cents)}
                      </strong>
                    </div>
                    <div className="ds-stack">
                      <form
                        className="ds-row"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const n = Number(guests);
                          act("guests", `visits/${v!.id}`, "PATCH", {
                            guest_count: guests ? n : null,
                          });
                        }}
                      >
                        <label className="ds-field staff-guests">
                          Гостей
                          <input
                            className="ds-input"
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={50}
                            value={guests}
                            disabled={!v!.can_operate || !!v!.closed_at}
                            onChange={(e) => setGuests(e.target.value)}
                          />
                        </label>
                        {v!.can_operate && !v!.closed_at ? (
                          <ActionButton type="submit" busy={busy === "guests"}>
                            Разделить поровну
                          </ActionButton>
                        ) : null}
                      </form>
                      {detail.bill.shares ? (
                        <ol className="staff-shares" aria-label="Доли">
                          {detail.bill.shares.map((s, k) => (
                            <li key={k}>
                              <span>Гость {k + 1}</span>
                              <span className="ds-num">{formatSom(s)}</span>
                            </li>
                          ))}
                        </ol>
                      ) : null}
                      <p className="ds-xs ds-muted">
                        Равные доли в тыйынах: первые доли больше на 1 тыйын,
                        если сумма не делится. Это расчёт, а не оплата.
                      </p>
                    </div>
                  </section>
                ) : null}

                {operate ? (
                  <section className="ds-stack" aria-label="Управление столом">
                    <h3>Обслуживание</h3>
                    <div className="ds-row">
                      <label className="ds-field staff-transfer">
                        <span>Передать коллеге</span>
                        <select
                          className="ds-select"
                          value={transferTo}
                          onChange={(e) => setTransferTo(e.target.value)}
                        >
                          <option value="">Выберите сотрудника на смене</option>
                          {others.map((s) => (
                            <option key={s.user_id} value={s.user_id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <ActionButton
                        busy={busy === "transfer"}
                        disabled={!transferTo}
                        onClick={() =>
                          act("transfer", `visits/${v!.id}/transfer`, "POST", {
                            to: transferTo,
                          }).then(() => setTransferTo(""))
                        }
                      >
                        Передать
                      </ActionButton>
                    </div>
                    <div className="ds-row">
                      <ActionButton
                        busy={busy === "release"}
                        onClick={() =>
                          act("release", `visits/${v!.id}/release`, "POST")
                        }
                      >
                        Вернуть в очередь
                      </ActionButton>
                      <ActionButton
                        className="ds-btn ds-btn-primary"
                        busy={busy === "close"}
                        onClick={() =>
                          act("close", `visits/${v!.id}/close`, "POST", {})
                        }
                      >
                        Завершить обслуживание
                      </ActionButton>
                    </div>
                    {confirm === "force" ? (
                      <div
                        className="ds-alert ds-alert-warn ds-stack"
                        role="alertdialog"
                        aria-label="Подтверждение закрытия"
                      >
                        <p>
                          Есть незавершённые вызовы. Всё равно завершить?
                          Незавершённые вызовы будут отменены.
                        </p>
                        <div className="ds-row">
                          <ActionButton
                            className="ds-btn ds-btn-danger"
                            busy={busy === "force"}
                            onClick={() =>
                              act("force", `visits/${v!.id}/close`, "POST", {
                                force: true,
                              }).then(() => setConfirm(null))
                            }
                          >
                            Завершить и отменить вызовы
                          </ActionButton>
                          <button
                            type="button"
                            className="ds-btn"
                            onClick={() => setConfirm(null)}
                          >
                            Отмена
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </section>
                ) : null}
                {v!.closed_at ? (
                  <p className="ds-alert ds-alert-ok" role="status">
                    Посещение завершено в {timeOf(v!.closed_at)}.
                  </p>
                ) : null}

                <details className="staff-events">
                  <summary>История стола ({detail.events.length})</summary>
                  <ol>
                    {detail.events.map((e) => (
                      <li key={e.id}>
                        <span className="ds-num ds-xs ds-muted">
                          {timeOf(e.created_at)}
                        </span>{" "}
                        {eventLabels[e.kind] ?? e.kind}
                        {typeof e.data.title === "string"
                          ? `: ${e.data.title}`
                          : ""}
                        {typeof e.data.type === "string"
                          ? `: ${e.data.type}`
                          : ""}
                        {e.actor ? ` — ${e.actor.name}` : ""}
                      </li>
                    ))}
                  </ol>
                </details>
              </>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}

let menuCache: { org: number; menu: StaffMenu["menu"] } | null = null;
function MenuPicker({
  org,
  busy,
  onAdd,
}: {
  org: number;
  busy: string | null;
  onAdd: (body: unknown) => Promise<unknown>;
}) {
  const [menu, setMenu] = useState<StaffMenu["menu"] | undefined>(
    menuCache?.org === org ? menuCache.menu : undefined,
  );
  const [error, setError] = useState("");
  const [pick, setPick] = useState<{ c: number; i: number } | null>(null);
  const [qty, setQty] = useState(1);
  const [query, setQuery] = useState("");
  const load = useCallback(() => {
    setError("");
    venueFetch<StaffMenu>(`venue/${org}/menu`)
      .then((r) => {
        menuCache = { org, menu: r.menu };
        setMenu(r.menu);
      })
      .catch((e: Error) => setError(e.message));
  }, [org]);
  useEffect(() => {
    if (menu === undefined) load();
  }, [load, menu]);
  if (error)
    return (
      <p className="ds-alert ds-alert-error" role="alert">
        {error}{" "}
        <button type="button" className="ds-btn" onClick={load}>
          Повторить
        </button>
      </p>
    );
  if (menu === undefined)
    return (
      <div className="ds-skeleton" style={{ height: 160 }} aria-busy="true" />
    );
  if (!menu)
    return (
      <p className="ds-empty">
        К заведению не привязано опубликованное меню. Владелец выбирает его в
        кабинете: «Заведение» → «Настройки».
      </p>
    );
  const item = pick ? menu.categories[pick.c]?.items[pick.i] : null;
  const q = query.trim().toLocaleLowerCase();
  async function add() {
    if (!pick || !item) return;
    try {
      await onAdd({
        category: pick.c,
        item: pick.i,
        quantity: qty,
        expect_title: item.title,
        expect_price_cents: item.price_cents,
      });
    } finally {
      // A changed menu (409) means indices may have moved: reload it.
      menuCache = null;
      setPick(null);
      setQty(1);
      load();
    }
  }
  return (
    <section className="ds-stack" aria-label="Меню">
      <h3>{menu.title}</h3>
      <input
        className="ds-input"
        type="search"
        placeholder="Найти позицию"
        aria-label="Найти позицию"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {item ? (
        <div className="ds-card ds-stack staff-pick" aria-live="polite">
          <div className="ds-spread">
            <strong>{item.title}</strong>
            <span className="ds-num">{formatSom(item.price_cents)}</span>
          </div>
          <div className="ds-row" role="group" aria-label="Количество">
            <button
              type="button"
              className="ds-btn"
              aria-label="Меньше"
              disabled={qty <= 1}
              onClick={() => setQty(qty - 1)}
            >
              <Minus size={16} aria-hidden="true" />
            </button>
            <span className="ds-num staff-qty">{qty}</span>
            <button
              type="button"
              className="ds-btn"
              aria-label="Больше"
              disabled={qty >= 99}
              onClick={() => setQty(qty + 1)}
            >
              <Plus size={16} aria-hidden="true" />
            </button>
            <span className="ds-num ds-muted">
              = {formatSom(item.price_cents * qty)}
            </span>
          </div>
          <div className="ds-row">
            <ActionButton
              className="ds-btn ds-btn-primary"
              busy={busy === "add"}
              onClick={add}
            >
              Добавить в счёт
            </ActionButton>
            <button
              type="button"
              className="ds-btn"
              onClick={() => setPick(null)}
            >
              Отмена
            </button>
          </div>
        </div>
      ) : null}
      {menu.categories.map((c, ci) => {
        const items = c.items
          .map((i, ii) => ({ i, ii }))
          .filter(({ i }) => !q || i.title.toLocaleLowerCase().includes(q));
        if (!items.length) return null;
        return (
          <div key={ci} className="ds-stack">
            <h4 className="ds-small ds-muted staff-cat">{c.title}</h4>
            <ul className="staff-menu">
              {items.map(({ i, ii }) => (
                <li key={ii}>
                  <button
                    type="button"
                    className="ds-btn staff-menu-item"
                    disabled={!i.available}
                    aria-pressed={pick?.c === ci && pick?.i === ii}
                    onClick={() => {
                      setPick({ c: ci, i: ii });
                      setQty(1);
                    }}
                  >
                    <span>
                      {i.title}
                      {!i.available ? " — нет в наличии" : ""}
                    </span>
                    <span className="ds-num">{formatSom(i.price_cents)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
