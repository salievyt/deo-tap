import { useEffect, useRef, useState } from "react";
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
import {
  api,
  type DigitalMenu,
  type MenuCategory,
  type MenuItem,
  type OrganizationTheme,
} from "../../shared/api";
import { ThemeEditor } from "../theme/ThemeEditor";
import {
  MENU_DEFAULT,
  previewTheme,
  resolveTheme,
  type Theme,
} from "../theme/brandTheme";
import "../../styles/editor.css";
import "./menus.css";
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
function newMenu(kind?: DigitalMenu["kind"]): Partial<DigitalMenu> {
  return {
    kind,
    title: "",
    title_kg: "",
    title_en: "",
    description: "",
    description_kg: "",
    description_en: "",
    categories: [],
    theme: null,
  };
}

export function Menus({
  org,
  kind,
  startNew = false,
  role,
  onChange,
  onDirty,
}: {
  org: number;
  kind?: DigitalMenu["kind"];
  startNew?: boolean;
  role: string;
  onChange: () => Promise<void>;
  onDirty: (dirty: boolean) => void;
}) {
  const [menus, setMenus] = useState<DigitalMenu[]>([]),
    [draft, setDraft] = useState<Partial<DigitalMenu> | null>(() =>
      startNew ? newMenu(kind) : null,
    ),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [dirty, setDirty] = useState(false),
    [preview, setPreview] = useState(false),
    [language, setLanguage] = useState<"ru" | "kg" | "en">("ru");
  const [stock, setStock] = useState<{
    categories: MenuCategory[];
    version: string;
  } | null>(null);
  const [stats, setStats] = useState<{
    total: number;
    days: { day: string; views: number }[];
  } | null>(null);
  const [quick, setQuick] = useState(false);
  const [orgTheme, setOrgTheme] = useState<OrganizationTheme | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const revision = useRef(0);
  const latestDraft = useRef(draft);
  latestDraft.current = draft;
  const store = draft?.kind === "store";
  const listLabel =
    kind === "store"
      ? "Все магазины"
      : kind === "menu"
        ? "Все меню"
        : "Все меню и магазины";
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
    // Organization style for new drafts (managers only; editors get it per menu).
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
    revision.current++;
    setError("");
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
    setStock(null);
    setStats(null);
    setQuick(false);
    setDirty(false);
    setError("");
    setNotice("");
  }
  useEffect(() => {
    if (!dirty || !draft || error || busy) return;
    if (
      !draft.title?.trim() ||
      draft.categories?.some(
        (c) =>
          !c.title.trim() ||
          c.items.some(
            (i) => !i.title.trim() || !/^\d{1,10}(?:\.\d{1,2})?$/.test(i.price),
          ),
      )
    )
      return;
    const timer = window.setTimeout(() => {
      void save(true);
    }, 1400);
    return () => window.clearTimeout(timer);
  }, [draft, dirty, busy, error, saving]);
  async function save(automatic = false) {
    if (!draft || savingRef.current) return;
    savingRef.current = true;
    const savedRevision = revision.current;
    const savedId = draft.id;
    setSaving(true);
    if (!automatic) setBusy(true);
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
          "Заполните название проекта, категорий и позиций на русском. Переводы можно добавить позже.",
        );
      }
      if (store && !/^[0-9]{8,15}$/.test(draft.order_phone ?? ""))
        throw new Error("Укажите WhatsApp: 8–15 цифр с кодом страны.");
      const { id, slug, published, published_at, updated_at, ...content } =
        draft;
      const result = await api<DigitalMenu>(
        id ? `menus/${id}` : "menus",
        id ? "PATCH" : "POST",
        { ...content, organization: org, if_updated_at: updated_at },
      );
      if (latestDraft.current?.id !== savedId) return;
      if (revision.current === savedRevision) {
        setDraft(result);
        setDirty(false);
      } else {
        setDraft((current) => ({
          ...current,
          id: result.id,
          slug: result.slug,
          updated_at: result.updated_at,
        }));
      }
      setNotice(
        automatic
          ? "Черновик сохранён автоматически. Изменения увидят гости после публикации."
          : "Черновик сохранён. Опубликуйте, чтобы гости увидели изменения.",
      );
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      savingRef.current = false;
      setSaving(false);
      setBusy(false);
    }
  }
  async function openTools(menu: DigitalMenu, availability = false) {
    setError("");
    setStats(null);
    setStock(null);
    setQuick(availability);
    try {
      if (availability) setStock(await api(`menus/${menu.id}/availability`));
      else setStats(await api(`menus/${menu.id}/stats`));
      setDraft(structuredClone(menu));
      setDirty(false);
      setPreview(false);
      setNotice("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function toggleStock(ci: number, ii: number, available: boolean) {
    if (!draft?.id || !stock) return;
    setBusy(true);
    setError("");
    try {
      setStock(
        await api(`menus/${draft.id}/availability`, "PATCH", {
          category: ci,
          item: ii,
          available,
          version: stock.version,
        }),
      );
      setNotice("Наличие обновлено. Изменение уже видно гостям.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function photo(file: File, ci: number, ii: number) {
    setBusy(true);
    setError("");
    try {
      const { uploadMenuPhoto } = await import("./menuPhoto");
      const url = await uploadMenuPhoto(file, org);
      item(ci, ii, { image_url: url });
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
  const visibleMenus = menus.filter(
    (menu) => !kind || (menu.kind ?? "menu") === kind,
  );
  if (!draft)
    return (
      <section>
        <div className="pages-heading">
          <p>
            {kind === "store"
              ? "Создайте витрину с заказами в WhatsApp."
              : kind === "menu"
                ? "Создайте электронное меню для гостей."
                : "Создайте электронное меню или интернет-магазин с заказами в WhatsApp."}
          </p>
          <button
            className="button dark"
            disabled={!manager}
            onClick={() => {
              setDraft(newMenu(kind));
              setLanguage("ru");
              setPreview(false);
              setDirty(false);
              setError("");
              setNotice("");
            }}
          >
            <Plus size={18} />
            {kind === "store"
              ? "Создать магазин"
              : kind === "menu"
                ? "Создать меню"
                : "Создать меню или магазин"}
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
          {visibleMenus.map((m) => (
            <article className="cell organization-cell" key={m.id}>
              <div className="cell-title">
                <UtensilsCrossed size={25} />
                <span className={`badge ${m.published ? "active" : "draft"}`}>
                  {m.published ? "Опубликовано" : "Черновик"}
                </span>
              </div>
              <h2>{m.title}</h2>
              <span className="badge">
                {m.kind === "store" ? "Интернет-магазин" : "Электронное меню"}
              </span>
              <p>
                {m.categories.length} категорий ·{" "}
                {m.categories.reduce((n, c) => n + c.items.length, 0)} позиций
              </p>
              <button
                className="text-link"
                onClick={() => {
                  setStock(null);
                  setStats(null);
                  setQuick(false);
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
              <button className="text-link" onClick={() => openTools(m)}>
                Статистика за 30 дней
              </button>
              {m.published && (
                <button
                  className="text-link"
                  onClick={() => openTools(m, true)}
                >
                  Быстро изменить наличие
                </button>
              )}
              {m.published && (
                <>
                  <a
                    className="text-link"
                    target="_blank"
                    rel="noreferrer"
                    href={`/m/${m.slug}`}
                  >
                    Открыть <ArrowUpRight size={17} />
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
        {!visibleMenus.length && (
          <section className="cell empty">
            <UtensilsCrossed size={40} />
            <h2>
              {kind === "store"
                ? "Ваши товары в одной витрине"
                : "Меню, которое всегда под рукой"}
            </h2>
            <p>
              {kind === "store"
                ? "Создайте магазин, чтобы добавить товары и принимать заказы в WhatsApp."
                : manager
                  ? "Начните с первой категории и любимого блюда гостей."
                  : "Попросите владельца создать первое меню."}
            </p>
          </section>
        )}
      </section>
    );
  if (quick || stats)
    return (
      <section className="cell menu-tools">
        <button className="text-link" disabled={busy || saving} onClick={leave}>
          <ArrowLeft size={17} /> {listLabel}
        </button>
        <h2>
          {draft.title} · {quick ? "Наличие блюд" : "Статистика"}
        </h2>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="success" role="status">
            {notice}
          </p>
        )}
        {quick && (
          <p className="helper">
            Меняйте наличие в опубликованном меню. Остальной черновик не
            публикуется. При следующей публикации проверьте наличие в редакторе.
          </p>
        )}
        {stock?.categories.map((c, ci) => (
          <section key={ci}>
            <h3>{c.title}</h3>
            {c.items.map((dish, ii) => (
              <label className="stock-row" key={ii}>
                <span>
                  {dish.title}
                  <small>{dish.price} сом</small>
                </span>
                <span>
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={dish.available}
                    onChange={(e) => toggleStock(ci, ii, e.target.checked)}
                  />{" "}
                  {dish.available ? "В наличии" : "Нет в наличии"}
                </span>
              </label>
            ))}
          </section>
        ))}
        {stats && (
          <>
            <p className="stats-number">{stats.total}</p>
            <p>Открытий меню за последние 30 дней</p>
            <p className="helper">
              Считаются загрузки страницы, включая повторные открытия и роботов.
              Это не число уникальных гостей. Дни указаны по UTC.
            </p>
            {stats.days.length ? (
              <table className="stats-table">
                <thead>
                  <tr>
                    <th>Дата</th>
                    <th>Открытия</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.days.map((d) => (
                    <tr key={d.day}>
                      <td>{d.day}</td>
                      <td>{d.views}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p>Пока нет просмотров. Поделитесь ссылкой или QR меню.</p>
            )}
          </>
        )}
      </section>
    );
  const orgLayer: Theme | null =
    (draft.id ? draft.organization_theme : orgTheme?.theme) ?? null;
  const inherited = resolveTheme(null, orgLayer, MENU_DEFAULT);
  const effective = resolveTheme(draft.theme ?? null, orgLayer, MENU_DEFAULT);
  const look = previewTheme(effective, [MENU_DEFAULT]);
  return (
    <section className="menu-editor">
      <div className="editor-toolbar">
        <button className="text-link" disabled={busy || saving} onClick={leave}>
          <ArrowLeft size={17} />
          {listLabel}
        </button>
        <span className="badge">
          {saving
            ? "Сохраняем черновик…"
            : dirty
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
              <h2>{store ? "Настройки магазина" : "Настройки меню"}</h2>
              <UtensilsCrossed size={21} />
            </div>
            {!kind && (
              <label>
                Тип проекта
                <select
                  value={draft.kind ?? "menu"}
                  onChange={(e) =>
                    update({ kind: e.target.value as "menu" | "store" })
                  }
                >
                  <option value="menu">Электронное меню</option>
                  <option value="store">Интернет-магазин</option>
                </select>
              </label>
            )}
            {store && (
              <label>
                WhatsApp для заказов · международный номер
                <input
                  type="tel"
                  required
                  pattern="[0-9]{8,15}"
                  placeholder="996700123456"
                  value={draft.order_phone ?? ""}
                  onChange={(e) => update({ order_phone: e.target.value })}
                />
                <small>
                  Только цифры с кодом страны. Покупатель отправляет состав
                  корзины продавцу.
                </small>
              </label>
            )}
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
              {store ? "Название магазина" : "Название меню"} ·{" "}
              {language.toUpperCase()}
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
                  : store
                    ? "Свой стиль не задан: магазин выглядит как раньше."
                    : "Свой стиль не задан: меню выглядит как раньше."
              }
              inheritLabel={
                orgLayer ? "Использовать стиль организации" : "Вернуть классический вид"
              }
              onChange={(theme) => update({ theme })}
            />
            <div className="block-heading">
              <h2>{store ? "Категории и товары" : "Категории и блюда"}</h2>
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
                    <legend>
                      {store ? "Товар" : "Блюдо"} {ii + 1}
                    </legend>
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
                        className="text-link"
                        disabled={
                          c.items.length >= 100 ||
                          draft.categories!.reduce(
                            (n, c) => n + c.items.length,
                            0,
                          ) >= 300
                        }
                        onClick={() =>
                          category(ci, {
                            items: [
                              ...c.items.slice(0, ii + 1),
                              {
                                ...structuredClone(dish),
                                title: dish.title + " (копия)",
                              },
                              ...c.items.slice(ii + 1),
                            ],
                          })
                        }
                      >
                        Копировать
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
                      {store ? "Название товара" : "Название блюда"} ·{" "}
                      {language.toUpperCase()}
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
                      {store ? "Описание товара" : "Описание блюда"} ·{" "}
                      {language.toUpperCase()}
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
                    {hostedQr && (
                      <label>
                        Загрузить фото с телефона
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) void photo(file, ci, ii);
                            e.target.value = "";
                          }}
                        />
                        <small>
                          Фото автоматически уменьшается. JPG, PNG, WebP; до 20
                          МБ.
                        </small>
                      </label>
                    )}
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
                  {store ? "Добавить товар" : "Добавить блюдо"}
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
              <button className="button primary" disabled={saving}>
                <Save size={17} />
                {busy ? "Сохраняем…" : "Сохранить черновик"}
              </button>
              <button
                className="button dark"
                type="button"
                disabled={dirty || saving || !draft.id || !manager}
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
          <div
            className={`menu-preview ${look.className}`}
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
            <span className="eyebrow">
              {store ? "МАГАЗИН" : "МЕНЮ"} · DEO TAP
            </span>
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
                        {look.themed && store && dish.available && (
                          <span className="preview-brand-button">В корзину</span>
                        )}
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
