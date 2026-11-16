import {
  venueFetch,
  formatSom,
  visitStatusLabels,
  callStatusLabels,
  type VisitDetail,
} from "../../shared/venue";
import {
  Dialog,
  ErrorBox,
  Skeleton,
  fmtDate,
  eventLabels,
  useLoad,
} from "./ui";

const closeReasons: Record<string, string> = {
  served: "обслуживание завершено",
  dismissed: "снято сотрудником",
  timeout: "снято автоматически",
};
export function VisitDialog({
  org,
  visitId,
  onClose,
  dark,
}: {
  org: number;
  visitId: number | null;
  onClose: () => void;
  dark: boolean;
}) {
  return (
    <Dialog
      open={visitId !== null}
      title="Посещение"
      onClose={onClose}
      dark={dark}
    >
      {visitId !== null && <VisitBody org={org} visitId={visitId} />}
    </Dialog>
  );
}
function VisitBody({ org, visitId }: { org: number; visitId: number }) {
  const { data, error, reload } = useLoad(
    () => venueFetch<VisitDetail>(`venue/${org}/visits/${visitId}`),
    [org, visitId],
  );
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Skeleton />;
  const v = data.visit;
  return (
    <div className="ds-stack">
      <dl className="venue-dl">
        <dt>Стол</dt>
        <dd>{v.table_name}</dd>
        <dt>Статус</dt>
        <dd>
          {visitStatusLabels[v.status]}
          {v.close_reason
            ? ` (${closeReasons[v.close_reason] ?? v.close_reason})`
            : ""}
        </dd>
        <dt>Официант</dt>
        <dd>{v.waiter?.name ?? "—"}</dd>
        <dt>Открыто</dt>
        <dd>{fmtDate(v.opened_at)}</dd>
        <dt>Закреплено</dt>
        <dd>{fmtDate(v.claimed_at)}</dd>
        <dt>Закрыто</dt>
        <dd>{fmtDate(v.closed_at)}</dd>
        <dt>Гостей</dt>
        <dd>{v.guest_count ?? "—"}</dd>
      </dl>
      <h3>Счёт</h3>
      {data.items.length ? (
        <div className="ds-scroll-x">
          <table className="ds-table">
            <thead>
              <tr>
                <th>Позиция</th>
                <th>Кол-во</th>
                <th>Цена</th>
                <th>Сумма</th>
                <th>Статус</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((i) => (
                <tr
                  key={i.id}
                  style={
                    i.status === "void"
                      ? {
                          textDecoration: "line-through",
                          color: "var(--ds-muted)",
                        }
                      : undefined
                  }
                >
                  <td>{i.title}</td>
                  <td className="ds-num">{i.quantity}</td>
                  <td className="ds-num">{formatSom(i.unit_price_cents)}</td>
                  <td className="ds-num">{formatSom(i.total_cents)}</td>
                  <td>
                    {i.status === "void"
                      ? `Отменена${i.void_reason ? `: ${i.void_reason}` : ""}`
                      : "Действует"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="ds-muted">Позиций нет.</p>
      )}
      <p>
        <strong>Итого: {formatSom(data.bill.total_cents)}</strong>
        {data.bill.shares && (
          <span className="ds-muted">
            {" "}
            · по {data.bill.shares.map(formatSom).join(" + ")}
          </span>
        )}
      </p>
      <h3>Вызовы</h3>
      {data.calls.length ? (
        <ul className="venue-list">
          {data.calls.map((c) => (
            <li key={c.id}>
              <span>{c.name}</span>
              <span className="ds-small ds-muted">
                {callStatusLabels[c.status]} · {fmtDate(c.created_at)}
                {c.escalated ? " · эскалация" : ""}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="ds-muted">Вызовов не было.</p>
      )}
      <h3>История событий</h3>
      <ol className="ds-small" style={{ margin: 0, paddingLeft: 20 }}>
        {data.events.map((e) => (
          <li key={e.id}>
            {fmtDate(e.created_at)} — {eventLabels[e.kind] ?? e.kind}
            {e.actor ? ` · ${e.actor.name}` : ""}
            {typeof e.data.title === "string" ? ` · ${e.data.title}` : ""}
          </li>
        ))}
      </ol>
    </div>
  );
}
