import { useEffect, useState } from "react";
import { ArrowUpRight, Check, Eye, Save, X } from "lucide-react";
import { api, type OrganizationTheme } from "../../shared/api";
import { ThemeEditor } from "./ThemeEditor";
import {
  ORG_FALLBACK,
  PAGE_LEGACY,
  previewTheme,
  resolveTheme,
  sameTheme,
  type Theme,
} from "./brandTheme";
import "../../styles/editor.css";
import "../pages/pages.css";

/** Organization-wide brand theme (owner/admin only; editors get 403 from the API). */
export function OrgThemePanel({
  org,
  name,
  onClose,
  onDirty,
}: {
  org: number;
  name: string;
  onClose: () => void;
  /** Hooks into the app's unsaved-changes navigation guard. */
  onDirty: (dirty: boolean) => void;
}) {
  const [saved, setSaved] = useState<OrganizationTheme | null>(null),
    [draft, setDraft] = useState<Theme | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const dirty = !!saved && !sameTheme(saved.theme, draft);
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  useEffect(() => {
    let current = true;
    setSaved(null);
    setError("");
    setNotice("");
    api<OrganizationTheme>(`organizations/${org}/theme`)
      .then((t) => {
        if (!current) return;
        setSaved(t);
        setDraft(t.theme);
      })
      .catch((e) => current && setError((e as Error).message));
    return () => {
      current = false;
    };
  }, [org]);
  useEffect(() => {
    function warn(e: BeforeUnloadEvent) {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  async function save() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await api<OrganizationTheme>(
        `organizations/${org}/theme`,
        "PATCH",
        { theme: draft },
      );
      setSaved(result);
      setDraft(result.theme);
      setNotice(
        "Фирменный стиль сохранён. Черновики уже используют его; опубликованные страницы и меню обновятся после повторной публикации.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function close() {
    if (
      dirty &&
      !window.confirm("Закрыть фирменный стиль? Несохранённые изменения будут потеряны.")
    )
      return;
    onClose();
  }
  const inherited = resolveTheme(null, null, ORG_FALLBACK);
  const effective = resolveTheme(draft, null, inherited);
  const look = previewTheme(effective, PAGE_LEGACY);
  return (
    <section className="cell org-theme-panel" aria-labelledby="org-theme-title">
      <div className="cell-title">
        <h2 id="org-theme-title">Фирменный стиль · {name}</h2>
        <button
          type="button"
          className="icon-button"
          aria-label="Закрыть фирменный стиль"
          onClick={close}
        >
          <X size={18} />
        </button>
      </div>
      <p className="helper">
        Общий стиль для всех страниц, меню и магазинов организации. Страница или
        меню со своим оформлением его переопределяют. Опубликованные страницы
        обновятся только после повторной публикации.
      </p>
      {error && (
        <div role="alert" className="error">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="success">
          <Check size={18} />
          {notice}
        </div>
      )}
      {!saved ? (
        !error && (
          <p className="helper" role="status">
            Загружаем фирменный стиль…
          </p>
        )
      ) : (
        <form
          className="org-theme-layout"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="org-theme-fields">
            <ThemeEditor
              title="Стиль организации"
              value={draft}
              inherited={inherited}
              org={org}
              disabled={busy}
              serverWarnings={dirty ? [] : saved.theme_warnings}
              suggested={saved.suggested_preset}
              inheritLabel="Сбросить к стандартному"
              inheritNote="Стиль не задан: страницы выглядят как раньше (по выбранному цвету), меню — в классическом стиле."
              onChange={(theme) => {
                setDraft(theme);
                setNotice("");
              }}
            />
            <div className="editor-actions">
              <button className="button primary" disabled={busy || !dirty}>
                <Save size={17} />
                {busy ? "Сохраняем…" : "Сохранить стиль"}
              </button>
              {dirty && (
                <button
                  type="button"
                  className="text-link"
                  disabled={busy}
                  onClick={() => setDraft(saved.theme)}
                >
                  Отменить изменения
                </button>
              )}
            </div>
          </div>
          <aside className="preview-pane" aria-label="Предпросмотр стиля">
            <div className="preview-caption">
              <Eye size={16} />
              Предпросмотр
            </div>
            <div
              className={`page-preview ${look.themed ? look.className : "orange"}`}
              style={look.style}
            >
              {look.themed && effective.cover_url && (
                <img
                  className="preview-cover"
                  src={effective.cover_url}
                  alt=""
                  width="1200"
                  height="600"
                  referrerPolicy="no-referrer"
                />
              )}
              <div className="preview-business-header">
                <span className="eyebrow">ВАШ БИЗНЕС НА СВЯЗИ</span>
                <h2>{name}</h2>
                <p>Так гости увидят ваши страницы и меню.</p>
              </div>
              <section>
                <span className="preview-link">
                  Меню и заказ
                  <ArrowUpRight size={17} />
                </span>
              </section>
              <section>
                <h3>Часы работы</h3>
                <p>Ежедневно 9:00–22:00</p>
              </section>
              <small>Создано с DEO TAP</small>
            </div>
          </aside>
        </form>
      )}
    </section>
  );
}
