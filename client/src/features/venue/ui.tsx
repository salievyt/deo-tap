import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Hand,
  Receipt,
  Droplet,
  Utensils,
  Baby,
  Sparkles,
  Coffee,
  Bell,
  MessageSquare,
  type LucideIcon,
} from "lucide-react";
import { VenueError } from "../../shared/venue";

export const callIcons: Record<string, LucideIcon> = {
  hand: Hand,
  receipt: Receipt,
  droplet: Droplet,
  utensils: Utensils,
  baby: Baby,
  sparkles: Sparkles,
  cup: Coffee,
  bell: Bell,
  message: MessageSquare,
};
export const iconLabels: Record<string, string> = {
  hand: "Рука",
  receipt: "Счёт",
  droplet: "Вода",
  utensils: "Приборы",
  baby: "Детский стул",
  sparkles: "Уборка",
  cup: "Напиток",
  bell: "Звонок",
  message: "Сообщение",
};
export function CallIcon({ name, size = 18 }: { name: string; size?: number }) {
  const I = callIcons[name] ?? Bell;
  return <I size={size} aria-hidden="true" />;
}
export const errorText = (e: unknown) =>
  e instanceof VenueError || e instanceof Error
    ? e.message
    : "Не удалось выполнить действие.";

const dateFormat = new Intl.DateTimeFormat("ru-RU", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Bishkek",
});
export const fmtDate = (value: string | null | undefined) =>
  value ? dateFormat.format(new Date(value)) : "—";
export function fmtDuration(seconds: number | null | undefined) {
  if (seconds == null) return "—";
  const s = Math.round(seconds);
  if (s < 60) return `${s} с`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} мин ${s % 60 ? `${s % 60} с` : ""}`.trim();
  return `${Math.floor(m / 60)} ч ${m % 60} мин`;
}
export const between = (from: string | null, to: string | null) =>
  from && to ? (Date.parse(to) - Date.parse(from)) / 1000 : null;

/** Button that shows a spinner and disables itself while its action runs. */
export function ActionButton({
  onAction,
  children,
  className = "ds-btn",
  disabled,
  label,
  type = "button",
}: {
  onAction: () => Promise<unknown> | void;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  label?: string;
  type?: "button" | "submit";
}) {
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  return (
    <button
      type={type}
      className={className}
      disabled={disabled || busy}
      aria-label={label}
      aria-busy={busy || undefined}
      onClick={async () => {
        if (busy) return;
        setBusy(true);
        try {
          await onAction();
        } finally {
          if (mounted.current) setBusy(false);
        }
      }}
    >
      {busy && <span className="ds-spinner" aria-hidden="true" />}
      {children}
    </button>
  );
}
export function ErrorBox({
  error,
  onRetry,
}: {
  error: string;
  onRetry?: () => void;
}) {
  if (!error) return null;
  return (
    <div className="ds-alert ds-alert-error ds-spread" role="alert">
      <span>{error}</span>
      {onRetry && (
        <button type="button" className="ds-btn ds-btn-ghost" onClick={onRetry}>
          Повторить
        </button>
      )}
    </div>
  );
}
export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="ds-stack" role="status" aria-label="Загрузка">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="ds-skeleton" style={{ height: 44 }} />
      ))}
    </div>
  );
}
/** Loads data once (and on demand), keeping the last good value on failure. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps);
  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await run());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }, [run]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, setData, error, setError, loading, reload };
}
/** Modal dialog with focus on open and Escape to close (native <dialog>). */
export function Dialog({
  open,
  title,
  onClose,
  children,
  dark,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  dark?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="ds-dialog"
      aria-labelledby="venue-dialog-title"
      onClose={onClose}
      onCancel={onClose}
    >
      {open && (
        <div
          className={`ds ${dark ? "venue-dark" : ""} venue-dialog-body`}
          style={{ minHeight: 0 }}
        >
          <div className="ds-spread">
            <h2 id="venue-dialog-title">{title}</h2>
            <button
              type="button"
              className="ds-btn ds-btn-ghost"
              onClick={onClose}
              autoFocus
            >
              Закрыть
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
export async function copyText(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}
export const eventLabels: Record<string, string> = {
  visit_opened: "Гость открыл страницу стола",
  visit_claimed: "Официант взял стол",
  visit_transferred: "Стол передан другому сотруднику",
  visit_released: "Стол возвращён в очередь",
  visit_closed: "Обслуживание завершено",
  visit_dismissed: "Посещение снято без обслуживания",
  visit_abandoned: "Посещение снято автоматически (нет активности)",
  call_created: "Гость отправил вызов",
  call_accepted: "Вызов принят",
  call_done: "Вызов выполнен",
  call_cancelled: "Вызов отменён",
  call_renotified: "Повторное уведомление о вызове",
  call_escalated: "Вызов передан менеджеру (эскалация)",
  item_added: "Добавлена позиция",
  item_quantity_changed: "Изменено количество",
  item_voided: "Позиция отменена",
  guest_count_set: "Указано количество гостей",
};
