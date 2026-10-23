import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  ArrowUpRight,
  Plus,
  Trash2,
  Save,
  Globe,
  Eye,
  UtensilsCrossed,
  Check,
  Download,
} from "lucide-react";
import { api, type DigitalMenu, type MenuCategory, type MenuItem } from "./api";
const hostedQr = import.meta.env.VITE_HOSTED_SIWC === "1";
const blankItem = (): MenuItem => ({
  title: "",
  title_kg: "",
  title_en: "",
  description: "",
  description_kg: "",
  description_en: "",
  price: "0.00",
  image_url: "",
  available: true,
});
export function Menus({
  org,
  role,
  onChange,
  onDirty,
}: {
  org: number;
  role: string;
  onChange: () => Promise<void>;
  onDirty: (dirty: boolean) => void;
}) {
  const [menus, setMenus] = useState<DigitalMenu[]>([]),
    [draft, setDraft] = useState<Partial<DigitalMenu> | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [dirty, setDirty] = useState(false),
    [preview, setPreview] = useState(false),
    [language, setLanguage] = useState<"ru" | "kg" | "en">("ru");
  const manager = ["owner", "admin"].includes(role);
  const titleKey =
    language === "ru" ? "title" : language === "kg" ? "title_kg" : "title_en";
  const descriptionKey =
    language === "ru"
      ? "description"
      : language === "kg"
        ? "description_kg"
        : "description_en";
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  useEffect(() => {
    let current = true;
    setLoading(true);
    api<DigitalMenu[]>("menus")
      .then((all) => {
        if (current) setMenus(all.filter((m) => m.organization === org));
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
  async function refresh() {
    const all = await api<DigitalMenu[]>("menus");
    setMenus(all.filter((m) => m.organization === org));
    await onChange();
  }
  function update(data: Partial<DigitalMenu>) {
    setDraft((d) => ({ ...d, ...data }));
    setDirty(true);
    setNotice("");
  }
  function categories(next: MenuCategory[]) {
    update({ categories: next });
  }
  function category(index: number, data: Partial<MenuCategory>) {
    categories(
      draft!.categories!.map((c, i) => (i === index ? { ...c, ...data } : c)),
    );
  }
  function item(ci: number, ii: number, data: Partial<MenuItem>) {
    category(ci, {
      items: draft!.categories![ci].items.map((x, i) =>
        i === ii ? { ...x, ...data } : x,
      ),
    });
  }
  function moveCategory(i: number, d: number) {
    const next = [...draft!.categories!];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    categories(next);
  }
  function moveItem(ci: number, i: number, d: number) {
    const next = [...draft!.categories![ci].items];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    category(ci, { items: next });
  }
  function leave() {
    if (
      dirty &&
      !window.confirm("Выйти из меню? Несохранённые изменения будут потеряны.")
    )
      return;
    setDraft(null);
    setDirty(false);
    setError("");
    setNotice("");
  }
  async function save() {
    if (!draft) return;
    setBusy(true);
    setError("");
    try {
      if (
        !draft.title?.trim() ||
        draft.categories?.some(
          (c) => !c.title.trim() || c.items.some((i) => !i.title.trim()),
        )
      ) {
        setLanguage("ru");
        throw new Error(
          "Заполните названия меню, категорий и блюд на русском. Переводы можно добавить позже.",
        );
      }
      const { id, slug, published, published_at, updated_at, ...content } =
        draft;
      const result = await api<DigitalMenu>(
        id ? `menus/${id}` : "menus",
        id ? "PATCH" : "POST",
        { ...content, organization: org },
      );
      setDraft(result);
      setDirty(false);
      setNotice(
        "Черновик сохранён. Опубликуйте, чтобы гости увидели изменения.",
      );
      await refresh();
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
      const result = await api<DigitalMenu>(
        `menus/${draft.id}/${remove ? "unpublish" : "publish"}`,
        "POST",
      );
      setDraft(result);
      setNotice(
        remove
          ? "Меню снято с публикации. Открытие по ссылке и QR теперь недоступно."
          : hostedQr
            ? "Меню опубликовано. Поделитесь ссылкой или скачайте QR для гостей."
            : "Меню опубликовано. Поделитесь ссылкой с гостями.",
      );
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (loading)
    return (
      <section className="cell empty" role="status">
        Загружаем меню…
      </section>
    );
  if (!draft)
    return (
      <section>
        <div className="pages-heading">
          <p>Блюда, цены и наличие. Меню открывается у гостя без приложения.</p>
          <button
            className="button dark"
            disabled={!manager}
            onClick={() => {
              setDraft({
                title: "",
                title_kg: "",
                title_en: "",
                description: "",
                description_kg: "",
                description_en: "",
                categories: [],
              });
              setLanguage("ru");
              setPreview(false);
              setDirty(false);
              setError("");
              setNotice("");
            }}
          >
            <Plus size={18} />
            Создать меню
          </button>
        </div>
        {error && (
          <div role="alert" className="error">
            {error}
            <button
              className="text-link"
              onClick={() => {
                setError("");
                refresh().catch((e) => setError(e.message));
              }}
            >
              Повторить
            </button>
          </div>
        )}
        <div className="organization-grid">
          {menus.map((m) => (
            <article className="cell organization-cell" key={m.id}>
              <div className="cell-title">
                <UtensilsCrossed size={25} />
                <span className={`badge ${m.published ? "active" : "draft"}`}>
                  {m.published ? "Опубликовано" : "Черновик"}
                </span>
              </div>
              <h2>{m.title}</h2>
              <p>
                {m.categories.length} категорий ·{" "}
                {m.categories.reduce((n, c) => n + c.items.length, 0)} блюд
              </p>
              <button
                className="text-link"
                onClick={() => {
                  setDraft(structuredClone(m));
                  setLanguage("ru");
                  setPreview(false);
                  setDirty(false);
                  setError("");
                  setNotice("");
                }}
              >
                Редактировать <ArrowUpRight size={17} />
              </button>
              {m.published && (
                <>
                  <a
                    className="text-link"
                    target="_blank"
                    rel="noreferrer"
                    href={`/m/${m.slug}`}
                  >
                    Открыть меню <ArrowUpRight size={17} />
                  </a>
                  {hostedQr && (
                    <a
                      className="text-link"
                      href={`/api/v1/menus/${m.id}/qr`}
                      download={`deo-tap-menu-${m.id}.svg`}
                    >
                      Скачать QR <Download size={17} />
                    </a>
                  )}
                </>
              )}
            </article>
          ))}
        </div>
        {!menus.length && (
          <section className="cell empty">
            <UtensilsCrossed size={40} />
            <h2>Меню, которое всегда под рукой</h2>
            <p>
              {manager
                ? "Начните с первой категории и любимого блюда гостей."
                : "Попросите владельца создать первое меню."}
            </p>
          </section>
        )}
      </section>
    );
  return (
    <section className="menu-editor">
      <div className="editor-toolbar">
        <button className="text-link" disabled={busy} onClick={leave}>
          <ArrowLeft size={17} />
          Все меню
        </button>
        <span className="badge">
          {dirty
            ? "Есть несохранённые изменения"
            : draft.published
              ? "Опубликовано · редактируется черновик"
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
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="success" role="status">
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
              <h2>Настройки меню</h2>
              <UtensilsCrossed size={21} />
            </div>
            <div
              className="language-tabs"
              role="group"
              aria-label="Язык редактирования"
            >
              {(["ru", "kg", "en"] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  aria-pressed={language === lang}
                  onClick={() => setLanguage(lang)}
                >
                  {lang.toUpperCase()}
                </button>
              ))}
            </div>
            <p className="helper">
              Русский — основной. Для гостей без перевода показывается русский
              текст.
            </p>
            <label>
              Название меню · {language.toUpperCase()}
              <input
                required={language === "ru"}
                maxLength={160}
                value={draft[titleKey] ?? ""}
                onChange={(e) => update({ [titleKey]: e.target.value })}
                placeholder="Например, меню кафе «Аруу»"
              />
            </label>
            <label>
              Описание · {language.toUpperCase()}
              <textarea
                rows={3}
                maxLength={2000}
                value={draft[descriptionKey] ?? ""}
                onChange={(e) => update({ [descriptionKey]: e.target.value })}
              />
            </label>
            <div className="block-heading">
              <h2>Категории и блюда</h2>
              <small>{draft.categories?.length ?? 0} / 30</small>
            </div>
            {draft.categories?.map((c, ci) => (
              <fieldset className="category-editor" key={ci}>
                <legend>Категория {ci + 1}</legend>
                <div className="block-controls">
                  <span>{c.title || "Новая категория"}</span>
                  <button
                    type="button"
                    className="icon-button"
                    disabled={ci === 0}
                    aria-label={`Поднять категорию ${ci + 1}`}
                    onClick={() => moveCategory(ci, -1)}
                  >
                    <ArrowUp size={16} />
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    disabled={ci === (draft.categories?.length ?? 0) - 1}
                    aria-label={`Опустить категорию ${ci + 1}`}
                    onClick={() => moveCategory(ci, 1)}
                  >
                    <ArrowDown size={16} />
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`Удалить категорию ${ci + 1}`}
                    onClick={() => {
                      if (
                        c.items.length &&
                        !window.confirm(
                          "Удалить категорию вместе с блюдами из черновика?",
                        )
                      )
                        return;
                      categories(draft.categories!.filter((_, i) => i !== ci));
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
                <label>
                  Название категории · {language.toUpperCase()}
                  <input
                    required={language === "ru"}
                    maxLength={160}
                    value={c[titleKey]}
                    onChange={(e) =>
                      category(ci, { [titleKey]: e.target.value })
                    }
                  />
                </label>
                {c.items.map((dish, ii) => (
                  <fieldset className="dish-editor" key={ii}>
                    <legend>Блюдо {ii + 1}</legend>
                    <div className="block-controls">
                      <span>{dish.title || "Новое блюдо"}</span>
                      <button
                        type="button"
                        className="icon-button"
                        disabled={ii === 0}
                        aria-label={`Поднять блюдо ${ii + 1} категории ${ci + 1}`}
                        onClick={() => moveItem(ci, ii, -1)}
                      >
                        <ArrowUp size={16} />
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        disabled={ii === c.items.length - 1}
                        aria-label={`Опустить блюдо ${ii + 1} категории ${ci + 1}`}
                        onClick={() => moveItem(ci, ii, 1)}
                      >
                        <ArrowDown size={16} />
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`Удалить блюдо ${ii + 1} категории ${ci + 1}`}
                        onClick={() =>
                          category(ci, {
                            items: c.items.filter((_, i) => i !== ii),
                          })
                        }
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                    <label>
                      Название блюда · {language.toUpperCase()}
                      <input
                        required={language === "ru"}
                        maxLength={160}
                        value={dish[titleKey]}
                        onChange={(e) =>
                          item(ci, ii, { [titleKey]: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      Описание блюда · {language.toUpperCase()}
                      <textarea
                        rows={2}
                        maxLength={2000}
                        value={dish[descriptionKey]}
                        onChange={(e) =>
                          item(ci, ii, { [descriptionKey]: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      Цена · сом
                      <input
                        inputMode="decimal"
                        required
                        pattern="[0-9]+(\.[0-9]{1,2})?"
                        maxLength={13}
                        value={dish.price}
                        onChange={(e) =>
                          item(ci, ii, {
                            price: e.target.value.replace(",", "."),
                          })
                        }
                      />
                    </label>
                    <label>
                      Фото · HTTPS-ссылка
                      <input
                        type="url"
                        pattern="https://.*"
                        maxLength={2048}
                        value={dish.image_url}
                        onChange={(e) =>
                          item(ci, ii, { image_url: e.target.value })
                        }
                        placeholder="https://example.com/dish.jpg"
                      />
                    </label>
                    <label className="checkbox-label">
                      <input
                        type="checkbox"
                        checked={dish.available}
                        onChange={(e) =>
                          item(ci, ii, { available: e.target.checked })
                        }
                      />
                      Есть в наличии
                    </label>
                  </fieldset>
                ))}
                <button
                  type="button"
                  className="button secondary"
                  disabled={
                    c.items.length >= 100 ||
                    draft.categories!.reduce((n, c) => n + c.items.length, 0) >=
                      300
                  }
                  onClick={() =>
                    category(ci, { items: [...c.items, blankItem()] })
                  }
                >
                  <Plus size={16} />
                  Добавить блюдо
                </button>
              </fieldset>
            ))}
            <button
              type="button"
              className="button secondary"
              disabled={(draft.categories?.length ?? 0) >= 30}
              onClick={() =>
                categories([
                  ...(draft.categories ?? []),
                  { title: "", title_kg: "", title_en: "", items: [] },
                ])
              }
            >
              <Plus size={17} />
              Добавить категорию
            </button>
            <div className="editor-actions">
              <button className="button primary">
                <Save size={17} />
                {busy ? "Сохраняем…" : "Сохранить черновик"}
              </button>
              <button
                className="button dark"
                type="button"
                disabled={dirty || !draft.id || !manager}
                onClick={() => publish()}
              >
                <Globe size={17} />
                Опубликовать
              </button>
              {draft.published && manager && (
                <button
                  className="text-link"
                  type="button"
                  disabled={dirty}
                  onClick={() => publish(true)}
                >
                  Снять с публикации
                </button>
              )}
            </div>
            <p className="helper">
              {dirty
                ? "Сначала сохраните черновик. Изменения станут видны гостям после публикации."
                : !manager
                  ? "Редактор сохраняет черновики, владелец или администратор публикует."
                  : "Снятие с публикации отключит открытие этого меню по ссылке и QR."}
            </p>
            {draft.published && (
              <div className="editor-actions">
                <a
                  className="text-link"
                  target="_blank"
                  rel="noreferrer"
                  href={`/m/${draft.slug}`}
                >
                  Открыть опубликованное меню <ArrowUpRight size={17} />
                </a>
                {hostedQr && (
                  <a
                    className="text-link"
                    href={`/api/v1/menus/${draft.id}/qr`}
                    download={`deo-tap-menu-${draft.id}.svg`}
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
            Предпросмотр · {language.toUpperCase()}
          </div>
          <div className="menu-preview">
            <span className="eyebrow">МЕНЮ · DEO TAP</span>
            <h2>{draft[titleKey] || draft.title || "Название меню"}</h2>
            <p>{draft[descriptionKey] || draft.description}</p>
            {draft.categories?.map((c, i) => (
              <section key={i}>
                <h3>{c[titleKey] || c.title || "Категория"}</h3>
                <div className="preview-menu-grid">
                  {c.items.map((dish, j) => (
                    <article
                      className={`preview-dish${dish.available ? "" : " unavailable"}`}
                      key={j}
                    >
                      {dish.image_url.startsWith("https://") && (
                        <div className="preview-dish-photo">
                          <img
                            src={dish.image_url}
                            alt={dish[titleKey] || dish.title}
                            width="800"
                            height="600"
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                          />
                        </div>
                      )}
                      <div className="preview-dish-content">
                        <h4>{dish[titleKey] || dish.title || "Блюдо"}</h4>
                        {(dish[descriptionKey] || dish.description) && (
                          <p>{dish[descriptionKey] || dish.description}</p>
                        )}
                        <div className="preview-dish-meta">
                          <strong>{dish.price || "0"} сом</strong>
                          {!dish.available && (
                            <span className="badge">Нет в наличии</span>
                          )}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            ))}
            <small>Создано с DEO TAP</small>
          </div>
        </aside>
      </div>
    </section>
  );
}
