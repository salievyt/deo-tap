export type VenueSettings = { abandon_after_min: number; call_renotify_sec: number; call_max_notify: number; call_escalate_sec: number; stale_visit_min: number; timezone: string };
export const VENUE_DEFAULTS: Readonly<VenueSettings>;
export const VENUE_SETTING_BOUNDS: Readonly<Record<Exclude<keyof VenueSettings, "timezone">, [number, number]>>;
export const VENUE_LIMITS: Readonly<Record<string, number>>;
export const VENUE_POLL: Readonly<{ staff_active: number; staff_idle: number; staff_hidden: number; guest_active: number; guest_hidden: number; backoff_max: number }>;
export const CALL_ICONS: readonly string[];
export function venueSettings(stored: unknown): VenueSettings;
