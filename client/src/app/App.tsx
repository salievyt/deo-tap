import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Waves,
  LayoutDashboard,
  ScanLine,
  Building2,
  Sun,
  Moon,
  LogOut,
  Menu,
  X,
  Plus,
  ShieldCheck,
  CalendarDays,
  QrCode,
  ChevronRight,
  RefreshCw,
  Check,
  CircleHelp,
  FileText,
  UtensilsCrossed,
  Palette,
  Armchair,
  BookOpen,
  ConciergeBell,
} from "lucide-react";
import {
  api,
  type Session,
  type Organization,
  type Tag,
  type WorkspaceModule,
} from "../shared/api";
import "./shell.css";
import "./overview.css";
import "./tags.css";
import { Auth } from "../routes/auth/Auth";
import { HostedAuth } from "../routes/auth/HostedAuth";
import { logoutAction } from "../routes/auth/authProviders";
import {
  clearLoginAttempt,
  forgetSession,
  rememberSession,
  sessionLostHint,
} from "../routes/auth/loginMarker";
import {
  SubscriptionView,
  subscriptionDate,
  subscriptionStatuses,
  type Subscription,
} from "../features/subscription/Subscription";
import { SystemAdmin } from "../features/system-admin/SystemAdmin";
import { Pages } from "../features/pages/Pages";
import { Menus } from "../features/menus/Menus";
import { TagTarget } from "../features/tags/TagTarget";
import { OrgThemePanel } from "../features/theme/OrgThemePanel";
import { type DigitalPage, type DigitalMenu } from "../shared/api";
import { Venue } from "../features/venue/Venue";
import { consumeAfterLogin } from "../features/venue/afterLogin";
import {
  WorkspaceSetup,
  moduleLabels,
  workspaceModules,
} from "../features/workspace/WorkspaceSetup";

const modulePages: Record<WorkspaceModule, string> = {
  menu: "menus",
  store: "stores",
  page: "pages",
};
const hostedSiwc = import.meta.env.VITE_HOSTED_SIWC === "1";
const labels: Record<Tag["status"], string> = {
  active: "Активна",
  draft: "Не активна",
  suspended: "Заблокирована",
  archived: "В архиве",
};
function Logo() {
  return (
    <a href="/" className="logo" aria-label="DEO TAP — главная">
      <span className="logo-icon">
        <Waves size={23} />
      </span>
      <span>
        DEO<span className="logo-light"> TAP</span>
      </span>
    </a>
  );
}
export function App() {
  const [session, setSession] = useState<Session | null>(null),
    [boot, setBoot] = useState(true),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [orgs, setOrgs] = useState<Organization[]>([]),
    [tags, setTags] = useState<Tag[]>([]),
    [digitalPages, setDigitalPages] = useState<DigitalPage[]>([]),
    [digitalMenus, setDigitalMenus] = useState<DigitalMenu[]>([]),
    [subscription, setSubscription] = useState<Subscription | null>(null),
    [editorDirty, setEditorDirty] = useState(false),
    [startEditor, setStartEditor] = useState(false),
    [themeOrg, setThemeOrg] = useState<number | null>(null),
    [org, setOrg] = useState(""),
    [page, setPage] = useState(
      location.pathname === "/app/admin"
        ? "admin"
        : location.pathname === "/app/subscription"
          ? "subscription"
          : location.pathname === "/app/venue"
            ? "venue"
            : "overview",
    ),
    [mobile, setMobile] = useState(false),
    [search, setSearch] = useState(""),
    [status, setStatus] = useState(""),
    [modal, setModal] = useState<"org" | "tag" | Tag | null>(null),
    [notice, setNotice] = useState("");
  const [theme, setTheme] = useState(() => {
    // Storage throws when the browser blocks site data (the same case the
    // session hint explains); the cabinet must still render.
    try {
      return localStorage.getItem("deo-theme") ?? "light";
    } catch {
      return "light";
    }
  });
  useEffect(() => {
    const dialog = document.querySelector<HTMLDialogElement>(".modal");
    if (modal && dialog && !dialog.open) dialog.showModal();
  }, [modal]);
  useEffect(() => {
    // Keep /app/venue bookmarkable without changing how other sections route.
    const target = page === "venue" ? "/app/venue" : null;
    if (target && location.pathname !== target)
      history.replaceState(null, "", target);
    else if (!target && location.pathname === "/app/venue")
      history.replaceState(null, "", "/app");
  }, [page]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("deo-theme", theme);
    } catch {
      // Theme simply is not remembered when storage is unavailable.
    }
  }, [theme]);
  useEffect(() => {
    if (!mobile) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobile(false);
    };
    document.addEventListener("keydown", close);
    document.querySelector<HTMLButtonElement>(".sidebar .mobile-only")?.focus();
    return () => document.removeEventListener("keydown", close);
  }, [mobile]);
  async function load() {
    const [o, t, p, m, sub] = await Promise.all([
      api<Organization[]>("organizations"),
      api<Tag[]>("tags"),
      api<DigitalPage[]>("pages"),
      api<DigitalMenu[]>("menus"),
      api<{ subscription: Subscription }>("subscription"),
    ]);
    setSubscription(sub.subscription);
    setOrgs(o);
    setTags(t);
    setDigitalPages(p);
    setDigitalMenus(m);
    setOrg((current) =>
      o.some((x) => String(x.id) === current)
        ? current
        : String(o[0]?.id ?? ""),
    );
  }
  async function acceptLogin(nextSession: Session) {
    setError("");
    rememberSession();
    if (consumeAfterLogin()) return;
    await load();
    setSession(nextSession);
  }
  useEffect(() => {
    api<Session>("auth/session")
      .then(async (s) => {
        setSession(s);
        if (s.authenticated) {
          // The cookie round-trip worked, so no persistence warning is needed.
          if (s.auth_mode === "app") rememberSession();
          clearLoginAttempt();
          if (consumeAfterLogin()) return;
          await load();
        } else {
          // A session that worked before is gone: say whether this browser
          // keeps cookies at all, so the cause is visible instead of silent.
          const hint = sessionLostHint();
          if (hint) setError(hint);
        }
      })
      .catch((e) => setError(e.message))
      .finally(() => setBoot(false));
  }, []);
  async function saveOrganization(
    path: string,
    method: "POST" | "PATCH",
    data: object,
    goal?: WorkspaceModule,
  ) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await api<Organization>(path, method, data);
      setOrgs((current) =>
        method === "POST"
          ? [saved, ...current]
          : current.map((item) => (item.id === saved.id ? saved : item)),
      );
      if (goal) {
        setOrg(String(saved.id));
        setStartEditor(true);
        setPage(modulePages[goal]);
        setEditorDirty(false);
        setModal(null);
      }
      setNotice(goal ? "Организация создана." : "Модули сохранены.");
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function mutate(fn: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      await load();
      setModal(null);
      setNotice(message);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const selected = tags.filter((t) => String(t.organization) === org),
    active = selected.filter((t) => t.status === "active").length;
  const shown = selected.filter(
    (t) =>
      (!status || t.status === status) &&
      `${t.name} ${t.public_code}`.toLowerCase().includes(search.toLowerCase()),
  );
  const organization = orgs.find((item) => String(item.id) === org);
  const modules = organization?.modules;
  const showTags = !modules || session?.is_staff || selected.length > 0;
  const firstModule = modules?.[0];
  const showModule = (module: WorkspaceModule) =>
    !modules || modules.includes(module);
  const logout = session
    ? logoutAction(session, hostedSiwc, location.origin)
    : null;
  if (boot)
    return (
      <main className="auth-page" id="main">
        <Logo />
        <p role="status">Подключаем ваш кабинет…</p>
      </main>
    );
  if (!session?.authenticated)
    return hostedSiwc ? (
      <HostedAuth onLogin={acceptLogin} initialError={error} />
    ) : (
      <Auth onLogin={acceptLogin} initialError={error} />
    );
  return (
    <div className="workspace">
      {mobile && (
        <div
          className="sidebar-scrim"
          aria-hidden="true"
          onClick={() => setMobile(false)}
        />
      )}
      <aside
        id="cabinet-sidebar"
        className={mobile ? "sidebar opened" : "sidebar"}
      >
        <div className="sidebar-top">
          <Logo />
          <button
            className="icon-button mobile-only"
            aria-label="Закрыть меню"
            onClick={() => setMobile(false)}
          >
            <X />
          </button>
        </div>
        <div className="workspace-label">РАБОЧЕЕ ПРОСТРАНСТВО</div>
        <label className="org-select">
          <Building2 size={18} />
          <select
            aria-label="Текущая организация"
            value={org}
            onChange={(e) => {
              if (
                editorDirty &&
                !window.confirm(
                  "Сменить организацию? Несохранённые изменения будут потеряны.",
                )
              )
                return;
              setEditorDirty(false);
              setOrg(e.target.value);
              setStartEditor(false);
              if (["pages", "menus", "stores", "tags"].includes(page))
                setPage("overview");
            }}
          >
            {!orgs.length && <option value="">Нет организаций</option>}
            {orgs.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
        <nav aria-label="Кабинет">
          {[
            ["overview", "Обзор", LayoutDashboard],
            ...(showTags ? [["tags", "NFC и QR", ScanLine]] : []),
            ...(showModule("page") ? [["pages", "Страницы", FileText]] : []),
            ...(showModule("menu")
              ? [
                  [
                    "menus",
                    modules ? "Меню" : "Меню и магазины",
                    UtensilsCrossed,
                  ],
                ]
              : []),
            ...(modules && showModule("store")
              ? [["stores", "Магазины", UtensilsCrossed]]
              : []),
            ...(organization && ["owner", "admin"].includes(organization.role)
              ? [["venue", "Заведение", Armchair]]
              : []),
            ["organizations", "Организации", Building2],
            ["subscription", "Подписка", CalendarDays],
            ...(session.is_system_admin
              ? [["admin", "Главная админка", ShieldCheck]]
              : []),
          ].map(([id, title, Icon]) => {
            const I = Icon as typeof Waves;
            return (
              <button
                key={String(id)}
                aria-current={page === id ? "page" : undefined}
                className={page === id ? "nav-item selected" : "nav-item"}
                onClick={() => {
                  if (
                    editorDirty &&
                    !window.confirm(
                      "Выйти из редактора? Несохранённые изменения будут потеряны.",
                    )
                  )
                    return;
                  setEditorDirty(false);
                  if (page !== id) setStartEditor(false);
                  setPage(String(id));
                  setMobile(false);
                  setError("");
                }}
              >
                <I size={19} />
                {String(title)}
                {id === "tags" && <span>{selected.length}</span>}
              </button>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-note">
            <CircleHelp size={20} />
            <strong>Всё начинается с касания</strong>
            <p>Страницы, меню и ссылки вашего бизнеса — в одном месте.</p>
          </div>
          <a className="nav-item" href="/staff">
            <ConciergeBell size={19} />
            Панель официанта
          </a>
          <a className="nav-item" href="/wiki">
            <BookOpen size={19} />
            Учебный центр
          </a>
          <button
            className="nav-item"
            onClick={() => setTheme(theme === "light" ? "dark" : "light")}
          >
            {theme === "light" ? <Moon size={19} /> : <Sun size={19} />}{" "}
            {theme === "light" ? "Тёмная тема" : "Светлая тема"}
          </button>
          <a
            className="nav-item"
            href="/privacy"
            target="_blank"
            rel="noopener"
          >
            <ShieldCheck size={19} />
            Конфиденциальность
          </a>
          {logout?.kind === "redirect" ? (
            <a
              className="nav-item"
              href={logout.url}
              target="_top"
              onClick={() => forgetSession()}
            >
              <LogOut size={19} />
              Выйти
            </a>
          ) : (
            <button
              className="nav-item"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  await api(
                    logout?.kind === "post" ? logout.path : "auth/logout",
                    "POST",
                  );
                  setSession(null);
                  forgetSession();
                  setOrgs([]);
                  setTags([]);
                  setDigitalPages([]);
                  setDigitalMenus([]);
                  setOrg("");
                  setPage("overview");
                  setStartEditor(false);
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <LogOut size={19} />
              Выйти
            </button>
          )}
          <div className="profile">
            <span>{session.username.slice(0, 2).toUpperCase()}</span>
            <div>
              <strong>{session.username}</strong>
              <small>
                {session.is_staff ? "Сотрудник DEO TAP" : "Кабинет бизнеса"}
              </small>
            </div>
          </div>
        </div>
      </aside>
      <main className="work-main" id="main">
        <div className="topbar">
          <button
            className="icon-button mobile-only"
            aria-label="Открыть меню"
            aria-expanded={mobile}
            aria-controls="cabinet-sidebar"
            onClick={() => setMobile(true)}
          >
            <Menu />
          </button>
          <span>
            Рабочее пространство <ChevronRight size={14} />{" "}
            {page === "venue"
              ? "Заведение"
              : page === "subscription"
                ? "Подписка"
                : page === "admin"
                  ? "Главная админка системы"
                  : page === "overview"
                    ? "Обзор"
                    : page === "tags"
                      ? "NFC и QR"
                      : page === "pages"
                        ? "Страницы"
                        : page === "menus"
                          ? modules
                            ? "Меню"
                            : "Меню и магазины"
                          : page === "stores"
                            ? "Магазины"
                            : "Организации"}
          </span>
          <span className="connection">
            <i /> Подключено к DEO TAP
          </span>
        </div>
        <header className="work-heading">
          <div>
            <span className="eyebrow">ВАШ БИЗНЕС НА СВЯЗИ</span>
            <h1>
              {page === "venue"
                ? "Зал и обслуживание"
                : page === "subscription"
                  ? "Подписка"
                  : page === "admin"
                    ? "Главная админка системы"
                    : page === "overview"
                      ? "Всё под контролем."
                      : page === "tags"
                        ? "NFC и QR"
                        : page === "pages"
                          ? "Цифровые страницы"
                          : page === "menus"
                            ? "Электронное меню"
                            : page === "stores"
                              ? "Интернет-магазины"
                              : "Мои организации"}
            </h1>
            <p>
              {page === "venue"
                ? "Зоны, столы, сотрудники, вызовы гостей и счета."
                : page === "subscription"
                  ? "Ваш тариф, срок действия и продление доступа."
                  : page === "admin"
                    ? "Пользователи, организации и публикации всей платформы."
                    : page === "overview"
                      ? "Метки, ссылки и ваше рабочее пространство."
                      : page === "tags"
                        ? "Одна постоянная ссылка. Назначение выбираете вы."
                        : page === "pages"
                          ? "Страница вашего бизнеса — всё важное для гостей."
                          : page === "menus"
                            ? "Любимые блюда гостей — на расстоянии одного касания."
                            : page === "stores"
                              ? "Витрина товаров с заказами в WhatsApp."
                              : "Отдельное пространство для каждого бизнеса."}
            </p>
          </div>
          {page !== "subscription" &&
            page !== "admin" &&
            page !== "venue" &&
            page !== "pages" &&
            page !== "menus" &&
            page !== "stores" &&
            (page === "organizations" || !org || showTags) && (
              <button
                className="button dark"
                onClick={() => {
                  setError("");
                  setModal(page === "organizations" || !org ? "org" : "tag");
                }}
                disabled={
                  page !== "organizations" && !!org && !session.is_staff
                }
              >
                <Plus size={18} />
                {page === "organizations" || !org
                  ? "Создать организацию"
                  : "Добавить метку"}
              </button>
            )}
        </header>
        {error && (
          <div className="error" role="alert">
            {error}
            <button
              className="text-link"
              onClick={() => {
                setError("");
                setBusy(true);
                load()
                  .catch((e) => setError(e.message))
                  .finally(() => setBusy(false));
              }}
            >
              Повторить
            </button>
          </div>
        )}
        {notice && (
          <div className="success" role="status">
            <Check size={18} />
            {notice}
          </div>
        )}
        {page !== "subscription" &&
          subscription &&
          subscription.status !== "exempt" && (
            <div className="subscription-banner" role="status">
              <span>
                {subscriptionStatuses[subscription.status]} · до{" "}
                {subscriptionDate(subscription.expires_at)}
                {!subscription.can_manage &&
                  " · Данные сохранены. Продлите подписку для восстановления доступа."}
              </span>
              <button
                className="text-link"
                type="button"
                onClick={() => {
                  if (
                    editorDirty &&
                    !window.confirm(
                      "Перейти к подписке? Несохранённые изменения будут потеряны.",
                    )
                  )
                    return;
                  setEditorDirty(false);
                  setPage("subscription");
                }}
              >
                Подписка и продление · год −20%
              </button>
            </div>
          )}
        {page === "venue" &&
          (organization && ["owner", "admin"].includes(organization.role) ? (
            <Venue
              key={organization.id}
              org={organization.id}
              orgName={organization.name}
              dark={theme === "dark"}
              onOpenMenus={() => setPage("menus")}
            />
          ) : (
            <section className="cell empty">
              <Armchair size={36} />
              <h2>
                {organization
                  ? "Раздел «Заведение» доступен владельцу и администратору"
                  : "Сначала создайте организацию"}
              </h2>
              {!organization && (
                <button className="button dark" onClick={() => setModal("org")}>
                  Создать организацию
                </button>
              )}
            </section>
          ))}
        {page === "subscription" && (
          <SubscriptionView subscription={subscription} onRefresh={load} />
        )}
        {page === "admin" &&
          (session.is_system_admin ? (
            <SystemAdmin onDirty={setEditorDirty} />
          ) : (
            <div className="error" role="alert">
              Главная админка доступна только владельцу системы.
            </div>
          ))}
        {(page === "menus" || page === "stores") &&
          (org ? (
            <Menus
              key={`${org}:${page}`}
              kind={
                modules ? (page === "stores" ? "store" : "menu") : undefined
              }
              startNew={startEditor}
              org={Number(org)}
              role={orgs.find((o) => String(o.id) === org)?.role ?? "editor"}
              onChange={load}
              onDirty={setEditorDirty}
            />
          ) : (
            <section className="cell empty">
              <Building2 size={36} />
              <h2>Сначала создайте организацию</h2>
              <button className="button dark" onClick={() => setModal("org")}>
                Создать организацию
              </button>
            </section>
          ))}
        {page === "pages" &&
          (org ? (
            <Pages
              key={org}
              startNew={startEditor}
              org={Number(org)}
              role={orgs.find((o) => String(o.id) === org)?.role ?? "editor"}
              onChange={load}
              onDirty={setEditorDirty}
            />
          ) : (
            <section className="cell empty">
              <Building2 size={36} />
              <h2>Сначала создайте организацию</h2>
              <button className="button dark" onClick={() => setModal("org")}>
                Создать организацию
              </button>
            </section>
          ))}
        {page === "overview" && (
          <div className="bento">
            <section className="cell lead-cell">
              <span className="eyebrow">ВАШЕ ПРОСТРАНСТВО</span>
              <h2>
                {orgs.find((o) => String(o.id) === org)?.name ??
                  "Давайте знакомиться."}
              </h2>
              <p>
                {org
                  ? "Соединяйте офлайн и онлайн. Управляйте каждой точкой контакта с гостями."
                  : "Создайте организацию для страниц и меню вашего бизнеса."}
              </p>
              <button
                className="button dark"
                onClick={() =>
                  org
                    ? setPage(firstModule ? modulePages[firstModule] : "tags")
                    : setModal("org")
                }
              >
                {firstModule
                  ? moduleLabels[firstModule]
                  : org
                    ? "Управлять метками"
                    : "Создать организацию"}
                <ArrowUpRight size={18} />
              </button>
              <Waves className="lead-art" size={160} />
              <small>DEO TAP / CONNECT YOUR BUSINESS</small>
            </section>
            {showTags && (
              <>
                <section className="cell metric">
                  <span className="cell-label">
                    Всего меток <ScanLine size={19} />
                  </span>
                  <strong>{selected.length.toString().padStart(2, "0")}</strong>
                  <p>В текущей организации</p>
                </section>
                <section className="cell metric">
                  <span className="cell-label">
                    Активные метки <span className="live-dot" />
                  </span>
                  <strong>{active.toString().padStart(2, "0")}</strong>
                  <p>Готовы открывать ссылки</p>
                </section>
                <section className="cell tags-summary">
                  <div className="cell-title">
                    <h2>Ваши метки</h2>
                    <button
                      className="text-link"
                      onClick={() => setPage("tags")}
                    >
                      Все метки <ArrowUpRight size={17} />
                    </button>
                  </div>
                  {selected.length ? (
                    selected.slice(0, 2).map((t) => (
                      <button
                        className="summary-row"
                        key={t.id}
                        onClick={() => {
                          setError("");
                          setModal(t);
                        }}
                      >
                        <span className="tag-icon">
                          <Waves size={20} />
                        </span>
                        <span>
                          <strong>{t.name}</strong>
                          <small>{labels[t.status]}</small>
                        </span>
                        <ArrowUpRight size={17} />
                      </button>
                    ))
                  ) : (
                    <div className="empty compact">
                      <ScanLine size={30} />
                      <h3>Здесь появятся ваши метки</h3>
                      <p>
                        Физические NFC-изделия не входят в цифровой пилот.
                        Начните со страницы или меню.
                      </p>
                    </div>
                  )}
                </section>
                <section className="cell qr-cell">
                  <QrCode size={34} />
                  <h2>
                    Два способа.
                    <br />
                    Одна ссылка.
                  </h2>
                  <p>
                    Скачивайте QR для каждой метки — гости смогут открыть её
                    камерой телефона.
                  </p>
                  <button className="text-link" onClick={() => setPage("tags")}>
                    Открыть метки <ArrowUpRight size={18} />
                  </button>
                </section>
                <section className="cell status-cell">
                  <ShieldCheck size={24} />
                  <div>
                    <h2>Ссылка остаётся с вами</h2>
                    <p>Смена назначения не требует перезаписи NFC.</p>
                  </div>
                  <span className="small-pill">NFC + QR</span>
                </section>
              </>
            )}
          </div>
        )}
        {page === "tags" && (
          <section className="data-panel">
            <div className="filters">
              <label>
                Поиск метки
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Название или код"
                />
              </label>
              <label>
                Статус
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  <option value="">Все статусы</option>
                  {Object.entries(labels).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              {(search || status) && (
                <button
                  className="text-link"
                  onClick={() => {
                    setSearch("");
                    setStatus("");
                  }}
                >
                  Сбросить
                </button>
              )}
            </div>
            {!session.is_staff && (
              <p className="helper">
                Физические NFC-изделия не входят в цифровой пилот. Для запуска
                используйте страницы, меню, ссылки и QR.
              </p>
            )}
            {shown.length ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Метка</th>
                      <th>Назначение</th>
                      <th>Статус</th>
                      <th>Действия</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((t) => (
                      <tr key={t.id}>
                        <td>
                          <strong>{t.name}</strong>
                          <small>{t.public_code}</small>
                        </td>
                        <td>
                          <a
                            className="destination"
                            href={
                              t.target_menu
                                ? `/m/${digitalMenus.find((m) => m.id === t.target_menu)?.slug ?? ""}`
                                : t.target_page
                                  ? `/p/${digitalPages.find((p) => p.id === t.target_page)?.slug ?? ""}`
                                  : t.target_url
                            }
                            target="_blank"
                            rel="noreferrer"
                          >
                            {t.target_menu
                              ? (digitalMenus.find(
                                  (m) => m.id === t.target_menu,
                                )?.title ?? "Электронное меню")
                              : t.target_page
                                ? (digitalPages.find(
                                    (p) => p.id === t.target_page,
                                  )?.title ?? "Цифровая страница")
                                : t.target_url}
                            <ArrowUpRight size={14} />
                          </a>
                        </td>
                        <td>
                          <span className={`badge ${t.status}`}>
                            {labels[t.status]}
                          </span>
                        </td>
                        <td>
                          <button
                            className="text-link"
                            onClick={() => {
                              setError("");
                              setModal(t);
                            }}
                          >
                            Настроить <ArrowUpRight size={16} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty">
                <ScanLine size={38} />
                <h2>
                  {selected.length ? "Ничего не найдено" : "Пока нет меток"}
                </h2>
                <p>
                  {selected.length
                    ? "Попробуйте изменить поиск или сбросить фильтры."
                    : "Зарегистрируйте изделие, чтобы управлять его назначением."}
                </p>
              </div>
            )}
          </section>
        )}
        {page === "organizations" && (
          <div className="organization-grid">
            {orgs.map((o) => (
              <section className="cell organization-cell" key={o.id}>
                <Building2 size={26} />
                <h2>{o.name}</h2>
                <p>
                  {tags.filter((t) => t.organization === o.id).length} меток
                </p>
                <button
                  className="text-link"
                  onClick={() => {
                    setOrg(String(o.id));
                    setStartEditor(false);
                    setPage("overview");
                  }}
                >
                  Открыть пространство <ArrowUpRight size={18} />
                </button>
                {["owner", "admin"].includes(o.role) && (
                  <button
                    className="text-link"
                    aria-expanded={themeOrg === o.id}
                    aria-controls="org-theme-title"
                    onClick={() => setThemeOrg(themeOrg === o.id ? null : o.id)}
                  >
                    <Palette size={18} /> Фирменный стиль
                  </button>
                )}
                {o.role === "owner" && (
                  <form
                    className="workspace-modules"
                    key={o.modules?.join(",") ?? "legacy"}
                    onSubmit={(event) => {
                      event.preventDefault();
                      const modules = new FormData(event.currentTarget).getAll(
                        "modules",
                      );
                      void saveOrganization(`organizations/${o.id}`, "PATCH", {
                        modules,
                      });
                    }}
                  >
                    <fieldset disabled={busy}>
                      <legend>Модули кабинета</legend>
                      {workspaceModules.map((module) => (
                        <label key={module}>
                          <input
                            type="checkbox"
                            name="modules"
                            value={module}
                            defaultChecked={
                              !o.modules || o.modules.includes(module)
                            }
                          />{" "}
                          {moduleLabels[module]}
                        </label>
                      ))}
                      <button className="button secondary" type="submit">
                        Сохранить модули
                      </button>
                    </fieldset>
                  </form>
                )}
              </section>
            ))}
            {themeOrg !== null && orgs.some((o) => o.id === themeOrg) && (
              <OrgThemePanel
                key={themeOrg}
                org={themeOrg}
                name={orgs.find((o) => o.id === themeOrg)?.name ?? ""}
                onClose={() => setThemeOrg(null)}
                onDirty={setEditorDirty}
              />
            )}
            {!orgs.length && (
              <section className="cell empty">
                <Building2 size={36} />
                <h2>Добавьте свой бизнес</h2>
                <p>Выберите тип бизнеса и то, что хотите запустить.</p>
                <button className="button dark" onClick={() => setModal("org")}>
                  Создать организацию
                </button>
              </section>
            )}
          </div>
        )}
        <div className="workspace-footer">
          <span>DEO TAP · пространство возможностей</span>
          <span>DEO-CORE</span>
        </div>
      </main>
      {modal && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) setModal(null);
          }}
        >
          <dialog
            className="modal"
            aria-labelledby="modal-title"
            onCancel={(e) => {
              e.preventDefault();
              if (!busy) setModal(null);
            }}
          >
            <div className="cell-title">
              <h2 id="modal-title">
                {modal === "org"
                  ? "Новая организация"
                  : modal === "tag"
                    ? "Новая NFC-метка"
                    : "Настройка метки"}
              </h2>
              <button
                className="icon-button"
                disabled={busy}
                aria-label="Закрыть"
                onClick={() => setModal(null)}
              >
                <X size={20} />
              </button>
            </div>
            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}
            <form
              key={typeof modal === "object" ? modal.id : modal}
              onSubmit={(e) => {
                e.preventDefault();
                const raw = Object.fromEntries(new FormData(e.currentTarget));
                if (modal === "org") {
                  void saveOrganization(
                    "organizations",
                    "POST",
                    {
                      name: raw.name,
                      business_type: raw.business_type,
                      modules: [raw.goal],
                    },
                    raw.goal as WorkspaceModule,
                  );
                  return;
                }
                const data = {
                  ...raw,
                  target_menu: raw.target_menu ? Number(raw.target_menu) : null,
                  target_page: raw.target_page ? Number(raw.target_page) : null,
                };
                mutate(
                  () =>
                    modal === "tag"
                      ? api("tags", "POST", {
                          ...data,
                          organization: Number(org),
                        })
                      : api(`tags/${modal.id}`, "PATCH", data),
                  "Изменения сохранены.",
                );
              }}
            >
              {modal === "org" ? (
                <WorkspaceSetup />
              ) : (
                <label>
                  Название метки
                  <input
                    autoFocus
                    name="name"
                    required
                    maxLength={200}
                    defaultValue={typeof modal === "object" ? modal.name : ""}
                  />
                </label>
              )}
              {modal !== "org" && (
                <TagTarget
                  menus={digitalMenus.filter(
                    (m) => m.organization === Number(org),
                  )}
                  pages={digitalPages.filter(
                    (p) => p.organization === Number(org),
                  )}
                  tag={typeof modal === "object" ? modal : undefined}
                />
              )}
              <button className="button primary" disabled={busy}>
                {busy ? (
                  <RefreshCw size={18} className="spin" />
                ) : (
                  <Check size={18} />
                )}{" "}
                {busy
                  ? "Сохраняем…"
                  : modal === "org"
                    ? "Создать и продолжить"
                    : "Сохранить"}
              </button>
            </form>
            {typeof modal === "object" && (
              <div className="tag-actions">
                <span className={`badge ${modal.status}`}>
                  {labels[modal.status]}
                </span>
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() =>
                    mutate(
                      () =>
                        api(
                          `tags/${modal.id}/${modal.status === "active" ? "suspend" : "activate"}`,
                          "POST",
                        ),
                      modal.status === "active"
                        ? "Метка заблокирована."
                        : "Метка активирована.",
                    )
                  }
                >
                  {modal.status === "active" ? "Заблокировать" : "Активировать"}
                </button>
                <a
                  className="button secondary"
                  href={`/api/v1/tags/${modal.id}/qr`}
                  download={`deo-tap-${modal.public_code}.svg`}
                >
                  <QrCode size={17} />
                  Скачать QR
                </a>
              </div>
            )}
          </dialog>
        </div>
      )}
    </div>
  );
}
