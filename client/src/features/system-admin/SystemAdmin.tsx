import { useEffect, useState } from "react";
import { RefreshCw, Search, ShieldCheck, ArrowUpRight, X } from "lucide-react";
import {
  SubscriptionEditor,
  subscriptionStatuses,
  type Subscription,
} from "../subscription/Subscription";
import { PlanEditor } from "../subscription/PlanEditor";
import { api } from "../../shared/api";
import "./system-admin.css";

type Section =
  "organizations" | "users" | "pages" | "menus" | "tags" | "audit" | "plans";
type Row = {
  id: number | string;
  name?: string;
  email?: string;
  title?: string;
  organization?: string;
  organization_id?: number;
  created_at: string;
  published?: number;
  slug?: string;
  kind?: string;
  members?: number;
  pages?: number;
  menus?: number;
  organizations?: number;
  status?: string;
  public_code?: string;
  action?: string;
  actor?: string;
  entity_id?: number;
  entity_type?: string;
  changes_json?: string;
  subscription?: Subscription;
};
type Listing = { results: Row[]; total: number };
type Member = { id: string; email: string; role: "owner" | "admin" | "editor" };
type Members = { id: number; name: string; members: Member[] };
const sections: [Section, string][] = [
  ["organizations", "Организации"],
  ["users", "Пользователи"],
  ["pages", "Страницы"],
  ["menus", "Меню и магазины"],
  ["tags", "NFC и QR"],
  ["audit", "Журнал действий"],
  ["plans", "Тарифы и возможности"],
];
const roles = { owner: "Владелец", admin: "Администратор", editor: "Редактор" };
const statuses: Record<string, string> = {
  draft: "Черновик",
  active: "Активна",
  suspended: "Заблокирована",
  archived: "В архиве",
};
const actions: Record<string, string> = {
  system_publish: "Публикация из админки",
  system_unpublish: "Снятие с публикации из админки",
  system_activate: "Активация метки из админки",
  system_suspend: "Блокировка метки из админки",
  system_organization_renamed: "Переименование организации",
  system_member_role_changed: "Изменение участника из админки",
  organization_created: "Создание организации",
  page_created: "Создание страницы",
  menu_created: "Создание меню или магазина",
  page_published: "Публикация страницы",
  menu_published: "Публикация меню или магазина",
  page_unpublished: "Снятие страницы с публикации",
  menu_unpublished: "Снятие меню с публикации",
  member_role_changed: "Изменение участника",
};
function date(value: string) {
  return new Date(value).toLocaleString("ru-RU");
}
export function SystemAdmin({
  onDirty,
}: {
  onDirty: (dirty: boolean) => void;
}) {
  const [planDirty, setPlanDirty] = useState(false);
  useEffect(() => {
    onDirty(planDirty);
    return () => onDirty(false);
  }, [planDirty, onDirty]);
  const [section, setSection] = useState<Section>("organizations");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [listing, setListing] = useState<Listing>({ results: [], total: 0 });
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [subscriptionUser, setSubscriptionUser] = useState<string | null>(null);
  const [members, setMembers] = useState<Members | null>(null);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setError("");
    Promise.all([
      api<Record<string, number>>("admin/overview"),
      api<Listing>(
        `admin/${section === "plans" ? "users" : section}?q=${encodeURIComponent(query)}&offset=${offset}`,
      ),
    ])
      .then(([summary, list]) => {
        if (current) {
          setCounts(summary);
          setListing(list);
        }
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
  }, [section, query, offset, revision]);
  async function mutate(path: string, method = "POST", body?: unknown) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(path, method, body);
      setNotice("Изменения сохранены.");
      setRevision((v) => v + 1);
      if (members)
        setMembers(
          await api<Members>(`admin/organizations/${members.id}/members`),
        );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function openMembers(row: Row) {
    setError("");
    setBusy(true);
    try {
      setMembers(await api<Members>(`admin/organizations/${row.id}/members`));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="system-admin" aria-label="Главная админка системы">
      <div className="system-admin-note">
        <ShieldCheck size={24} />
        <div>
          <strong>Владелец системы</strong>
          <p>
            Все организации и аккаунты DEO TAP. Изменения записываются в журнал
            действий.
          </p>
        </div>
      </div>
      <div className="system-metrics">
        {[
          ["users", "Пользователи"],
          ["organizations", "Организации"],
          ["pages", "Страницы"],
          ["menus", "Меню и магазины"],
          ["stores", "Из них магазины"],
          ["tags", "Метки"],
        ].map(([key, label]) => (
          <article className="cell" key={key}>
            <span>{label}</span>
            <strong>{counts[key] ?? "—"}</strong>
          </article>
        ))}
      </div>
      <div className="system-tabs" role="group" aria-label="Разделы админки">
        {sections.map(([key, label]) => (
          <button
            type="button"
            key={key}
            className={`button ${section === key ? "dark" : "secondary"}`}
            aria-pressed={section === key}
            disabled={busy}
            onClick={() => {
              if (
                planDirty &&
                !window.confirm(
                  "Переключить раздел? Несохранённые изменения тарифа будут потеряны.",
                )
              )
                return;
              setPlanDirty(false);
              setSection(key);
              setOffset(0);
              setQuery("");
              setSearch("");
              setMembers(null);
              setSubscriptionUser(null);
              setNotice("");
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {section !== "plans" && (
        <form
          className="system-search"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(search.trim());
            setOffset(0);
          }}
        >
          <label>
            <span className="sr-only">Поиск в выбранном разделе</span>
            <input
              value={search}
              maxLength={200}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск по названию или email"
            />
          </label>
          <button className="button secondary" disabled={busy}>
            <Search size={17} />
            Найти
          </button>
          <button
            type="button"
            className="button secondary"
            disabled={busy || loading}
            onClick={() => setRevision((v) => v + 1)}
          >
            <RefreshCw size={17} />
            Обновить
          </button>
        </form>
      )}
      {section === "plans" && <PlanEditor onDirty={setPlanDirty} />}
      {error && (
        <div className="error" role="alert">
          {error}
          <button
            type="button"
            className="text-link"
            onClick={() => setRevision((v) => v + 1)}
          >
            Повторить загрузку
          </button>
        </div>
      )}
      {notice && (
        <p className="success" role="status">
          {notice}
        </p>
      )}
      {subscriptionUser && (
        <SubscriptionEditor
          key={subscriptionUser}
          userId={subscriptionUser}
          onClose={() => setSubscriptionUser(null)}
          onSaved={() => setRevision((v) => v + 1)}
        />
      )}
      {members && (
        <section
          className="cell system-members"
          aria-label="Участники организации"
        >
          <div className="cell-title">
            <h2>{members.name}: участники</h2>
            <button
              type="button"
              className="icon-button"
              aria-label="Закрыть участников"
              onClick={() => setMembers(null)}
            >
              <X />
            </button>
          </div>
          <p className="helper">
            Владельцы сохраняют свои права. Разные способы входа могут создавать
            отдельные аккаунты — выбирайте точный ID пользователя.
          </p>
          {members.members.map((m) => (
            <div className="system-member" key={m.id}>
              <div>
                <strong>{m.email || "Без email"}</strong>
                <small>{m.id}</small>
              </div>
              <span>{roles[m.role]}</span>
              {m.role !== "owner" && (
                <button
                  type="button"
                  className="text-link"
                  disabled={busy}
                  onClick={() => {
                    const role = m.role === "admin" ? "editor" : "admin";
                    if (
                      window.confirm(
                        `Изменить роль ${m.email || m.id} на «${roles[role]}»?`,
                      )
                    )
                      mutate(
                        `admin/organizations/${members.id}/members`,
                        "POST",
                        { user_id: m.id, role },
                      );
                  }}
                >
                  Сделать{" "}
                  {m.role === "admin" ? "редактором" : "администратором"}
                </button>
              )}
            </div>
          ))}
          <form
            className="system-member-form"
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              mutate(`admin/organizations/${members.id}/members`, "POST", {
                user_id: data.get("user_id"),
                role: data.get("role"),
              });
            }}
          >
            <label>
              ID пользователя
              <input
                name="user_id"
                required
                maxLength={256}
                placeholder="Скопируйте ID из раздела «Пользователи»"
              />
            </label>
            <label>
              Роль
              <select name="role">
                <option value="editor">Редактор</option>
                <option value="admin">Администратор</option>
              </select>
            </label>
            <button className="button dark" disabled={busy}>
              Добавить участника
            </button>
          </form>
        </section>
      )}
      {section === "plans" ? null : loading ? (
        <div className="cell empty" role="status">
          Загружаем данные системы…
        </div>
      ) : (
        !error && (
          <div className="cell system-list">
            <div className="table-wrap">
              <table>
                <caption>
                  {sections.find(([key]) => key === section)?.[1]} · Всего:{" "}
                  {listing.total}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">
                      {section === "audit" ? "Событие" : "Название / аккаунт"}
                    </th>
                    <th scope="col">
                      {section === "audit" ? "Кто и где" : "Сведения"}
                    </th>
                    <th scope="col">
                      {section === "audit" ? "Дата" : "Действия"}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {listing.results.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <strong>
                          {row.title ||
                            row.name ||
                            row.email ||
                            actions[row.action || ""] ||
                            row.action ||
                            "Без email"}
                        </strong>
                        <small className="system-id">
                          {section === "audit"
                            ? `${row.entity_type} · ${row.entity_id}`
                            : `ID: ${row.id}`}
                        </small>
                      </td>
                      <td>
                        {section === "organizations" ? (
                          <span>
                            {row.members} участников · {row.pages} страниц ·{" "}
                            {row.menus} меню и магазинов
                          </span>
                        ) : section === "users" ? (
                          <span>
                            {row.subscription && (
                              <>
                                <strong>
                                  {
                                    subscriptionStatuses[
                                      row.subscription.status
                                    ]
                                  }
                                </strong>{" "}
                                ·{" "}
                                {row.subscription.plan_name ||
                                  row.subscription.plan.toUpperCase()}
                                <br />
                              </>
                            )}
                            {row.organizations} организаций · с{" "}
                            {date(row.created_at)}
                          </span>
                        ) : section === "audit" ? (
                          <>
                            <span>{row.actor || "Системное действие"}</span>
                            <small className="system-id">
                              {row.organization}
                            </small>
                            <details>
                              <summary>Подробности</summary>
                              <pre>{row.changes_json}</pre>
                            </details>
                          </>
                        ) : (
                          <>
                            <span>{row.organization}</span>
                            <small className="system-id">
                              {section === "tags"
                                ? statuses[row.status || ""]
                                : row.published
                                  ? "Опубликовано"
                                  : "Черновик"}
                              {row.kind === "store"
                                ? " · Интернет-магазин"
                                : ""}
                            </small>
                          </>
                        )}
                      </td>
                      <td>
                        <div className="system-row-actions">
                          {section === "organizations" ? (
                            <>
                              <button
                                type="button"
                                className="text-link"
                                disabled={busy}
                                onClick={() => openMembers(row)}
                              >
                                Участники
                              </button>
                              <button
                                type="button"
                                className="text-link"
                                disabled={busy}
                                onClick={() => {
                                  const name = window.prompt(
                                    "Название организации",
                                    row.name,
                                  );
                                  if (name?.trim() && name !== row.name)
                                    mutate(
                                      `admin/organizations/${row.id}`,
                                      "PATCH",
                                      { name: name.trim() },
                                    );
                                }}
                              >
                                Переименовать
                              </button>
                            </>
                          ) : section === "audit" ? (
                            date(row.created_at)
                          ) : section === "users" ? (
                            <button
                              type="button"
                              className="text-link"
                              disabled={busy}
                              onClick={() => {
                                setSubscriptionUser(String(row.id));
                                setMembers(null);
                              }}
                            >
                              Управлять подпиской
                            </button>
                          ) : (
                            <>
                              {section !== "tags" && !!row.published && (
                                <a
                                  className="text-link"
                                  target="_blank"
                                  rel="noreferrer"
                                  href={`/${section === "pages" ? "p" : "m"}/${row.slug}`}
                                >
                                  Открыть <ArrowUpRight size={15} />
                                </a>
                              )}
                              <button
                                type="button"
                                className="text-link"
                                disabled={busy || row.status === "archived"}
                                onClick={() => {
                                  const action =
                                    section === "tags"
                                      ? row.status === "active"
                                        ? "suspend"
                                        : "activate"
                                      : row.published
                                        ? "unpublish"
                                        : "publish";
                                  if (
                                    window.confirm(
                                      `${action === "publish" ? "Опубликовать текущий черновик" : action === "unpublish" ? "Снять с публикации" : action === "suspend" ? "Заблокировать метку" : "Активировать метку"}: ${row.title || row.name || row.id}?`,
                                    )
                                  )
                                    mutate(
                                      `admin/${section}/${row.id}/${action}`,
                                    );
                                }}
                              >
                                {section === "tags"
                                  ? row.status === "active"
                                    ? "Заблокировать"
                                    : "Активировать"
                                  : row.published
                                    ? "Снять с публикации"
                                    : "Опубликовать"}
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!listing.results.length && (
                <p className="empty">Ничего не найдено.</p>
              )}
            </div>
            <div className="system-pagination">
              <span>
                {listing.total
                  ? `${offset + 1}–${Math.min(offset + 50, listing.total)} из ${listing.total}`
                  : "Нет записей"}
              </span>
              <button
                className="button secondary"
                type="button"
                disabled={offset === 0 || busy}
                onClick={() => setOffset(Math.max(0, offset - 50))}
              >
                Назад
              </button>
              <button
                className="button secondary"
                type="button"
                disabled={offset + 50 >= listing.total || busy}
                onClick={() => setOffset(offset + 50)}
              >
                Далее
              </button>
            </div>
          </div>
        )
      )}
    </section>
  );
}
