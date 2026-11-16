// WIKI content model. Articles are plain data so search, TOC and anchors are derived.
// Inline text markup: [[slug]] or [[slug#anchor|text]] — link to another article;
// «…» — exact UI label (rendered as a key cap); **…** — emphasis.
export type Tone = "free" | "wait" | "serve" | "call" | "info";
export type UiItem =
  | { kind: "button"; text: string }
  | { kind: "primary"; text: string }
  | { kind: "badge"; text: string; tone: Tone }
  | { kind: "tab"; text: string; current?: boolean };
export type Block =
  | { t: "p"; text: string }
  | { t: "steps"; items: string[] }
  | { t: "list"; items: string[] }
  | { t: "note"; tone: "info" | "warn" | "ok"; text: string }
  | { t: "ui"; caption: string; items: UiItem[] }
  | { t: "widget"; name: "split-calculator" | "launch-checklist" };
export type Section = { id: string; title: string; blocks: Block[] };
export type CategoryId =
  | "start"
  | "setup"
  | "staff"
  | "waiter"
  | "bill"
  | "notify"
  | "owner"
  | "other"
  | "help";
export type Article = {
  slug: string;
  title: string;
  category: CategoryId;
  /** Who performs it: Владелец, Администратор, Менеджер, Официант, Гость. */
  roles: string[];
  summary: string;
  purpose: string;
  prerequisites: string[];
  sections: Section[];
  expected: string[];
  errors: { text: string; fix: string }[];
  related: string[];
};
export const categories: { id: CategoryId; title: string; text: string }[] = [
  { id: "start", title: "Начало работы", text: "Регистрация, вход и первая организация." },
  { id: "setup", title: "Настройка заведения", text: "Зоны, столы, меню, QR-коды и NFC-метки." },
  { id: "staff", title: "Сотрудники", text: "Приглашения, зоны и доступ официантов." },
  { id: "waiter", title: "Работа официанта", text: "Смена, столы, вызовы, заказ и закрытие." },
  { id: "bill", title: "Разделение счёта", text: "Как делится счёт поровну и чем это отличается от оплаты." },
  { id: "notify", title: "Уведомления", text: "Звук, push и работа без интернета." },
  { id: "owner", title: "Для владельца", text: "Обзор зала, история, аналитика, обращения." },
  { id: "other", title: "Другие возможности", text: "Страницы, меню, метки, подписка и стиль." },
  { id: "help", title: "Решение проблем", text: "Что делать, если что-то пошло не так." },
];
