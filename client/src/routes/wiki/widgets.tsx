import { useEffect, useId, useState } from "react";
import { formatSom, splitEqual } from "../../shared/venue";

/** Parses "1 001,50" / "1001.5" into tyiyn; null when invalid. */
function parseSom(raw: string): number | null {
  const value = raw.replace(/\s/g, "").replace(",", ".");
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

export function SplitCalculator() {
  const [total, setTotal] = useState("1001");
  const [guests, setGuests] = useState(3);
  const id = useId();
  const cents = parseSom(total);
  const shares = cents === null ? null : splitEqual(cents, guests);
  return (
    <div className="ds-card wiki-widget">
      <h3>Калькулятор разделения счёта</h3>
      <div className="wiki-calc-row">
        <label className="ds-field" htmlFor={`${id}-total`}>
          Итого, сом
          <input
            id={`${id}-total`}
            className="ds-input"
            inputMode="decimal"
            value={total}
            aria-invalid={cents === null}
            aria-describedby={`${id}-hint`}
            onChange={(e) => setTotal(e.target.value)}
          />
        </label>
        <div className="ds-field">
          <span id={`${id}-g`}>Гостей</span>
          <div className="ds-row" role="group" aria-labelledby={`${id}-g`}>
            <button type="button" className="ds-btn" aria-label="Меньше гостей" disabled={guests <= 1} onClick={() => setGuests((g) => g - 1)}>−</button>
            <output className="wiki-calc-count ds-num" aria-live="polite">{guests}</output>
            <button type="button" className="ds-btn" aria-label="Больше гостей" disabled={guests >= 50} onClick={() => setGuests((g) => g + 1)}>+</button>
          </div>
        </div>
      </div>
      <p id={`${id}-hint`} className={cents === null ? "ds-error-text" : "ds-xs ds-muted"}>
        {cents === null ? "Введите сумму, например 1200 или 1001,50." : "До двух знаков после запятой."}
      </p>
      {shares && cents !== null && (
        <div aria-live="polite">
          <ol className="wiki-shares">
            {shares.map((s, i) => (
              <li key={i}>
                <span>Гость {i + 1}</span>
                <strong className="ds-num">{formatSom(s)}</strong>
              </li>
            ))}
          </ol>
          <p className="ds-small">
            Сумма долей: <strong className="ds-num">{formatSom(shares.reduce((a, b) => a + b, 0))}</strong> — ровно {formatSom(cents)}.
            {cents % guests ? ` Первые ${cents % guests} ${cents % guests === 1 ? "доля больше" : "доли больше"} на 1 тыйын.` : " Делится без остатка."}
          </p>
          <p className="ds-xs ds-muted">Это расчёт, а не оплата.</p>
        </div>
      )}
    </div>
  );
}

const STORAGE = "deo-wiki-launch-checklist";
const steps: { id: string; text: string; slug: string }[] = [
  { id: "org", text: "Создать организацию", slug: "create-organization" },
  { id: "zones", text: "Создать зоны зала", slug: "setup-zones" },
  { id: "tables", text: "Добавить столы", slug: "setup-tables" },
  { id: "menu", text: "Привязать опубликованное меню", slug: "setup-menu" },
  { id: "qr", text: "Распечатать QR / записать NFC", slug: "qr-print" },
  { id: "invite", text: "Пригласить официанта и назначить зону", slug: "staff-invite" },
  { id: "shift", text: "Официант начал смену", slug: "waiter-shift" },
  { id: "test", text: "Отсканировать QR и проверить стол в панели", slug: "qr-check" },
  { id: "push", text: "Проверить звук и push на телефоне официанта", slug: "notifications" },
];
function load(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE) || "{}");
  } catch {
    return {};
  }
}
export function LaunchChecklist({ onNavigate }: { onNavigate: (href: string) => void }) {
  const [done, setDone] = useState<Record<string, boolean>>(load);
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE, JSON.stringify(done));
    } catch {
      // Not remembered when storage is blocked; the checklist still works.
    }
  }, [done]);
  const count = steps.filter((s) => done[s.id]).length;
  return (
    <div className="ds-card wiki-widget">
      <div className="ds-spread">
        <h3>Чек-лист запуска заведения</h3>
        <span className="ds-badge ds-st-info" aria-live="polite">{count} из {steps.length}</span>
      </div>
      <ul className="wiki-checklist">
        {steps.map((s) => (
          <li key={s.id}>
            <label>
              <input type="checkbox" checked={!!done[s.id]} onChange={(e) => setDone((d) => ({ ...d, [s.id]: e.target.checked }))} />
              <span>{s.text}</span>
            </label>
            <a href={`/wiki/${s.slug}`} onClick={(e) => { e.preventDefault(); onNavigate(`/wiki/${s.slug}`); }}>
              Инструкция
            </a>
          </li>
        ))}
      </ul>
      {count > 0 && (
        <button type="button" className="ds-btn ds-btn-ghost ds-small" onClick={() => setDone({})}>
          Сбросить отметки
        </button>
      )}
    </div>
  );
}
