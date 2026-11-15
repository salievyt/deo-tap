import { useEffect, useId, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  ImagePlus,
  Palette,
  RotateCcw,
  Undo2,
} from "lucide-react";
import {
  isHex,
  isHttpsUrl,
  resolveTheme,
  themeCatalog,
  themeWarnings,
  type ColorKey,
  type PresetId,
  type Theme,
  type ThemeResolved,
  type ThemeWarning,
} from "./brandTheme";
import "./theme.css";

const colorLabels: [ColorKey, string, string][] = [
  ["primary", "Основной цвет", "Кнопки и акценты"],
  ["background", "Фон", "Фон всей страницы"],
  ["surface", "Карточки", "Фон блоков и карточек"],
  ["text", "Текст", "Заголовки и основной текст"],
  ["button_text", "Текст кнопок", "Надписи на основном цвете"],
];
export const FONT_SAMPLE = "Аа Ңң Өө Үү";

/** Drop empty keys; an empty layer means "inherit" (null). */
function compact(theme: Theme): Theme | null {
  const entries = Object.entries(theme).filter(
    ([, value]) => value !== null && value !== undefined && value !== "",
  );
  return entries.length ? (Object.fromEntries(entries) as Theme) : null;
}

function ColorRow({
  id,
  label,
  hint,
  value,
  own,
  onCommit,
}: {
  id: string;
  label: string;
  hint: string;
  value: string;
  own: boolean;
  onCommit: (hex: string) => void;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const invalid = !isHex(text);
  return (
    <div className="theme-color-row">
      <div className="theme-color-label">
        <span id={`${id}-label`}>{label}</span>
        <small id={`${id}-hint`}>
          {hint}
          {own ? "" : " · унаследован"}
        </small>
      </div>
      <input
        type="color"
        className="theme-color-picker"
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-hint`}
        value={value}
        onChange={(e) => onCommit(e.target.value.toLowerCase())}
      />
      <input
        className="theme-color-hex"
        aria-label={`${label}, HEX`}
        aria-invalid={invalid || undefined}
        aria-describedby={`${id}-hint`}
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        maxLength={7}
        value={text}
        onChange={(e) => {
          let next = e.target.value.trim();
          if (next && !next.startsWith("#")) next = "#" + next;
          setText(next);
          if (isHex(next)) onCommit(next.toLowerCase());
        }}
        onBlur={() => {
          if (!isHex(text)) setText(value);
        }}
      />
    </div>
  );
}

export function ThemeEditor({
  value,
  inherited,
  onChange,
  org,
  disabled,
  serverWarnings = [],
  suggested = null,
  inheritLabel = "Использовать стиль организации",
  inheritNote = "Сейчас используется стиль организации.",
  title = "Фирменный стиль",
}: {
  /** Own theme layer; null = inherit everything. */
  value: Theme | null;
  /** What this object looks like with value = null. */
  inherited: ThemeResolved;
  onChange: (next: Theme | null) => void;
  /** Organization for cover uploads (existing R2 photo upload). */
  org: number;
  disabled?: boolean;
  /** Warnings of the saved state; pass [] while there are unsaved edits. */
  serverWarnings?: ThemeWarning[];
  /** Preset recommended for the business type (highlighted, never applied). */
  suggested?: PresetId | null;
  inheritLabel?: string;
  inheritNote?: string;
  title?: string;
}) {
  const uid = useId();
  const file = useRef<HTMLInputElement>(null);
  const effective = resolveTheme(value, null, inherited);
  const [cover, setCover] = useState(value?.cover_url ?? "");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  useEffect(() => setCover(value?.cover_url ?? ""), [value?.cover_url]);
  const coverInvalid = cover.trim() !== "" && !isHttpsUrl(cover.trim());
  const own = value?.preset ?? null;
  const gallery = themeCatalog.presets.filter((p) => !p.legacy);
  const fontStack = (id: string) =>
    themeCatalog.fonts.find((f) => f.id === id)?.stack;

  function set(patch: Theme) {
    onChange(compact({ ...(value ?? {}), ...patch }));
  }
  async function upload(picked: File) {
    setUploading(true);
    setUploadError("");
    try {
      const { uploadMenuPhoto } = await import("../menus/menuPhoto");
      const url = await uploadMenuPhoto(picked, org);
      if (!isHttpsUrl(url))
        throw new Error("Сервер вернул адрес без HTTPS. Укажите ссылку вручную.");
      set({ cover_url: url });
    } catch (e) {
      setUploadError((e as Error).message);
    } finally {
      setUploading(false);
      if (file.current) file.current.value = "";
    }
  }
  const warnings = [...themeWarnings(effective)];
  for (const w of serverWarnings)
    if (!warnings.some((x) => x.code === w.code)) warnings.push(w);

  return (
    <fieldset className="theme-editor" disabled={disabled}>
      <legend>
        <Palette size={18} aria-hidden="true" />
        {title}
      </legend>
      <p className="helper theme-source">
        {value === null
          ? inheritNote
          : own
            ? `Шаблон «${themeCatalog.presets.find((p) => p.id === own)?.label ?? own}»${
                Object.keys(value).length > 1 ? " с вашими изменениями" : ""
              }.`
            : "Ваши настройки поверх унаследованного стиля."}
      </p>

      <div
        className="theme-presets"
        role="group"
        aria-label="Готовые шаблоны оформления"
      >
        {gallery.map((p) => {
          const t = resolveTheme(p.theme, null, inherited);
          const selected = own === p.id;
          return (
            <button
              type="button"
              key={p.id}
              className="theme-preset-card"
              aria-pressed={selected}
              onClick={() => onChange({ preset: p.id })}
            >
              <span
                className="theme-swatch"
                aria-hidden="true"
                style={{
                  background: t.background,
                  fontFamily: fontStack(t.font),
                }}
              >
                <span
                  className="theme-swatch-card"
                  style={{ background: t.surface, color: t.text }}
                >
                  Аа
                </span>
                <span
                  className={`theme-swatch-button btn-${t.button_style}`}
                  style={
                    t.button_style === "outline"
                      ? {
                          color: t.primary,
                          boxShadow: `inset 0 0 0 2px ${t.primary}`,
                        }
                      : { background: t.primary, color: t.button_text }
                  }
                />
              </span>
              <span className="theme-preset-label">
                {selected && <Check size={14} aria-hidden="true" />}
                {p.label}
              </span>
              {suggested === p.id && (
                <span className="theme-preset-tip">Для вашего бизнеса</span>
              )}
            </button>
          );
        })}
      </div>

      <div className="theme-colors">
        {colorLabels.map(([key, label, hint]) => (
          <ColorRow
            key={key}
            id={`${uid}-${key}`}
            label={label}
            hint={hint}
            value={effective[key]}
            own={!!value && (key in value || !!own)}
            onCommit={(hex) => set({ [key]: hex })}
          />
        ))}
      </div>

      <div className="theme-selects">
        <label>
          Шрифт
          <select
            value={effective.font}
            style={{ fontFamily: fontStack(effective.font) }}
            onChange={(e) =>
              set({ font: e.target.value as ThemeResolved["font"] })
            }
          >
            {themeCatalog.fonts.map((f) => (
              <option key={f.id} value={f.id} style={{ fontFamily: f.stack }}>
                {f.label} — {FONT_SAMPLE}
              </option>
            ))}
          </select>
          <span
            className="theme-font-sample"
            aria-hidden="true"
            style={{ fontFamily: fontStack(effective.font) }}
          >
            {FONT_SAMPLE} · Добро пожаловать
          </span>
        </label>
        <label>
          Скругление
          <select
            value={effective.radius}
            onChange={(e) =>
              set({ radius: e.target.value as ThemeResolved["radius"] })
            }
          >
            {themeCatalog.radii.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Кнопки
          <select
            value={effective.button_style}
            onChange={(e) =>
              set({
                button_style: e.target.value as ThemeResolved["button_style"],
              })
            }
          >
            {themeCatalog.button_styles.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Тема для гостей
          <select
            value={effective.mode}
            onChange={(e) =>
              set({ mode: e.target.value as ThemeResolved["mode"] })
            }
          >
            {themeCatalog.modes.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="theme-cover">
        <label htmlFor={`${uid}-cover`}>
          Обложка · HTTPS-ссылка на изображение
        </label>
        <div className="theme-cover-row">
          <input
            id={`${uid}-cover`}
            type="url"
            inputMode="url"
            maxLength={2048}
            placeholder={effective.cover_url ?? "https://example.com/cover.jpg"}
            aria-invalid={coverInvalid || undefined}
            aria-describedby={`${uid}-cover-hint`}
            value={cover}
            onChange={(e) => {
              const next = e.target.value.trim();
              setCover(e.target.value);
              if (next === "") set({ cover_url: null });
              else if (isHttpsUrl(next)) set({ cover_url: next });
            }}
            onBlur={() => {
              if (cover.trim() !== "" && !isHttpsUrl(cover.trim()))
                setCover(value?.cover_url ?? "");
            }}
          />
          <button
            type="button"
            className="button secondary"
            disabled={uploading}
            onClick={() => file.current?.click()}
          >
            <ImagePlus size={16} aria-hidden="true" />
            {uploading ? "Загружаем…" : "Загрузить"}
          </button>
          <input
            ref={file}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            aria-label="Файл обложки"
            onChange={(e) => {
              const picked = e.target.files?.[0];
              if (picked) void upload(picked);
            }}
          />
        </div>
        <small id={`${uid}-cover-hint`} className="theme-hint">
          {coverInvalid
            ? "Ссылка не сохранится: нужен адрес, начинающийся с https://"
            : value?.cover_url
              ? "Обложка показывается над заголовком."
              : effective.cover_url
                ? "Пусто — используется унаследованная обложка."
                : "Необязательно. Широкое фото, например 1200×600."}
        </small>
        {uploadError && (
          <small role="alert" className="theme-hint theme-error">
            {uploadError}
          </small>
        )}
      </div>

      <div className="theme-warnings" role="status" aria-live="polite">
        {warnings.length > 0 && (
          <ul>
            {warnings.map((w) => (
              <li key={w.code}>
                <AlertTriangle size={16} aria-hidden="true" />
                <span>
                  {w.message} Контраст {w.ratio.toFixed(2)}:1, рекомендуем не
                  меньше {w.minimum}:1. Сохранить всё равно можно.
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="theme-actions">
        <button
          type="button"
          className="button secondary"
          disabled={!own || Object.keys(value ?? {}).length <= 1}
          onClick={() => own && onChange({ preset: own })}
        >
          <RotateCcw size={16} aria-hidden="true" />
          Сбросить к пресету
        </button>
        <button
          type="button"
          className="button secondary"
          disabled={value === null}
          onClick={() => onChange(null)}
        >
          <Undo2 size={16} aria-hidden="true" />
          {inheritLabel}
        </button>
      </div>
    </fieldset>
  );
}
