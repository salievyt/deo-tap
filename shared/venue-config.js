// Single source of timing and limit rules for the venue service.
// Server and client both import this file; no other module may hard-code these.
export const VENUE_DEFAULTS = Object.freeze({
  // A waiting visit with no guest heartbeat, calls or order items is treated as
  // a false or abandoned scan after this many minutes and frees the table.
  abandon_after_min: 20,
  // An unaccepted call re-notifies staff at this interval, at most call_max_notify times.
  call_renotify_sec: 90,
  call_max_notify: 5,
  // After this delay an unaccepted call is escalated to managers and owners.
  call_escalate_sec: 180,
  // A serving visit with no activity for this long is flagged as stale; it is
  // never closed automatically.
  stale_visit_min: 180,
  timezone: 'Asia/Bishkek',
});
// Owner-tunable fields and their inclusive bounds.
export const VENUE_SETTING_BOUNDS = Object.freeze({
  abandon_after_min: [5, 240],
  call_renotify_sec: [30, 900],
  call_max_notify: [1, 20],
  call_escalate_sec: [60, 3600],
  stale_visit_min: [30, 1440],
});
export const VENUE_LIMITS = Object.freeze({
  invite_days: 7,
  maintenance_every_sec: 20,
  guest_heartbeat_sec: 120,
  guest_cookie_hours: 12,
  // Restart of a just-closed visit from a stale tab needs an explicit tap.
  closed_resume_min: 30,
  guest_visit_per_table_hour: 120,
  guest_visit_per_ip_hour: 600,
  guest_calls_per_token_hour: 30,
  guest_calls_per_visit_hour: 60,
  staff_writes_per_hour: 3000,
  zones: 50,
  tables: 300,
  call_types: 12,
  staff: 200,
  items_per_visit: 200,
  history_page: 50,
});
// Client polling cadence (milliseconds).
export const VENUE_POLL = Object.freeze({
  staff_active: 4000,
  staff_idle: 12000,
  staff_hidden: 60000,
  guest_active: 6000,
  guest_hidden: 30000,
  backoff_max: 60000,
});
export const CALL_ICONS = Object.freeze(['hand', 'receipt', 'droplet', 'utensils', 'baby', 'sparkles', 'cup', 'bell', 'message']);
export function venueSettings(stored) {
  const result = {...VENUE_DEFAULTS};
  if (stored && typeof stored === 'object') {
    for (const [key, [min, max]] of Object.entries(VENUE_SETTING_BOUNDS)) {
      const value = stored[key];
      if (Number.isInteger(value) && value >= min && value <= max) result[key] = value;
    }
  }
  return result;
}
