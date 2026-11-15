import { useEffect, useState } from "react";
import {
  ArrowUp,
  ArrowDown,
  ArrowUpRight,
  Check,
  Plus,
  Trash2,
  FileText,
  Globe,
  Save,
  Eye,
  ArrowLeft,
  Download,
} from "lucide-react";
import {
  api,
  type DigitalPage,
  type OrganizationTheme,
  type PageBlock,
} from "../../shared/api";
import { ThemeEditor } from "../theme/ThemeEditor";
import {
  PAGE_LEGACY,
  pageFallback,
  previewTheme,
  resolveTheme,
  type Theme,
} from "../theme/brandTheme";
import "../../styles/editor.css";
import "./pages.css";
const hostedQr = import.meta.env.VITE_HOSTED_SIWC === "1";
function newPage(): Partial<DigitalPage> {
  return {
    title: "",
    description: "",
    logo_url: "",
    accent: "orange",
    blocks: [],
    theme: null,
  };
}

export function Pages({
  org,
  startNew = false,
  role,
  onChange,
  onDirty,
}: {
  org: number;
  startNew?: boolean;
  role: string;
  onChange: () => Promise<void>;
  onDirty: (dirty: boolean) => void;
}) {
  const [pages, setPages] = useState<DigitalPage[]>([]),
    [draft, setDraft] = useState<Partial<DigitalPage> | null>(() =>
      startNew ? newPage() : null,
    ),
    [saved, setSaved] = useState<DigitalPage | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [dirty, setDirty] = useState(false),
    [preview, setPreview] = useState(false),
    [orgTheme, setOrgTheme] = useState<OrganizationTheme | null>(null);
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  const manager = ["owner", "admin"].includes(role);
  useEffect(() => {
    // New drafts have no server response yet; managers (who create pages) read
    // the organization style directly. Editors get it with each saved page.
    let current = true;
    setOrgTheme(null);
    if (manager)
      api<OrganizationTheme>(`organizations/${org}/theme`)
        .then((t) => current && setOrgTheme(t))
        .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [org, manager]);
  async function load() {
    const all = await api<DigitalPage[]>("pages");
    setPages(all.filter((p) => p.organization === org));
  }
  useEffect(() => {
    let current = true;
    setLoading(true);
    setSaved(null);
    setDirty(false);
    setError("");
    api<DigitalPage[]>("pages")
      .then((all) => {
        if (current) setPages(all.filter((p) => p.organization === org));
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
  }, [org]);
  function update(data: Partial<DigitalPage>) {
    setDraft((d) => ({ ...d, ...data }));
    setDirty(true);
    setNotice("");
  }
  function blocks(next: PageBlock[]) {
    update({ blocks: next });
  }
  function move(index: number, offset: number) {
    const list = [...(draft?.blocks ?? [])];
    [list[index], list[index + offset]] = [list[index + offset], list[index]];
    blocks(list);
  }
  function leave() {
    if (
      dirty &&
      !window.confirm(
        "Выйти из редактора? Несохранённые изменения будут потеряны.",
      )
    )
      return;
    setDraft(null);
    setError("");
    setNotice("");
    setDirty(false);
  }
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
    if (!draft) return;
    setBusy(true);
    setError("");
    try {
      const data = {
        organization: org,
        title: draft.title,
        description: draft.description,
        logo_url: draft.logo_url,
        accent: draft.accent,
        blocks: draft.blocks,
        theme: draft.theme ?? null,
      };
      const result = await api<DigitalPage>(
        draft.id ? `pages/${draft.id}` : "pages",
        draft.id ? "PATCH" : "POST",
        data,
      );
      setDraft(result);
      setSaved(result);
      setDirty(false);
      setNotice(
        "Черновик сохранён. Изменения появятся на публичной странице после публикации.",
      );
      await load();
      await onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function publish(remove = false) {
    if (!draft?.id) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<DigitalPage>(
        `pages/${draft.id}/${remove ? "unpublish" : "publish"}`,
        "POST",
      );
      setDraft(result);
      setSaved(result);
      setDirty(false);
      setNotice(
        remove
          ? "Страница снята с публикации. Открытие по ссылке и QR теперь недоступно."
          : hostedQr
            ? "Страница опубликована. Поделитесь ссылкой или скачайте QR для гостей."
            : "Страница опубликована. Поделитесь ссылкой с клиентами.",
      );
      await load();
      await onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (loading)
    return (
      <section className="cell empty" role="status">
        Загружаем страницы…
      </section>
    );
  if (!draft)
    return (
      <section>
        <div className="pages-heading">
          <p>
            Создайте страницу с контактами, ссылками и информацией для гостей.
          </p>
          <button
            className="button dark"
            disabled={!manager}
            onClick={() => {
              setDraft(newPage());
              setSaved(null);
              setError("");
              setNotice("");
              setDirty(false);
            }}
          >
            <Plus size={18} />
            Создать страницу
          </button>
        </div>
        {error && (
          <div role="alert" className="error">
            {error}
            <button
              className="text-link"
              onClick={() => {
                setError("");
                load().catch((e) => setError(e.message));
              }}
            >
              Повторить
            </button>
          </div>
        )}
        <div className="organization-grid">
          {pages.map((p) => (
            <article className="cell organization-cell" key={p.id}>
              <div className="cell-title">
                <FileText size={26} />
                <span className={`badge ${p.published ? "active" : "draft"}`}>
                  {p.published ? "Опубликована" : "Черновик"}
                </span>
              </div>
              <h2>{p.title}</h2>
              <p>
                {p.blocks.length} блоков ·{" "}
                {new Date(p.updated_at).toLocaleDateString("ru-RU")}
              </p>
              <button
                className="text-link"
                onClick={() => {
                  setDraft(structuredClone(p));
                  setSaved(p);
                  setDirty(false);
                  setError("");
                  setNotice("");
                }}
              >
                Редактировать <ArrowUpRight size={18} />
              </button>
              {p.published && (
                <>
                  <a
                    className="text-link"
                    href={`/p/${p.slug}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Открыть страницу <ArrowUpRight size={18} />
                  </a>
                  {hostedQr && (
                    <a
                      className="text-link"
                      href={`/api/v1/pages/${p.id}/qr`}
                      download={`deo-tap-page-${p.id}.svg`}
                    >
                      Скачать QR <Download size={17} />
                    </a>
                  )}
                </>
              )}
            </article>
          ))}
        </div>
        {!pages.length && (
          <section className="cell empty">
            <FileText size={40} />
            <h2>Ваш бизнес — на одной странице</h2>
            <p>
              {manager
                ? "Добавьте название, описание и первые кнопки."
                : "Попросите владельца создать первую страницу."}
            </p>
          </section>
        )}
      </section>
    );
  const orgLayer: Theme | null =
    (draft.id ? draft.organization_theme : orgTheme?.theme) ?? null;
  const inherited = resolveTheme(null, orgLayer, pageFallback(draft.accent));
  const effective = resolveTheme(draft.theme ?? null, orgLayer, pageFallback(draft.accent));
  const look = previewTheme(effective, PAGE_LEGACY);
  return (
    <section className="page-editor">
      <div className="editor-toolbar">
        <button className="text-link" onClick={leave}>
          <ArrowLeft size={17} />
          Все страницы
        </button>
        <span className="badge">
          {dirty
            ? "Есть несохранённые изменения"
            : saved?.published
              ? "Опубликована · редактируется черновик"
              : "Черновик"}
        </span>
        <button
          className="text-link preview-toggle"
          onClick={() => setPreview(!preview)}
        >
          <Eye size={17} />
          {preview ? "Редактор" : "Предпросмотр"}
        </button>
      </div>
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
      <div className={`editor-layout ${preview ? "show-preview" : ""}`}>
        <form
          className="editor-form cell"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <fieldset disabled={busy} className="editor-fields">
            <div className="cell-title">
              <h2>Оформление страницы</h2>
              <FileText size={20} />
            </div>
            <label>
              Название
              <input
                value={draft.title ?? ""}
                maxLength={160}
                required
                onChange={(e) => update({ title: e.target.value })}
                placeholder="Например, кафе «Аруу»"
              />
            </label>
            <label>
              Описание
              <textarea
                value={draft.description ?? ""}
                maxLength={2000}
                rows={3}
                onChange={(e) => update({ description: e.target.value })}
                placeholder="Расскажите гостям о вашем бизнесе"
              />
            </label>
            <label>
              Логотип · HTTPS-ссылка
              <input
                type="url"
                pattern="https://.*"
                maxLength={2048}
                value={draft.logo_url ?? ""}
                onChange={(e) => update({ logo_url: e.target.value })}
                placeholder="https://example.com/logo.png"
              />
            </label>
            {inherited.preset?.startsWith("legacy_") && (
            <label>
              Цвет кнопок
              <select
                value={draft.accent}
                onChange={(e) =>
                  update({ accent: e.target.value as DigitalPage["accent"] })
                }
              >
                <option value="orange">Тёплый оранжевый</option>
                <option value="forest">Лесной зелёный</option>
                <option value="graphite">Графит</option>
              </select>
            </label>
            )}
            <ThemeEditor
              value={draft.theme ?? null}
              inherited={inherited}
              org={org}
              disabled={busy}
              serverWarnings={dirty ? [] : (draft.theme_warnings ?? [])}
              suggested={orgLayer ? null : (orgTheme?.suggested_preset ?? null)}
              inheritNote={
                orgLayer
                  ? "Сейчас используется стиль организации."
                  : "Свой стиль не задан: страница выглядит как раньше, по выбранному цвету кнопок."
              }
              inheritLabel={
                orgLayer ? "Использовать стиль организации" : "Вернуть классический вид"
              }
              onChange={(theme) => update({ theme })}
            />
            <div className="block-heading">
              <h2>Блоки страницы</h2>
              <small>{draft.blocks?.length ?? 0} / 30</small>
            </div>
            <p className="helper">
              Ссылки на сайт, меню, мессенджеры и карты; телефон или текст с
              адресом и часами работы.
            </p>
            {draft.blocks?.map((b, index) => (
              <fieldset key={index} className="block-editor">
                <legend>Блок {index + 1}</legend>
                <div className="block-controls">
                  <span>
                    {b.kind === "link"
                      ? "Кнопка-ссылка"
                      : b.kind === "phone"
                        ? "Телефон"
                        : "Текст"}
                  </span>
                  <button
                    type="button"
                    className="icon-button"
                    disabled={index === 0 || busy}
                    aria-label={`Поднять блок ${index + 1}`}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp size={16} />
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    disabled={index === (draft.blocks?.length ?? 0) - 1 || busy}
                    aria-label={`Опустить блок ${index + 1}`}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown size={16} />
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    disabled={busy}
                    aria-label={`Удалить блок ${index + 1}`}
                    onClick={() =>
                      blocks(draft.blocks!.filter((_, i) => i !== index))
                    }
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
                <label>
                  Заголовок
                  <input
                    required
                    maxLength={120}
                    value={b.title}
                    onChange={(e) =>
                      blocks(
                        draft.blocks!.map((item, i) =>
                          i === index
                            ? { ...item, title: e.target.value }
                            : item,
                        ),
                      )
                    }
                  />
                </label>
                <label>
                  {b.kind === "link"
                    ? "HTTPS-ссылка"
                    : b.kind === "phone"
                      ? "Номер телефона"
                      : "Текст"}
                  {b.kind === "text" ? (
                    <textarea
                      required
                      maxLength={2000}
                      rows={3}
                      value={b.value}
                      onChange={(e) =>
                        blocks(
                          draft.blocks!.map((item, i) =>
                            i === index
                              ? { ...item, value: e.target.value }
                              : item,
                          ),
                        )
                      }
                    />
                  ) : (
                    <input
                      required
                      type={b.kind === "phone" ? "tel" : "url"}
                      pattern={
                        b.kind === "link" ? "https://.*" : "\\+?[0-9 ()-]{5,30}"
                      }
                      maxLength={b.kind === "phone" ? 30 : 2000}
                      value={b.value}
                      placeholder={
                        b.kind === "phone" ? "+996 555 123 456" : "https://…"
                      }
                      onChange={(e) =>
                        blocks(
                          draft.blocks!.map((item, i) =>
                            i === index
                              ? { ...item, value: e.target.value }
                              : item,
                          ),
                        )
                      }
                    />
                  )}
                </label>
              </fieldset>
            ))}
            <div className="add-blocks">
              {(["link", "phone", "text"] as const).map((kind) => (
                <button
                  className="button secondary"
                  type="button"
                  key={kind}
                  disabled={busy || (draft.blocks?.length ?? 0) >= 30}
                  onClick={() =>
                    blocks([
                      ...(draft.blocks ?? []),
                      { kind, title: "", value: "" },
                    ])
                  }
                >
                  <Plus size={16} />
                  {kind === "link"
                    ? "Ссылка"
                    : kind === "phone"
                      ? "Телефон"
                      : "Текст"}
                </button>
              ))}
            </div>
            <div className="editor-actions">
              <button className="button primary" disabled={busy}>
                <Save size={17} />
                {busy ? "Сохраняем…" : "Сохранить черновик"}
              </button>
              <button
                type="button"
                className="button dark"
                disabled={busy || dirty || !draft.id || !manager}
                onClick={() => publish()}
              >
                <Globe size={17} />
                Опубликовать
              </button>
              {saved?.published && manager && (
                <button
                  type="button"
                  className="text-link"
                  disabled={busy || dirty}
                  onClick={() => publish(true)}
                >
                  Снять с публикации
                </button>
              )}
            </div>
            <p className="helper">
              {!manager
                ? "Редактор сохраняет черновики. Публикует владелец или администратор."
                : dirty
                  ? "Сначала сохраните черновик, затем опубликуйте."
                  : "Сохранение черновика не меняет уже опубликованную страницу."}
            </p>
            {saved?.published && (
              <div className="editor-actions">
                <a
                  className="text-link"
                  target="_blank"
                  rel="noreferrer"
                  href={`/p/${saved.slug}`}
                >
                  Открыть опубликованную страницу <ArrowUpRight size={17} />
                </a>
                {hostedQr && (
                  <a
                    className="text-link"
                    href={`/api/v1/pages/${saved.id}/qr`}
                    download={`deo-tap-page-${saved.id}.svg`}
                  >
                    Скачать QR <Download size={17} />
                  </a>
                )}
              </div>
            )}
          </fieldset>
        </form>
        <aside className="preview-pane">
          <div className="preview-caption">
            <Eye size={16} />
            Предпросмотр · ещё не публикация
          </div>
          <div
            className={`page-preview ${look.themed ? look.className : draft.accent}`}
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
              {draft.logo_url?.startsWith("https://") && (
                <img
                  src={draft.logo_url}
                  alt="Логотип"
                  referrerPolicy="no-referrer"
                />
              )}
              <span className="eyebrow">ВАШ БИЗНЕС НА СВЯЗИ</span>
              <h2>{draft.title || "Название вашей страницы"}</h2>
              <p>{draft.description || "Здесь появится описание бизнеса."}</p>
            </div>
            {draft.blocks?.map((b, i) => (
              <section key={i}>
                {b.kind === "text" ? (
                  <>
                    <h3>{b.title || "Заголовок"}</h3>
                    <p>{b.value || "Ваш текст"}</p>
                  </>
                ) : (
                  <span className="preview-link">
                    {b.title || "Название кнопки"}
                    <ArrowUpRight size={17} />
                  </span>
                )}
              </section>
            ))}
            <small>Создано с DEO TAP</small>
          </div>
        </aside>
      </div>
    </section>
  );
}
