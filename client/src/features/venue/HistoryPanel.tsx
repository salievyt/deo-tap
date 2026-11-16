import { useEffect, useState } from "react";
import { venueFetch, formatSom, type HistoryRow } from "../../shared/venue";
import {
  ActionButton,
  ErrorBox,
  Skeleton,
  between,
  errorText,
  fmtDate,
  fmtDuration,
} from "./ui";
import { VisitDialog } from "./VisitDialog";
import type { SetupProps } from "./Venue";

type Filter = "closed" | "abandoned" | "all";
const reasons: Record<string, string> = {
  served: "Обслужено",
  dismissed: "Снято сотрудником",
  timeout: "Снято автоматически",
};

export function HistoryPanel({ org, dark }: SetupProps) {
  const [filter, setFilter] = useState<Filter>("closed");
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");
  const [visit, setVisit] = useState<number | null>(null);
  async function load(offset: number) {
    setError("");
    try {
      const page = await venueFetch<{
        results: HistoryRow[];
        has_more: boolean;
      }>(`venue/${org}/history?status=${filter}&offset=${offset}`);
      setRows((current) =>
        offset ? [...(current ?? []), ...page.results] : page.results,
      );
      setMore(page.has_more);
    } catch (e) {
      setError(errorText(e));
    }
  }
  useEffect(() => {
    setRows(null);
    void load(0);
  }, [org, filter]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="ds-stack">
      <div className="ds-spread">
        <h2>История обслуживания</h2>
        <label className="ds-field" style={{ minWidth: 220 }}>
          Показать
          <select
            className="ds-select"
            value={filter}
            onChange={(e) => setFilter(e.target.value as Filter)}
          >
            <option value="closed">Обслуженные</option>
            <option value="abandoned">Снятые без обслуживания</option>
            <option value="all">Все завершённые</option>
          </select>
        </label>
      </div>
      <ErrorBox error={error} onRetry={() => void load(0)} />
      {!rows && !error && <Skeleton />}
      {rows && rows.length === 0 && (
        <p className="ds-empty">Завершённых посещений пока нет.</p>
      )}
      {rows && rows.length > 0 && (
        <div className="ds-scroll-x venue-history">
          <table className="ds-table">
            <thead>
              <tr>
                <th>Стол</th>
                <th>Зона</th>
                <th>Официант</th>
                <th>Открыто</th>
                <th>Закрыто</th>
                <th>Длительность</th>
                <th>Гостей</th>
                <th>Сумма счёта</th>
                <th>Вызовы</th>
                <th>Итог</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.id}
                  className="venue-row-click"
                  tabIndex={0}
                  onClick={() => setVisit(r.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setVisit(r.id);
                    }
                  }}
                  aria-label={`Открыть посещение: ${r.table_name}, ${fmtDate(r.closed_at)}`}
                >
                  <td data-label="Стол">
                    <strong>{r.table_name}</strong>
                  </td>
                  <td data-label="Зона">{r.zone_name}</td>
                  <td data-label="Официант">{r.waiter_name ?? "—"}</td>
                  <td data-label="Открыто">{fmtDate(r.opened_at)}</td>
                  <td data-label="Закрыто">{fmtDate(r.closed_at)}</td>
                  <td data-label="Длительность">
                    {fmtDuration(between(r.opened_at, r.closed_at))}
                  </td>
                  <td data-label="Гостей" className="ds-num">
                    {r.guest_count ?? "—"}
                  </td>
                  <td data-label="Сумма счёта" className="ds-num">
                    {formatSom(r.total_cents)}
                  </td>
                  <td data-label="Вызовы" className="ds-num">
                    {r.calls_count}
                  </td>
                  <td data-label="Итог">
                    {reasons[r.close_reason] ?? r.close_reason}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {more && (
        <ActionButton
          className="ds-btn"
          onAction={() => load(rows?.length ?? 0)}
        >
          Показать ещё
        </ActionButton>
      )}
      <VisitDialog
        org={org}
        visitId={visit}
        onClose={() => setVisit(null)}
        dark={dark}
      />
    </div>
  );
}
