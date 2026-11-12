import { useEffect, useState } from "react";
import { CalendarDays, ShieldCheck, X } from "lucide-react";
import { FEATURES, LIMITS, type FeatureKey } from "../../../../shared/plan-policy.js";
import { type Plan } from "./PlanEditor";
import { api } from "../../shared/api";
import { businessDetails } from "../../shared/businessDetails";
import {
  subscriptionQuote,
  type SubscriptionQuote,
} from "../../../../shared/subscription-pricing.js";
import "./subscription.css";
export type Subscription = {
  user_id: string;
  email: string;
  plan: "basic" | "smart" | "business";
  status: "trial" | "active" | "suspended" | "expired" | "exempt";
  stored_status: "trial" | "active" | "suspended";
  expires_at: string | null;
  can_manage: boolean;
  updated_at: string | null;
  billing: SubscriptionQuote | null;
  quotes: SubscriptionQuote[];
  plan_name: string;
  plan_description: string;
  monthly_price_cents: number | null;
  features: Record<FeatureKey, boolean>;
  feature_overrides: Partial<Record<FeatureKey, boolean>>;
  limits: Record<string, number>;
};
export const planNames = {
  basic: "Basic",
  smart: "Smart",
  business: "Business",
};
export const subscriptionStatuses = {
  trial: "Пробный доступ",
  active: "Активна",
  suspended: "Приостановлена",
  expired: "Срок истёк",
  exempt: "Постоянный доступ",
};
export function subscriptionDate(value: string | null) {
  return value
    ? new Date(value).toLocaleString("ru-RU")
    : "Без ограничения срока";
}
function money(cents: number) {
  return (
    new Intl.NumberFormat("ru-RU", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(cents / 100) + " сом"
  );
}
export function SubscriptionView({
  subscription,
  onRefresh,
}: {
  subscription: Subscription | null;
  onRefresh: () => Promise<void>;
}) {
  const [period, setPeriod] = useState<"monthly" | "yearly">("yearly");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  if (!subscription) return <p role="status">Загружаем подписку…</p>;
  const quote = subscription.quotes.find((q) => q.period === period);
  const inquiry = `Здравствуйте! Хочу ${subscription.status === "trial" ? "подключить" : "продлить"} подписку DEO TAP. Тариф: ${subscription.plan_name || planNames[subscription.plan]}. Период: ${period === "yearly" ? "год со скидкой 20%" : "месяц"}.${quote ? ` Итог: ${money(quote.total_cents)}.` : " Прошу согласовать стоимость."} ID аккаунта: ${subscription.user_id}`;
  return (
    <section className="subscription-view">
      <div className="cell subscription-summary">
        <ShieldCheck size={28} />
        <div>
          <span className="eyebrow">ВАША ПОДПИСКА</span>
          <h2>{subscription.plan_name || planNames[subscription.plan]}</h2>
          <span
            className={`badge ${subscription.can_manage ? "active" : "draft"}`}
          >
            {subscriptionStatuses[subscription.status]}
          </span>
          <p>
            Действует до:{" "}
            <strong>{subscriptionDate(subscription.expires_at)}</strong>
          </p>
        </div>
      </div>
      <div className="cell">
        <h2>Возможности вашего тарифа</h2>
        <p>{subscription.plan_description}</p>
        {(Object.entries(FEATURES) as [FeatureKey, string][]).map(
          ([key, label]) => (
            <p key={key}>
              {subscription.features?.[key] ? "✓" : "—"} {label}
              {!subscription.features?.[key] ? " · отключено" : ""}
            </p>
          ),
        )}
        <h3>Лимиты</h3>
        {Object.entries(LIMITS).map(([key, label]) => (
          <p key={key}>
            {label}:{" "}
            {subscription.status === "exempt"
              ? "Постоянный доступ"
              : subscription.limits?.[key]}
          </p>
        ))}
      </div>
      {subscription.status !== "exempt" && (
        <>
          <div className="cell">
            <h2>
              {subscription.can_manage
                ? "Продлить доступ"
                : "Возобновить доступ"}
            </h2>
            <p>
              После окончания подписки управление и публичные ссылки
              отключаются. Все данные, фотографии, настройки, QR и
              опубликованные версии сохраняются. После продления они снова
              работают в прежнем виде.
            </p>
            <div
              className="language-tabs"
              role="group"
              aria-label="Период подписки"
            >
              <button
                type="button"
                aria-pressed={period === "monthly"}
                onClick={() => setPeriod("monthly")}
              >
                Месяц · 30 дней
              </button>
              <button
                type="button"
                aria-pressed={period === "yearly"}
                onClick={() => setPeriod("yearly")}
              >
                Год · 365 дней · −20%
              </button>
            </div>
            {quote ? (
              <div className="subscription-price">
                <strong>{money(quote.total_cents)}</strong>
                {quote.discount_percent > 0 && (
                  <p>
                    <del>{money(quote.list_price_cents)}</del> · экономия{" "}
                    {money(quote.discount_cents)}
                  </p>
                )}
                <small>
                  Расчёт по текущей цене тарифа или последней согласованной
                  цене. Итог и оплату подтвердит DEO TAP.
                </small>
              </div>
            ) : (
              <p className="subscription-price">
                Стоимость по согласованию. При оплате за год скидка 20% от
                стоимости 12 месяцев.
              </p>
            )}
            <a
              className="button primary"
              href={`https://wa.me/${businessDetails.phone.replace(/\D/g, "")}?text=${encodeURIComponent(inquiry)}`}
              target="_blank"
              rel="noreferrer"
            >
              Согласовать оплату и продление
            </a>
            <p className="helper">
              Подписку активирует администратор после оплаты. Автоматических
              списаний нет.
            </p>
          </div>
          <div className="cell">
            <h2>Тарифы системы</h2>
            <p>
              Названия, цены, функции и лимиты тарифов задаёт DEO TAP. Текущие
              возможности вашего аккаунта указаны выше. Индивидуальные условия
              согласуются отдельно.
            </p>
          </div>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button
        type="button"
        className="button secondary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            await onRefresh();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <CalendarDays size={18} />
        {busy ? "Проверяем…" : "Обновить статус"}
      </button>
    </section>
  );
}
type Event = {
  id: string;
  actor: string;
  created_at: string;
  after_json: string;
};
export function SubscriptionEditor({
  userId,
  onClose,
  onSaved,
}: {
  userId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [catalog, setCatalog] = useState<Plan[]>([]);
  const [overrides, setOverrides] = useState<
    Partial<Record<FeatureKey, boolean>>
  >({});
  const [sub, setSub] = useState<Subscription | null>(null),
    [events, setEvents] = useState<Event[]>([]);
  const [plan, setPlan] = useState<Subscription["plan"]>("basic"),
    [status, setStatus] = useState<Subscription["stored_status"]>("active");
  const [expires, setExpires] = useState(""),
    [monthly, setMonthly] = useState(""),
    [period, setPeriod] = useState<"monthly" | "yearly">("yearly"),
    [note, setNote] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const path = `admin/subscriptions/${encodeURIComponent(userId)}`;
  function apply(next: Subscription) {
    setSub(next);
    setOverrides(next.feature_overrides || {});
    setPlan(next.plan);
    setStatus(next.stored_status);
    if (next.expires_at) {
      const d = new Date(next.expires_at);
      setExpires(
        new Date(d.getTime() - d.getTimezoneOffset() * 60000)
          .toISOString()
          .slice(0, 16),
      );
    }
    const cents = next.monthly_price_cents ?? next.billing?.monthly_price_cents;
    setMonthly(cents == null ? "" : (cents / 100).toFixed(2));
  }
  useEffect(() => {
    let current = true;
    api<{ plans: Plan[] }>("admin/plans")
      .then((r) => {
        if (current) setCatalog(r.plans);
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    api<{ subscription: Subscription; events: Event[] }>(path)
      .then((data) => {
        if (current) {
          apply(data.subscription);
          setEvents(data.events);
        }
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [path]);
  async function save(data: Record<string, unknown>) {
    if (!sub) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(path, "PATCH", {
        plan,
        ...data,
        note,
        if_updated_at: sub.updated_at,
      });
      const result = await api<{ subscription: Subscription; events: Event[] }>(
        path,
      );
      apply(result.subscription);
      setEvents(result.events);
      setNotice(
        "Подписка обновлена. Доступ восстановится автоматически, если подписка активна.",
      );
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const normalized = monthly.replace(",", ".");
  const cents = /^\d{1,10}(\.\d{1,2})?$/.test(normalized)
    ? Math.round(Number(normalized) * 100)
    : null;
  const quote = cents !== null ? subscriptionQuote(cents, period) : null;
  return (
    <section
      className="cell subscription-editor"
      aria-label="Управление подпиской"
    >
      <div className="cell-title">
        <h2>Подписка аккаунта</h2>
        <button
          type="button"
          className="icon-button"
          disabled={busy}
          onClick={onClose}
          aria-label="Закрыть подписку"
        >
          <X />
        </button>
      </div>
      {error && (
        <div className="error" role="alert">
          {error}
          <button
            type="button"
            className="text-link"
            onClick={() => {
              setSub(null);
              api<{ subscription: Subscription; events: Event[] }>(path)
                .then((r) => {
                  apply(r.subscription);
                  setEvents(r.events);
                  setError("");
                })
                .catch((e) => setError(e.message));
            }}
          >
            Открыть заново
          </button>
        </div>
      )}
      {notice && (
        <p className="success" role="status">
          {notice}
        </p>
      )}
      {!sub ? (
        <p role="status">Загружаем подписку…</p>
      ) : (
        <>
          <strong>{sub.email || sub.user_id}</strong>
          <small className="system-id">ID: {sub.user_id}</small>
          <p>
            {subscriptionStatuses[sub.status]} · до{" "}
            {subscriptionDate(sub.expires_at)}
          </p>
          {sub.status === "exempt" ? (
            <p>Постоянный доступ владельца системы или служебного аккаунта.</p>
          ) : (
            <fieldset disabled={busy}>
              <label>
                Тариф
                <select
                  value={plan}
                  onChange={(e) => {
                    setPlan(e.target.value as Subscription["plan"]);
                    const selected = catalog.find(
                      (p) => p.id === e.target.value,
                    );
                    setMonthly(
                      selected?.monthly_price_cents == null
                        ? ""
                        : (selected.monthly_price_cents / 100).toFixed(2),
                    );
                  }}
                >
                  {Object.entries(planNames).map(([key, label]) => (
                    <option
                      key={key}
                      value={key}
                      disabled={
                        catalog.some((p) => p.id === key && !p.enabled) &&
                        sub.plan !== key
                      }
                    >
                      {catalog.find((p) => p.id === key)?.name || label}
                    </option>
                  ))}
                </select>
              </label>
              <h3>Индивидуальные разрешения</h3>
              <p className="helper">
                «По тарифу» использует общие настройки. Отдельный запрет или
                разрешение действует только на этот аккаунт.
              </p>
              {(Object.entries(FEATURES) as [FeatureKey, string][]).map(
                ([key, label]) => (
                  <label key={key}>
                    {label}
                    <select
                      value={
                        overrides[key] === undefined
                          ? "inherit"
                          : overrides[key]
                            ? "allow"
                            : "deny"
                      }
                      onChange={(e) =>
                        setOverrides((current) => {
                          const next = { ...current };
                          if (e.target.value === "inherit") delete next[key];
                          else next[key] = e.target.value === "allow";
                          return next;
                        })
                      }
                    >
                      <option value="inherit">По тарифу</option>
                      <option value="deny">Запретить</option>
                      <option value="allow">Разрешить</option>
                    </select>
                  </label>
                ),
              )}
              <button
                className="button secondary"
                type="button"
                onClick={() =>
                  save({
                    action: "permissions",
                    plan: sub.plan,
                    feature_overrides: overrides,
                  })
                }
              >
                Сохранить разрешения аккаунта
              </button>
              <label>
                Комментарий к изменению
                <textarea
                  value={note}
                  maxLength={500}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  save({
                    action: "purchase",
                    monthly_price: normalized,
                    period,
                    paid_confirmed: data.get("paid_confirmed") === "on",
                  });
                }}
              >
                <h3>Подключить после оплаты</h3>
                <label>
                  Согласованная месячная цена · сом
                  <input
                    required
                    inputMode="decimal"
                    pattern="[0-9]+([.,][0-9]{1,2})?"
                    maxLength={13}
                    value={monthly}
                    onChange={(e) => setMonthly(e.target.value)}
                  />
                </label>
                <label>
                  Оплаченный период
                  <select
                    value={period}
                    onChange={(e) =>
                      setPeriod(e.target.value as "monthly" | "yearly")
                    }
                  >
                    <option value="monthly">Месяц · 30 дней</option>
                    <option value="yearly">Год · 365 дней · скидка 20%</option>
                  </select>
                </label>
                {quote && (
                  <p className="subscription-price">
                    К оплате: <strong>{money(quote.total_cents)}</strong>
                    {quote.discount_percent > 0 && (
                      <>
                        <br />
                        <del>{money(quote.list_price_cents)}</del> · скидка{" "}
                        {quote.discount_percent}% ({money(quote.discount_cents)}
                        )
                      </>
                    )}
                  </p>
                )}
                <label className="checkbox-label">
                  <input type="checkbox" name="paid_confirmed" required />
                  Оплата получена, подтверждаю вручную
                </label>
                <button className="button primary">
                  Активировать оплаченный период
                </button>
                <p className="helper">
                  Оставшийся оплаченный срок сохраняется. При переходе с
                  пробного доступа оплаченный период начинается сейчас.
                </p>
              </form>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  save({ status, expires_at: new Date(expires).toISOString() });
                }}
              >
                <h3>Изменить статус и срок вручную</h3>
                <label>
                  Статус
                  <select
                    value={status}
                    onChange={(e) =>
                      setStatus(e.target.value as Subscription["stored_status"])
                    }
                  >
                    <option value="active">Активна</option>
                    <option value="trial">Пробный доступ</option>
                    <option value="suspended">Приостановлена</option>
                  </select>
                </label>
                <label>
                  Действует до · ваше местное время
                  <input
                    type="datetime-local"
                    required
                    value={expires}
                    onChange={(e) => setExpires(e.target.value)}
                  />
                </label>
                <button className="button dark">Сохранить статус и срок</button>
                <button
                  className="button secondary"
                  type="button"
                  onClick={() => save({ action: "extend", days: 30 })}
                >
                  Продлить на 30 дней
                </button>
              </form>
            </fieldset>
          )}
          {events.length > 0 && (
            <div className="subscription-history">
              <h3>История изменений подписки</h3>
              {events.map((event) => {
                const data = JSON.parse(event.after_json) as {
                  plan: Subscription["plan"];
                  status: Subscription["stored_status"];
                  expires_at: string;
                  note: string;
                  billing?: SubscriptionQuote;
                  action?: string;
                };
                return (
                  <article key={event.id}>
                    <strong>
                      {subscriptionDate(event.created_at)} · {event.actor}
                    </strong>
                    <p>
                      {planNames[data.plan]} ·{" "}
                      {subscriptionStatuses[data.status]} · до{" "}
                      {subscriptionDate(data.expires_at)}
                    </p>
                    {data.billing && data.action === "purchase" && (
                      <p>
                        {data.billing.period === "yearly"
                          ? "Год со скидкой 20%"
                          : "Месяц"}{" "}
                        · {money(data.billing.total_cents)}
                      </p>
                    )}
                    {data.note && <p>{data.note}</p>}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}
