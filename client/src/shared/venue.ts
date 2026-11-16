// Venue service API contract (mirrors worker/venue.js). Shared by guest, staff and owner UIs.
export { splitEqual, formatSom, lineTotal } from "../../../shared/venue-money.js";
export { VENUE_POLL, CALL_ICONS, VENUE_DEFAULTS } from "../../../shared/venue-config.js";
import type { VenueSettings } from "../../../shared/venue-config.js";
export type { VenueSettings };

export type VenueRole = "owner" | "admin" | "manager" | "waiter";
export type VisitStatus = "waiting" | "serving" | "closed" | "abandoned";
export type CallStatus = "sent" | "accepted" | "done" | "cancelled";
export type CallKind = "waiter" | "bill" | "custom";

export type Workspace = { id: number; name: string; role: VenueRole; configured: boolean };
export type Me = { user_id: string; role: VenueRole; can_manage: boolean; can_supervise: boolean; on_shift: boolean; shift_started_at: string | null; zone_ids: number[]; display_name: string };
export type CallType = { id: number; kind: CallKind; name: string; icon: string; position?: number; active?: boolean };
export type BoardCall = { id: number; type_id: number; kind: CallKind; name: string; icon: string; status: CallStatus; created_at: string; accepted_at: string | null; accepted_by: string | null; notify_count: number; escalated: boolean };
export type BoardVisit = { id: number; table_id: number; zone_id: number; status: "waiting" | "serving"; waiter: { user_id: string; name: string } | null; mine: boolean; guest_count: number | null; opened_at: string; claimed_at: string | null; last_activity_at: string; items_count: number; total_cents: number; calls: BoardCall[]; stale: boolean };
export type BoardZone = { id: number; name: string; position: number; staff_on_shift: number };
export type BoardTable = { id: number; zone_id: number; name: string; position: number; visit_id: number | null };
export type StaffOnShift = { user_id: string; name: string; role: VenueRole; started_at: string; zone_ids: number[]; all_zones: boolean };
export type Alert = { kind: "zone_unstaffed"; zone_id: number; count: number } | { kind: "call_escalated" | "visit_stale"; visit_id: number };
export type Board = {
  version: number; unchanged?: false; configured: boolean; server_time: string;
  organization: { id: number; name: string }; me: Me; settings: VenueSettings; push: { configured: boolean };
  zones: BoardZone[]; tables: BoardTable[]; visits: BoardVisit[]; staff_on_shift: StaffOnShift[]; call_types: CallType[]; alerts: Alert[];
};
export type BoardUnchanged = { version: number; unchanged: true; server_time: string; me: Me };

export type OrderItem = { id: number; menu_id: number | null; item_ref: string; title: string; unit_price_cents: number; quantity: number; currency: "KGS"; status: "active" | "void"; created_by: string | null; created_at: string; updated_at: string; voided_at: string | null; void_reason: string | null; total_cents: number };
export type Bill = { currency: "KGS"; total_cents: number; items_count: number; guests: number | null; shares: number[] | null };
export type VisitEvent = { id: number; kind: string; data: Record<string, unknown>; created_at: string; actor: { user_id: string; name: string } | null };
export type VisitDetail = {
  visit: { id: number; table_id: number; table_name: string; zone_id: number; status: VisitStatus; waiter: { user_id: string; name: string } | null; mine: boolean; can_operate: boolean; guest_count: number | null; opened_at: string; claimed_at: string | null; closed_at: string | null; close_reason: string | null; last_activity_at: string };
  items: OrderItem[];
  calls: (Omit<BoardCall, "accepted_by" | "type_id"> & { call_type_id: number; done_at: string | null; cancelled_at: string | null; cancel_reason: string | null })[];
  events: VisitEvent[];
  bill: Bill;
};
export type StaffMenu = { menu: { id: number; title: string; categories: { title: string; items: { title: string; description: string; price_cents: number; available: boolean }[] }[] } | null };

export type SetupZone = { id: number; name: string; position: number; active: boolean; created_at: string };
export type SetupTable = { id: number; zone_id: number; name: string; position: number; active: boolean; guest_url: string; visit_status: "waiting" | "serving" | null; created_at: string };
export type SetupStaff = { user_id: string; role: "waiter" | "manager"; status: "active" | "disabled"; display_name: string; email: string; zone_ids: number[]; on_shift: boolean; created_at: string };
export type SetupInvitation = { id: number; role: "waiter" | "manager"; display_name: string; zone_ids: number[]; status: "pending" | "accepted" | "revoked" | "expired"; created_at: string; expires_at: string; accepted_at: string | null };
export type Setup = {
  organization: { id: number; name: string }; role: VenueRole;
  zones: SetupZone[]; tables: SetupTable[]; call_types: (CallType & { active: boolean; position: number })[];
  staff: SetupStaff[]; invitations: SetupInvitation[];
  menus: { id: number; title: string; kind: "menu" | "store" }[]; menu_id: number | null;
  settings: VenueSettings; setting_bounds: Record<string, [number, number]>; icons: string[]; push: { configured: boolean };
};
export type HistoryRow = { id: number; status: "closed" | "abandoned"; opened_at: string; claimed_at: string | null; closed_at: string; close_reason: string; guest_count: number | null; table_name: string; zone_name: string; waiter_name: string | null; total_cents: number; calls_count: number };
export type TimeStats = { count: number; avg_sec: number | null; median_sec: number | null; p90_sec: number | null };
export type Analytics = {
  period: { days: number; since: string; until: string; timezone: string }; definitions: Record<string, string>;
  visits: { opened: number; served: number; abandoned: number; open_now: number };
  claim_time: TimeStats; accept_time: TimeStats; done_time: TimeStats;
  calls: { total: number; cancelled: number; escalated: number; by_type: { name: string; kind: CallKind; total: number; cancelled: number }[] };
  bill_total_cents: number; served_by_day: { day: string; count: number }[];
  by_waiter: { id: string; name: string; visits: number; total_cents: number }[]; by_zone: { id: number; name: string; visits: number; total_cents: number }[];
};

export type GuestCall = { id: number; type_id: number; name: string; kind: CallKind; status: CallStatus; created_at: string; accepted_at: string | null; done_at: string | null; delayed: boolean };
export type GuestState = {
  organization: { name: string }; table: { name: string }; call_types: CallType[]; has_menu: boolean; server_time: string;
  visit: { status: VisitStatus; open: boolean; opened_at: string; claimed_at: string | null; closed_at: string | null; waiter_name: string | null; guest_count: number | null } | null;
  calls: GuestCall[];
  bill: { currency: "KGS"; items: { title: string; quantity: number; unit_price_cents: number; total_cents: number }[]; total_cents: number; guests: number | null; shares: number[] | null } | null;
  deduplicated?: boolean;
};
export type GuestMenu = { menu: { title: string; title_kg: string; title_en: string; description: string; categories: { title: string; title_kg: string; title_en: string; items: { title: string; title_kg: string; title_en: string; description: string; description_kg: string; description_en: string; price: string; image_url: string; available: boolean }[] }[] } | null };
export type InvitationPreview = { organization_name: string; role: "waiter" | "manager"; status: "pending" | "accepted" | "revoked" | "expired"; expires_at: string };

export class VenueError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string, readonly data?: Record<string, unknown>) { super(message); this.name = "VenueError"; }
  get offline() { return this.status === 0; }
}
function csrfToken() {
  return decodeURIComponent(document.cookie.split("; ").find((c) => c.startsWith("csrftoken="))?.split("=")[1] ?? "");
}
/** Fetch wrapper: timeout, offline detection (status 0), server `code` passthrough. */
export async function venueFetch<T>(path: string, options: { method?: string; body?: unknown; guest?: boolean; timeoutMs?: number; signal?: AbortSignal } = {}): Promise<T> {
  const { method = "GET", body, guest = false, timeoutMs = 15000 } = options;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (guest) headers["X-Deo-Guest"] = "1";
  else headers["X-CSRFToken"] = csrfToken();
  let response: Response;
  try {
    const signals = [AbortSignal.timeout(timeoutMs), ...(options.signal ? [options.signal] : [])];
    response = await fetch(`/api/v1/${path}`, { method, credentials: "same-origin", headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.any(signals) });
  } catch {
    throw new VenueError(0, "Нет связи с сервером. Проверьте интернет — повторим автоматически.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new VenueError(response.status, data?.detail ?? "Сервис временно недоступен. Повторите позже.", data?.code, data ?? undefined);
  return data as T;
}
/** Ensures the CSRF cookie exists before the first staff write. */
export async function ensureCsrf() {
  if (!csrfToken()) await fetch("/api/v1/auth/session", { credentials: "same-origin" });
}
export const roleLabels: Record<VenueRole, string> = { owner: "Владелец", admin: "Администратор", manager: "Менеджер", waiter: "Официант" };
export const callStatusLabels: Record<CallStatus, string> = { sent: "Отправлен", accepted: "Принят", done: "Выполнен", cancelled: "Отменён" };
export const visitStatusLabels: Record<VisitStatus, string> = { waiting: "Ожидает официанта", serving: "Обслуживается", closed: "Завершено", abandoned: "Снято без обслуживания" };
export function elapsed(fromIso: string, nowMs = Date.now()) {
  const s = Math.max(0, Math.round((nowMs - Date.parse(fromIso)) / 1000));
  if (s < 60) return `${s} с`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m} мин` : `${Math.floor(m / 60)} ч ${m % 60} мин`;
}
