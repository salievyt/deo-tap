import { useEffect, useState } from "react";
import {
  ArrowUp,
  ArrowDown,
  QrCode,
  Copy,
  RefreshCw,
  Printer,
  Pencil,
} from "lucide-react";
import {
  venueFetch,
  type Setup,
  type SetupTable,
  type SetupZone,
} from "../../shared/venue";
import { ActionButton, Dialog, ErrorBox, copyText, errorText } from "./ui";
import type { SetupProps } from "./Venue";

/** "Стол 1-10" / "Стол 1–10" → Стол 1 … Стол 10; otherwise one name per line or comma. */
export function expandTableNames(input: string): string[] {
  const out: string[] = [];
  for (const part of input
    .split(/[\n,;]+/)
    .map((p) => p.trim())
    .filter(Boolean)) {
    const range = part.match(/^(.*?)(\d{1,3})\s*[-–—]\s*(\d{1,3})$/);
    if (range) {
      const [, prefix, a, b] = range,
        from = Number(a),
        to = Number(b);
      if (to >= from && to - from < 100) {
        for (let n = from; n <= to; n++) out.push(`${prefix}${n}`.trim());
        continue;
      }
    }
    out.push(part);
  }
  return out;
}
async function qrBlob(org: number, table: number) {
  const response = await fetch(`/api/v1/venue/${org}/tables/${table}/qr`, {
    credentials: "same-origin",
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.detail ?? "Не удалось получить QR-код.");
  }
  return response.blob();
}
const tableStates: Record<string, [string, string]> = {
  waiting: ["ds-st-wait", "Ждёт официанта"],
  serving: ["ds-st-serve", "Обслуживается"],
};

export function ZonesTables({ org, setup, onSetup, dark }: SetupProps) {
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [zoneName, setZoneName] = useState("");
  const [edit, setEdit] = useState<SetupTable | null>(null);
  const [printZone, setPrintZone] = useState<SetupZone | null>(null);
  async function run(
    path: string,
    method: string,
    body?: unknown,
    ok?: string,
  ) {
    setError("");
    setNotice("");
    try {
      onSetup(
        await venueFetch<Setup>(`venue/${org}/${path}`, { method, body }),
      );
      if (ok) setNotice(ok);
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  }
  const zones = [...setup.zones].sort(
    (a, b) => a.position - b.position || a.id - b.id,
  );
  // Reordering renumbers the whole list (0..n-1), so stale or equal positions never matter.
  async function reorder(
    kind: "zones" | "tables",
    list: { id: number; position: number }[],
    index: number,
    delta: number,
  ) {
    const order = [...list];
    const [item] = order.splice(index, 1);
    order.splice(index + delta, 0, item);
    for (const [position, entry] of order.entries())
      if (
        entry.position !== position &&
        !(await run(`${kind}/${entry.id}`, "PATCH", { position }))
      )
        return;
  }
  const moveZone = (index: number, delta: number) =>
    reorder("zones", zones, index, delta);
  const moveTable = (list: SetupTable[], index: number, delta: number) =>
    reorder("tables", list, index, delta);
  return (
    <div className="ds-stack">
      <ErrorBox error={error} />
      {notice && (
        <div className="ds-alert ds-alert-ok" role="status">
          {notice}
        </div>
      )}
      <form
        className="ds-card venue-inline-form"
        onSubmit={(e) => {
          e.preventDefault();
        }}
      >
        <label className="ds-field">
          Новая зона
          <input
            className="ds-input"
            value={zoneName}
            maxLength={80}
            placeholder="Например, Терраса"
            onChange={(e) => setZoneName(e.target.value)}
          />
        </label>
        <ActionButton
          type="submit"
          className="ds-btn ds-btn-primary"
          disabled={!zoneName.trim()}
          onAction={async () => {
            if (
              await run(
                "zones",
                "POST",
                { name: zoneName.trim() },
                "Зона создана.",
              )
            )
              setZoneName("");
          }}
        >
          Добавить зону
        </ActionButton>
      </form>
      {!zones.length && (
        <p className="ds-empty">
          Зон пока нет. Создайте первую зону, затем добавьте в неё столы.
        </p>
      )}
      {zones.map((zone, index) => (
        <ZoneCard
          key={zone.id}
          zone={zone}
          index={index}
          count={zones.length}
          zones={zones}
          tables={setup.tables
            .filter((t) => t.zone_id === zone.id)
            .sort((a, b) => a.position - b.position || a.id - b.id)}
          run={run}
          move={moveZone}
          moveTable={moveTable}
          onEdit={setEdit}
          onPrint={() => setPrintZone(zone)}
          org={org}
          setNotice={setNotice}
          setError={setError}
        />
      ))}
      <Dialog
        open={!!edit}
        title="Стол"
        onClose={() => setEdit(null)}
        dark={dark}
      >
        {edit && (
          <TableEditor
            table={edit}
            zones={zones}
            org={org}
            run={run}
            onDone={() => setEdit(null)}
          />
        )}
      </Dialog>
      {printZone && (
        <PrintSheet
          org={org}
          zone={printZone}
          tables={setup.tables.filter(
            (t) => t.zone_id === printZone.id && t.active,
          )}
          orgName={setup.organization.name}
          onClose={() => setPrintZone(null)}
        />
      )}
    </div>
  );
}

type Run = (
  path: string,
  method: string,
  body?: unknown,
  ok?: string,
) => Promise<boolean>;
function ZoneCard({
  zone,
  index,
  count,
  tables,
  run,
  move,
  moveTable,
  onEdit,
  onPrint,
  org,
  setNotice,
  setError,
}: {
  zone: SetupZone;
  index: number;
  count: number;
  zones: SetupZone[];
  tables: SetupTable[];
  run: Run;
  move: (i: number, d: number) => Promise<void>;
  moveTable: (list: SetupTable[], i: number, d: number) => Promise<void>;
  onEdit: (t: SetupTable) => void;
  onPrint: () => void;
  org: number;
  setNotice: (s: string) => void;
  setError: (s: string) => void;
}) {
  const [names, setNames] = useState("");
  const [rename, setRename] = useState<string | null>(null);
  const expanded = expandTableNames(names);
  return (
    <section
      className="ds-card ds-stack"
      aria-labelledby={`zone-${zone.id}`}
      style={zone.active ? undefined : { opacity: 0.75 }}
    >
      <div className="venue-zone-head">
        {rename === null ? (
          <h2 id={`zone-${zone.id}`}>
            {zone.name}{" "}
            {!zone.active && (
              <span className="ds-badge ds-st-free">Отключена</span>
            )}
          </h2>
        ) : (
          <form
            className="venue-inline-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await run(
                  `zones/${zone.id}`,
                  "PATCH",
                  { name: rename.trim() },
                  "Зона переименована.",
                )
              )
                setRename(null);
            }}
          >
            <label className="ds-field">
              Название зоны
              <input
                className="ds-input"
                autoFocus
                value={rename}
                maxLength={80}
                onChange={(e) => setRename(e.target.value)}
              />
            </label>
            <button
              className="ds-btn ds-btn-primary"
              type="submit"
              disabled={!rename.trim()}
            >
              Сохранить
            </button>
            <button
              className="ds-btn"
              type="button"
              onClick={() => setRename(null)}
            >
              Отмена
            </button>
          </form>
        )}
        <div className="ds-row">
          <ActionButton
            className="ds-btn venue-icon-btn"
            label={`Переместить зону «${zone.name}» выше`}
            disabled={index === 0}
            onAction={() => move(index, -1)}
          >
            <ArrowUp size={18} />
          </ActionButton>
          <ActionButton
            className="ds-btn venue-icon-btn"
            label={`Переместить зону «${zone.name}» ниже`}
            disabled={index === count - 1}
            onAction={() => move(index, 1)}
          >
            <ArrowDown size={18} />
          </ActionButton>
          <button
            type="button"
            className="ds-btn"
            onClick={() => setRename(zone.name)}
          >
            <Pencil size={16} />
            Переименовать
          </button>
          <button
            type="button"
            className="ds-btn"
            disabled={!tables.some((t) => t.active)}
            onClick={onPrint}
          >
            <Printer size={16} />
            Печать QR
          </button>
          <ActionButton
            className="ds-btn"
            onAction={() =>
              run(
                `zones/${zone.id}`,
                "PATCH",
                { active: !zone.active },
                zone.active ? "Зона отключена." : "Зона включена.",
              )
            }
          >
            {zone.active ? "Отключить" : "Включить"}
          </ActionButton>
        </div>
      </div>
      {tables.length ? (
        <ul className="venue-list">
          {tables.map((t, i) => (
            <li key={t.id} className={t.active ? undefined : "is-off"}>
              <span className="ds-row">
                <strong>{t.name}</strong>
                {!t.active ? (
                  <span className="ds-badge ds-st-free">Отключён</span>
                ) : t.visit_status ? (
                  <span
                    className={`ds-badge ${tableStates[t.visit_status][0]}`}
                  >
                    {tableStates[t.visit_status][1]}
                  </span>
                ) : (
                  <span className="ds-badge ds-st-free">Свободен</span>
                )}
              </span>
              <span className="ds-row">
                <ActionButton
                  className="ds-btn venue-icon-btn"
                  label={`${t.name}: выше`}
                  disabled={i === 0}
                  onAction={() => moveTable(tables, i, -1)}
                >
                  <ArrowUp size={16} />
                </ActionButton>
                <ActionButton
                  className="ds-btn venue-icon-btn"
                  label={`${t.name}: ниже`}
                  disabled={i === tables.length - 1}
                  onAction={() => moveTable(tables, i, 1)}
                >
                  <ArrowDown size={16} />
                </ActionButton>
                <ActionButton
                  className="ds-btn"
                  disabled={!t.active}
                  onAction={async () => {
                    try {
                      const blob = await qrBlob(org, t.id);
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = `deo-tap-${t.name}.svg`;
                      a.click();
                      setTimeout(() => URL.revokeObjectURL(url), 1000);
                    } catch (e) {
                      setError(errorText(e));
                    }
                  }}
                >
                  <QrCode size={16} />
                  QR
                </ActionButton>
                <button
                  type="button"
                  className="ds-btn"
                  onClick={async () =>
                    setNotice(
                      (await copyText(t.guest_url))
                        ? `Ссылка стола «${t.name}» скопирована. Запишите её на NFC-метку как URL.`
                        : `Скопируйте вручную: ${t.guest_url}`,
                    )
                  }
                >
                  <Copy size={16} />
                  Скопировать ссылку
                </button>
                <button
                  type="button"
                  className="ds-btn"
                  onClick={() => onEdit(t)}
                >
                  <Pencil size={16} />
                  Изменить
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="ds-muted">В зоне пока нет столов.</p>
      )}
      {zone.active && (
        <form
          className="venue-inline-form"
          onSubmit={(e) => e.preventDefault()}
        >
          <label className="ds-field">
            Добавить столы
            <input
              className="ds-input"
              value={names}
              placeholder="Стол 1-10 или Стол 1, Стол 2"
              onChange={(e) => setNames(e.target.value)}
              aria-describedby={`zone-${zone.id}-hint`}
            />
          </label>
          <ActionButton
            type="submit"
            className="ds-btn ds-btn-primary"
            disabled={!expanded.length || expanded.length > 48}
            onAction={async () => {
              if (
                await run(
                  "tables",
                  "POST",
                  { zone_id: zone.id, names: expanded },
                  `Добавлено столов: ${expanded.length}.`,
                )
              )
                setNames("");
            }}
          >
            Добавить{expanded.length > 1 ? ` (${expanded.length})` : ""}
          </ActionButton>
          <p
            id={`zone-${zone.id}-hint`}
            className="ds-xs ds-muted"
            style={{ flexBasis: "100%" }}
          >
            {expanded.length > 48
              ? "За один раз можно добавить до 48 столов."
              : expanded.length > 1
                ? `Будут созданы: ${expanded.slice(0, 5).join(", ")}${expanded.length > 5 ? "…" : ""}`
                : "Диапазон через дефис создаёт сразу несколько столов."}
          </p>
        </form>
      )}
    </section>
  );
}

function TableEditor({
  table,
  zones,
  run,
  onDone,
}: {
  table: SetupTable;
  zones: SetupZone[];
  org: number;
  run: Run;
  onDone: () => void;
}) {
  const [name, setName] = useState(table.name);
  const [zone, setZone] = useState(table.zone_id);
  const [confirmRotate, setConfirmRotate] = useState(false);
  return (
    <div className="ds-stack">
      <label className="ds-field">
        Название стола
        <input
          className="ds-input"
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label className="ds-field">
        Зона
        <select
          className="ds-select"
          value={zone}
          onChange={(e) => setZone(Number(e.target.value))}
        >
          {zones.map((z) => (
            <option key={z.id} value={z.id}>
              {z.name}
              {z.active ? "" : " (отключена)"}
            </option>
          ))}
        </select>
      </label>
      <div className="venue-link-box">
        <span style={{ flex: 1 }}>{table.guest_url}</span>
      </div>
      <div className="ds-row">
        <ActionButton
          className="ds-btn ds-btn-primary"
          disabled={!name.trim()}
          onAction={async () => {
            if (
              await run(
                `tables/${table.id}`,
                "PATCH",
                { name: name.trim(), zone_id: zone },
                "Стол сохранён.",
              )
            )
              onDone();
          }}
        >
          Сохранить
        </ActionButton>
        <ActionButton
          className="ds-btn"
          onAction={async () => {
            if (
              await run(
                `tables/${table.id}`,
                "PATCH",
                { active: !table.active },
                table.active ? "Стол отключён." : "Стол включён.",
              )
            )
              onDone();
          }}
        >
          {table.active ? "Отключить стол" : "Включить стол"}
        </ActionButton>
      </div>
      <div className="ds-alert ds-alert-warn ds-stack">
        <strong>Перевыпуск публичной ссылки</strong>
        <span>
          Старый QR-код и NFC-метка этого стола перестанут работать. Новый QR
          нужно распечатать, а метку — перезаписать.
        </span>
        {!confirmRotate ? (
          <button
            type="button"
            className="ds-btn"
            onClick={() => setConfirmRotate(true)}
          >
            <RefreshCw size={16} />
            Перевыпустить ссылку
          </button>
        ) : (
          <div className="ds-row">
            <ActionButton
              className="ds-btn ds-btn-danger"
              onAction={async () => {
                if (
                  await run(
                    `tables/${table.id}/rotate`,
                    "POST",
                    {},
                    "Ссылка перевыпущена. Распечатайте новый QR.",
                  )
                )
                  onDone();
              }}
            >
              Да, перевыпустить
            </ActionButton>
            <button
              type="button"
              className="ds-btn"
              onClick={() => setConfirmRotate(false)}
            >
              Отмена
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function PrintSheet({
  org,
  zone,
  tables,
  orgName,
  onClose,
}: {
  org: number;
  zone: SetupZone;
  tables: SetupTable[];
  orgName: string;
  onClose: () => void;
}) {
  const [urls, setUrls] = useState<Record<number, string>>({});
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    const made: string[] = [];
    (async () => {
      for (const t of tables) {
        try {
          const url = URL.createObjectURL(await qrBlob(org, t.id));
          made.push(url);
          if (alive) setUrls((u) => ({ ...u, [t.id]: url }));
        } catch (e) {
          if (alive) setError(errorText(e));
        }
      }
    })();
    return () => {
      alive = false;
      made.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [org, tables]);
  const ready = tables.every((t) => urls[t.id]);
  return (
    <div
      className="venue-print-root ds-card ds-stack"
      role="region"
      aria-label={`Печать QR: ${zone.name}`}
    >
      <div className="ds-spread no-print">
        <h2>Печать QR — {zone.name}</h2>
        <div className="ds-row">
          <button
            type="button"
            className="ds-btn ds-btn-primary"
            disabled={!ready}
            onClick={() => window.print()}
          >
            <Printer size={16} />
            {ready ? "Печать" : "Готовим QR…"}
          </button>
          <button type="button" className="ds-btn" onClick={onClose}>
            Закрыть
          </button>
        </div>
      </div>
      <ErrorBox error={error} />
      <div className="venue-print">
        {tables.map((t) => (
          <figure key={t.id}>
            {urls[t.id] ? (
              <img src={urls[t.id]} alt={`QR-код стола ${t.name}`} />
            ) : (
              <div className="ds-skeleton" style={{ aspectRatio: "1" }} />
            )}
            <figcaption>
              {t.name}
              <small>
                {orgName} · {zone.name}
              </small>
              <small>
                Отсканируйте, чтобы открыть меню и позвать официанта
              </small>
            </figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}
