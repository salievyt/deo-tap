import type {
  PresetId,
  Theme,
  ThemeResolved,
  ThemeWarning,
} from "../../../shared/theme.js";
export type { Theme, ThemeResolved, ThemeWarning };
/** Brand theme fields returned with every page/menu (computed, never stored). */
export type Themed = {
  theme?: Theme | null;
  organization_theme?: Theme | null;
  theme_inherited?: ThemeResolved;
  theme_resolved?: ThemeResolved;
  theme_warnings?: ThemeWarning[];
};
export type OrganizationTheme = {
  organization: number;
  theme: Theme | null;
  theme_resolved: ThemeResolved;
  theme_warnings: ThemeWarning[];
  suggested_preset: PresetId | null;
};
export type Session = {
  authenticated: boolean;
  username: string;
  is_staff: boolean;
  is_system_admin?: boolean;
  auth_mode?: "chatgpt" | "app";
  provider?: "email" | "google" | "telegram" | "chatgpt" | null;
  logout_url?: string;
  sign_out_url?: string;
};
export type WorkspaceModule = "menu" | "store" | "page";
export type Organization = {
  business_type?: "cafe" | "retail" | "services" | "other" | null;
  modules?: WorkspaceModule[] | null;
  id: number;
  name: string;
  role: "owner" | "admin" | "editor";
  created_at: string;
};
export type Tag = {
  id: number;
  organization: number;
  name: string;
  public_code: string;
  status: "draft" | "active" | "suspended" | "archived";
  target_url: string;
  target_page: number | null;
  target_menu: number | null;
  chip_type: string;
};
const fieldLabels: Record<string, string> = {
  target_url: "Назначение",
  target_page: "Страница назначения",
  target_menu: "Меню назначения",
  categories: "Категории",
  items: "Блюда",
  title_kg: "Название KG",
  title_en: "Название EN",
  description_kg: "Описание KG",
  description_en: "Описание EN",
  image_url: "Фото",
  available: "Наличие",
  price: "Цена",
  organization: "Организация",
  title: "Название",
  name: "Название",
  description: "Описание",
  blocks: "Блоки",
  logo_url: "Логотип",
  accent: "Цвет",
  theme: "Оформление",
  password: "Пароль",
  email: "Email",
  username: "Email или логин",
  non_field_errors: "",
};
function errorMessages(value: unknown, path: string[] = []): string[] {
  if (typeof value === "string")
    return [(path.length ? path.join(" → ") + ": " : "") + value];
  if (Array.isArray(value))
    return value.flatMap((item, i) =>
      errorMessages(
        item,
        typeof item === "object" && item !== null
          ? [...path, String(i + 1)]
          : path,
      ),
    );
  if (value && typeof value === "object")
    return Object.entries(value).flatMap(([key, item]) =>
      errorMessages(
        item,
        (fieldLabels[key] ?? key) ? [...path, fieldLabels[key] ?? key] : path,
      ),
    );
  return [];
}
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const csrf =
    document.cookie
      .split("; ")
      .find((c) => c.startsWith("csrftoken="))
      ?.split("=")[1] ?? "";
  const response = await fetch(`/api/v1/${path}`, {
    method,
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      "X-CSRFToken": decodeURIComponent(csrf),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ApiError(
      response.status,
      data?.detail ??
        (data
          ? errorMessages(data).slice(0, 5).join(" · ")
          : "Не удалось выполнить запрос. Проверьте подключение и повторите."),
    );
  }
  return response.json();
}

export type PageBlock = {
  kind: "link" | "text" | "phone";
  title: string;
  value: string;
};
export type DigitalPage = Themed & {
  id: number;
  organization: number;
  slug: string;
  title: string;
  description: string;
  logo_url: string;
  accent: "orange" | "forest" | "graphite";
  blocks: PageBlock[];
  published: boolean;
  published_at: string | null;
  updated_at: string;
};

export type MenuItem = {
  title: string;
  title_kg: string;
  title_en: string;
  description: string;
  description_kg: string;
  description_en: string;
  price: string;
  image_url: string;
  available: boolean;
};
export type MenuCategory = {
  title: string;
  title_kg: string;
  title_en: string;
  items: MenuItem[];
};
export type DigitalMenu = Themed & {
  kind?: "menu" | "store";
  order_phone?: string;
  id: number;
  organization: number;
  slug: string;
  title: string;
  title_kg: string;
  title_en: string;
  description: string;
  description_kg: string;
  description_en: string;
  categories: MenuCategory[];
  published: boolean;
  published_at: string | null;
  updated_at: string;
};
