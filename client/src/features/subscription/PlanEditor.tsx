import { useEffect, useState } from "react";
import { api } from "../../shared/api";
import {
  FEATURES,
  LIMITS,
  type FeatureKey,
  type LimitKey,
} from "../../../../shared/plan-policy.js";
import { subscriptionQuote } from "../../../../shared/subscription-pricing.js";
export type Plan = {
  id: "basic" | "smart" | "business";
  name: string;
  description: string;
  monthly_price_cents: number | null;
  enabled: boolean;
  features: Record<FeatureKey, boolean>;
  limits: Record<LimitKey, number>;
  updated_at: string | null;
};
function amount(cents: number) {
  return (
    new Intl.NumberFormat("ru-RU", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(cents / 100) + " сом"
  );
}
export function PlanEditor({ onDirty }: { onDirty: (dirty: boolean) => void }) {
  const [plans, setPlans] = useState<Plan[]>([]),
    [draft, setDraft] = useState<Plan | null>(null),
    [price, setPrice] = useState("");
  const [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [dirty, setDirty] = useState(false),
    [revision, setRevision] = useState(0);
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);
  useEffect(() => {
    let current = true;
    setLoading(true);
    api<{ plans: Plan[] }>("admin/plans")
      .then((r) => {
        if (current) setPlans(r.plans);
      })
      .catch((e) => {
        if (current) setError(e.message);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [revision]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function select(plan: Plan) {
    if (
      dirty &&
      !window.confirm(
        "Переключить тариф? Несохранённые изменения будут потеряны.",
      )
    )
      return;
    setDraft(structuredClone(plan));
    setPrice(
      plan.monthly_price_cents === null
        ? ""
        : (plan.monthly_price_cents / 100).toFixed(2),
    );
    setDirty(false);
    setNotice("");
    setError("");
  }
  function update(data: Partial<Plan>) {
    setDraft((d) => (d ? { ...d, ...data } : d));
    setDirty(true);
    setNotice("");
  }
  async function save() {
    if (!draft) return;
    setBusy(true);
    setError("");
    try {
      const r = await api<{ plan: Plan }>(`admin/plans/${draft.id}`, "PATCH", {
        name: draft.name,
        description: draft.description,
        monthly_price: price.trim() ? price.replace(",", ".") : null,
        enabled: draft.enabled,
        features: draft.features,
        limits: draft.limits,
        if_updated_at: draft.updated_at,
      });
      setPlans((all) => all.map((p) => (p.id === r.plan.id ? r.plan : p)));
      setDraft(r.plan);
      setDirty(false);
      setNotice(
        "Тариф сохранён. Новые цены используются в следующих расчётах, права и лимиты применяются сразу. История оплат сохранена.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const cents = /^\d{1,10}([.,]\d{1,2})?$/.test(price)
    ? Math.round(Number(price.replace(",", ".")) * 100)
    : null;
  return (
    <section className="subscription-view" aria-label="Тарифы и возможности">
      <div className="cell">
        <h2>Тарифы и возможности</h2>
        <p>
          Изменяйте цену, функции и лимиты. Пустая цена означает «по
          согласованию», ноль — бесплатный тариф. Отключение продаж не отменяет
          существующие подписки.
        </p>
        <p className="helper">
          Отключение «Публичного доступа» временно закрывает ссылки и
          NFC-переходы. Содержимое сохраняется. Индивидуальные настройки
          аккаунта имеют приоритет над тарифом.
        </p>
        <div className="system-tabs">
          {plans.map((plan) => (
            <button
              className={`button ${draft?.id === plan.id ? "dark" : "secondary"}`}
              type="button"
              key={plan.id}
              disabled={busy}
              onClick={() => select(plan)}
            >
              {plan.name}
            </button>
          ))}
        </div>
      </div>
      {loading && <p role="status">Загружаем тарифы…</p>}
      {error && (
        <div className="error" role="alert">
          {error}
          <button
            type="button"
            className="text-link"
            onClick={() => {
              if (
                dirty &&
                !window.confirm(
                  "Загрузить тарифы заново? Несохранённые изменения будут потеряны.",
                )
              )
                return;
              setDraft(null);
              setDirty(false);
              setError("");
              setRevision((v) => v + 1);
            }}
          >
            Загрузить заново
          </button>
        </div>
      )}
      {notice && (
        <p className="success" role="status">
          {notice}
        </p>
      )}
      {draft && (
        <form
          className="cell subscription-editor"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <fieldset disabled={busy}>
            <h2>
              {draft.name} <small>{dirty ? "· Не сохранено" : ""}</small>
            </h2>
            <label>
              Название тарифа
              <input
                required
                maxLength={80}
                value={draft.name}
                onChange={(e) => update({ name: e.target.value })}
              />
            </label>
            <label>
              Описание
              <textarea
                maxLength={2000}
                value={draft.description}
                onChange={(e) => update({ description: e.target.value })}
              />
            </label>
            <label>
              Месячная цена · сом
              <input
                value={price}
                inputMode="decimal"
                maxLength={13}
                pattern="[0-9]+([.,][0-9]{1,2})?"
                placeholder="По согласованию"
                onChange={(e) => {
                  setPrice(e.target.value);
                  setDirty(true);
                  setNotice("");
                }}
              />
            </label>
            {cents !== null && (
              <p className="subscription-price">
                Год:{" "}
                <strong>
                  {amount(subscriptionQuote(cents, "yearly").total_cents)}
                </strong>{" "}
                · скидка 20%
                <br />
                <del>{amount(cents * 12)}</del>
              </p>
            )}
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(e) => update({ enabled: e.target.checked })}
              />
              Доступен для новых подключений
            </label>
            <h3>Разрешённые функции</h3>
            {(Object.entries(FEATURES) as [FeatureKey, string][]).map(
              ([key, label]) => (
                <label className="checkbox-label" key={key}>
                  <input
                    type="checkbox"
                    checked={draft.features[key]}
                    onChange={(e) =>
                      update({
                        features: {
                          ...draft.features,
                          [key]: e.target.checked,
                        },
                      })
                    }
                  />
                  {label}
                </label>
              ),
            )}
            <h3>Лимиты</h3>
            <p className="helper">
              Ноль запрещает создание новых объектов. Существующие данные
              сохраняются.
            </p>
            {(Object.entries(LIMITS) as [LimitKey, string][]).map(
              ([key, label]) => (
                <label key={key}>
                  {label}
                  <input
                    type="number"
                    required
                    min={0}
                    max={10000}
                    step={1}
                    value={draft.limits[key]}
                    onChange={(e) =>
                      update({
                        limits: {
                          ...draft.limits,
                          [key]: Number(e.target.value),
                        },
                      })
                    }
                  />
                </label>
              ),
            )}
            <button className="button primary" disabled={!dirty}>
              {busy ? "Сохраняем…" : "Сохранить тариф"}
            </button>
          </fieldset>
        </form>
      )}
    </section>
  );
}
