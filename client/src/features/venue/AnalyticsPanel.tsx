import { Fragment, useState } from "react";
import {
  venueFetch,
  formatSom,
  type Analytics,
  type TimeStats,
} from "../../shared/venue";
import { ErrorBox, Skeleton, fmtDuration, useLoad } from "./ui";
import type { SetupProps } from "./Venue";

function Timing({ title, stats }: { title: string; stats: TimeStats }) {
  return (
    <div className="venue-kpi">
      <span>{title}</span>
      <strong>{fmtDuration(stats.avg_sec)}</strong>
      <small>
        {stats.count
          ? `медиана ${fmtDuration(stats.median_sec)} · 90% быстрее ${fmtDuration(stats.p90_sec)} · случаев: ${stats.count}`
          : "нет данных за период"}
      </small>
    </div>
  );
}
function Bars({
  rows,
  label,
}: {
  rows: { key: string; name: string; value: number; extra?: string }[];
  label: string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length)
    return <p className="ds-muted ds-small">Нет данных за период.</p>;
  return (
    <div className="venue-bars" role="list" aria-label={label}>
      {rows.map((r) => (
        <div key={r.key} className="venue-bar" role="listitem">
          <span
            title={r.name}
            style={{
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {r.name}
          </span>
          <span className="track">
            <i style={{ width: `${(r.value / max) * 100}%` }} />
          </span>
          <span className="ds-num">{r.value}</span>
          {r.extra && (
            <span className="ds-xs ds-muted" style={{ gridColumn: "2 / -1" }}>
              {r.extra}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

export function AnalyticsPanel({ org }: SetupProps) {
  const [days, setDays] = useState<1 | 7 | 30>(7);
  const { data, error, reload, loading } = useLoad(
    () => venueFetch<Analytics>(`venue/${org}/analytics?days=${days}`),
    [org, days],
  );
  const dayLabel = (iso: string) =>
    new Date(`${iso}T12:00:00Z`).toLocaleDateString("ru-RU", {
      day: "2-digit",
      month: "2-digit",
    });
  return (
    <div className="ds-stack">
      <div className="ds-spread">
        <h2>Аналитика</h2>
        <div className="venue-tabs" role="radiogroup" aria-label="Период">
          {([1, 7, 30] as const).map((d) => (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={days === d}
              aria-selected={days === d}
              onClick={() => setDays(d)}
            >
              {d === 1 ? "Сутки" : `${d} дней`}
            </button>
          ))}
        </div>
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data && <Skeleton lines={3} />}
      {data && (
        <>
          {data.visits.opened === 0 && data.calls.total === 0 && (
            <p className="ds-alert">
              За выбранный период посещений и обращений не было. Цифры появятся
              после первых сканирований QR.
            </p>
          )}
          <div className="venue-kpis" aria-busy={loading}>
            <div className="venue-kpi">
              <strong>{data.visits.served}</strong>
              <span>Обслужено посещений</span>
              <small>
                открыто всего: {data.visits.opened}, сейчас активно:{" "}
                {data.visits.open_now}
              </small>
            </div>
            <div className="venue-kpi">
              <strong>{data.visits.abandoned}</strong>
              <span>Ложные и заброшенные</span>
              <small>сняты без обслуживания</small>
            </div>
            <div className="venue-kpi">
              <strong>{data.calls.total - data.calls.cancelled}</strong>
              <span>Обращений</span>
              <small>отменено гостями: {data.calls.cancelled}</small>
            </div>
            <div className="venue-kpi">
              <strong>{data.calls.escalated}</strong>
              <span>Эскалаций</span>
              <small>вызов долго не принимали</small>
            </div>
            <div className="venue-kpi">
              <strong>{formatSom(data.bill_total_cents)}</strong>
              <span>Сумма счетов</span>
              <small>не оплата — расчёт по позициям счетов</small>
            </div>
          </div>
          <div className="venue-kpis">
            <Timing
              title="Время до закрепления стола"
              stats={data.claim_time}
            />
            <Timing title="Время принятия вызова" stats={data.accept_time} />
            <Timing title="Время выполнения вызова" stats={data.done_time} />
          </div>
          <div className="venue-grid-2">
            <section className="ds-card ds-stack">
              <h3>Обслужено по дням</h3>
              <Bars
                label="Обслужено по дням"
                rows={data.served_by_day.map((d) => ({
                  key: d.day,
                  name: dayLabel(d.day),
                  value: d.count,
                }))}
              />
            </section>
            <section className="ds-card ds-stack">
              <h3>Обращения по типам</h3>
              <Bars
                label="Обращения по типам"
                rows={data.calls.by_type.map((t) => ({
                  key: t.name,
                  name: t.name,
                  value: t.total - t.cancelled,
                  extra: t.cancelled ? `отменено: ${t.cancelled}` : undefined,
                }))}
              />
            </section>
            <section className="ds-card ds-stack">
              <h3>По официантам</h3>
              <Bars
                label="Обслужено по официантам"
                rows={data.by_waiter.map((w) => ({
                  key: w.id,
                  name: w.name,
                  value: w.visits,
                  extra: `счета: ${formatSom(w.total_cents)}`,
                }))}
              />
            </section>
            <section className="ds-card ds-stack">
              <h3>По зонам</h3>
              <Bars
                label="Обслужено по зонам"
                rows={data.by_zone.map((z) => ({
                  key: String(z.id),
                  name: z.name,
                  value: z.visits,
                  extra: `счета: ${formatSom(z.total_cents)}`,
                }))}
              />
            </section>
          </div>
          <details className="ds-card">
            <summary>
              <strong>Как считаются показатели</strong>
            </summary>
            <dl className="venue-dl" style={{ marginTop: 12 }}>
              {Object.entries(data.definitions).map(([k, v]) => (
                <Fragment key={k}>
                  <dt>
                    {{
                      visits_served: "Обслужено",
                      visits_abandoned: "Ложные и заброшенные",
                      claim_time: "Закрепление",
                      accept_time: "Принятие вызова",
                      done_time: "Выполнение вызова",
                      bill_total: "Сумма счетов",
                    }[k] ?? k}
                  </dt>
                  <dd>{v}</dd>
                </Fragment>
              ))}
              <dt>Период</dt>
              <dd>
                Последние{" "}
                {data.period.days === 1
                  ? "24 часа"
                  : `${data.period.days} дней`}
                ; дни считаются по часовому поясу {data.period.timezone}.
              </dd>
            </dl>
          </details>
        </>
      )}
    </div>
  );
}
