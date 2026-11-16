// DEO TAP venue service: zones, tables, visits, staff, shifts, calls, orders, split bill.
// Storage is D1 behind a bridge without interactive transactions, so every
// race-sensitive change is one conditional statement or one atomic batch whose
// dependent statements are guarded by changes() or by a per-request timestamp.
import {VENUE_LIMITS, VENUE_SETTING_BOUNDS, CALL_ICONS, venueSettings} from '../shared/venue-config.js';
import {splitEqual, lineTotal} from '../shared/venue-money.js';
import {vapidConfig, validSubscription, sendPush} from './webpush.js';

const GUEST_COOKIE = '__Host-deo_guest';
const ACTIVE_CALL = "('sent','accepted')";
const enc = new TextEncoder();
const iso = ms => new Date(ms).toISOString();
async function sha256(value) {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}
const rows = result => result?.results ?? [];
const nameSql = (staff, user) => `COALESCE(NULLIF(${staff}.display_name,''),substr(${user}.email,1,instr(${user}.email,'@')-1))`;

/* ------------------------------------------------------------------ access */

async function access(db, h, user, orgId) {
  const org = h.id(orgId);
  const row = await db.prepare(`SELECT o.id,o.name,m.role AS member_role,s.role AS staff_role,s.status AS staff_status,s.display_name,
      vs.version,vs.menu_id,vs.settings_json,
      (SELECT started_at FROM venue_shifts WHERE organization_id=o.id AND user_id=? AND ended_at IS NULL) AS shift_started_at,
      (SELECT json_group_array(zone_id) FROM venue_staff_zones WHERE organization_id=o.id AND user_id=?) AS zone_ids
    FROM organizations o
    LEFT JOIN memberships m ON m.organization_id=o.id AND m.user_id=?
    LEFT JOIN venue_staff s ON s.organization_id=o.id AND s.user_id=?
    LEFT JOIN venue_state vs ON vs.organization_id=o.id
    WHERE o.id=?`).bind(user.id, user.id, user.id, user.id, org).first();
  if (!row) h.fail(404, 'Заведение не найдено.');
  let role = null;
  if (['owner', 'admin'].includes(row.member_role)) role = row.member_role;
  else if (row.staff_role) {
    if (row.staff_status !== 'active') h.fail(403, 'Доступ к заведению отключён владельцем.');
    role = row.staff_role;
  }
  if (!role) h.fail(404, 'Заведение не найдено.');
  let settings = {};
  try { settings = JSON.parse(row.settings_json || '{}'); } catch { settings = {}; }
  return {
    org: row.id, name: row.name, role, user: user.id,
    manage: role === 'owner' || role === 'admin', supervise: role !== 'waiter',
    zones: JSON.parse(row.zone_ids || '[]'), onShift: !!row.shift_started_at, shiftStartedAt: row.shift_started_at,
    version: row.version ?? 0, configured: row.version != null, menuId: row.menu_id ?? null,
    settings: venueSettings(settings), rawSettings: settings, displayName: row.display_name || '',
  };
}
function requireManage(h, a) { if (!a.manage) h.fail(403, 'Настройки заведения доступны владельцу и администратору.'); }
function requireSupervise(h, a) { if (!a.supervise) h.fail(403, 'Раздел доступен менеджеру, администратору и владельцу.'); }
function requireConfigured(h, a) { if (!a.configured) h.fail(409, 'Заведение ещё не настроено. Владелец должен создать зоны и столы.'); }
function coversZone(a, zoneId) { return a.supervise || a.zones.includes(zoneId); }

function bump(db, org, stamp) { return db.prepare('UPDATE venue_state SET version=version+1,updated_at=? WHERE organization_id=?').bind(stamp, org); }
function bumpIfChanged(db, org, stamp) { return db.prepare('UPDATE venue_state SET version=version+1,updated_at=? WHERE organization_id=? AND changes()=1').bind(stamp, org); }
function event(db, org, visit, kind, actor, data = {}) {
  return db.prepare('INSERT INTO venue_events (organization_id,visit_id,kind,actor_id,data_json,created_at) VALUES (?,?,?,?,?,?)').bind(org, visit, kind, actor, JSON.stringify(data), iso(Date.now()));
}
function eventIfChanged(db, org, visit, kind, actor, data, stamp) {
  return db.prepare('INSERT INTO venue_events (organization_id,visit_id,kind,actor_id,data_json,created_at) SELECT ?,?,?,?,?,? WHERE changes()=1').bind(org, visit, kind, actor, JSON.stringify(data), stamp);
}

async function ensureState(db, h, a) {
  if (a.configured) return;
  const stamp = h.now();
  await db.batch([
    db.prepare("INSERT INTO venue_state (organization_id,version,settings_json,created_at,updated_at) VALUES (?,1,'{}',?,?) ON CONFLICT(organization_id) DO NOTHING").bind(a.org, stamp, stamp),
    db.prepare("INSERT INTO venue_call_types (id,organization_id,kind,name,icon,position,active,created_at,updated_at) SELECT ?,?,'waiter','Позвать официанта','hand',0,1,?,? WHERE NOT EXISTS(SELECT 1 FROM venue_call_types WHERE organization_id=? AND kind='waiter')").bind(h.randomId(), a.org, stamp, stamp, a.org),
    db.prepare("INSERT INTO venue_call_types (id,organization_id,kind,name,icon,position,active,created_at,updated_at) SELECT ?,?,'bill','Попросить счёт','receipt',1,1,?,? WHERE NOT EXISTS(SELECT 1 FROM venue_call_types WHERE organization_id=? AND kind='bill')").bind(h.randomId(), a.org, stamp, stamp, a.org),
  ]);
  a.configured = true;
  a.version = (await db.prepare('SELECT version FROM venue_state WHERE organization_id=?').bind(a.org).first())?.version ?? 1;
}

/* ------------------------------------------------------------ maintenance */

// Lazy background work, throttled per organization: frees abandoned scans and
// re-notifies/escalates unaccepted calls. Runs on staff and guest polls because
// the hosting plan has no frequent scheduler. One storage round trip.
async function maintain(db, env, org, settings) {
  const nowMs = Date.now(), stamp = iso(nowMs);
  const gate = '(SELECT maintained_at FROM venue_state WHERE organization_id=?)=?';
  const result = await db.batch([
    db.prepare('UPDATE venue_state SET maintained_at=? WHERE organization_id=? AND (maintained_at IS NULL OR maintained_at<?)').bind(stamp, org, iso(nowMs - VENUE_LIMITS.maintenance_every_sec * 1000)),
    db.prepare(`UPDATE venue_visits SET status='abandoned',closed_at=?,close_reason='timeout',updated_at=? WHERE organization_id=? AND status='waiting' AND last_activity_at<?
      AND NOT EXISTS(SELECT 1 FROM venue_calls c WHERE c.visit_id=venue_visits.id AND c.status IN ${ACTIVE_CALL})
      AND NOT EXISTS(SELECT 1 FROM venue_order_items i WHERE i.visit_id=venue_visits.id AND i.status='active') AND ${gate}`).bind(stamp, stamp, org, iso(nowMs - settings.abandon_after_min * 60000), org, stamp),
    db.prepare(`INSERT INTO venue_events (organization_id,visit_id,kind,actor_id,data_json,created_at) SELECT organization_id,id,'visit_abandoned',NULL,'{"reason":"timeout"}',? FROM venue_visits WHERE organization_id=? AND closed_at=? AND close_reason='timeout'`).bind(stamp, org, stamp),
    db.prepare(`UPDATE venue_calls SET notify_count=notify_count+1,notified_at=?,escalated_at=CASE WHEN escalated_at IS NULL AND created_at<? THEN ? ELSE escalated_at END
      WHERE organization_id=? AND status='sent' AND notified_at<? AND notify_count<? AND ${gate}`).bind(stamp, iso(nowMs - settings.call_escalate_sec * 1000), stamp, org, iso(nowMs - settings.call_renotify_sec * 1000), settings.call_max_notify, org, stamp),
    db.prepare(`INSERT INTO venue_events (organization_id,visit_id,kind,actor_id,data_json,created_at) SELECT organization_id,visit_id,CASE WHEN escalated_at=? THEN 'call_escalated' ELSE 'call_renotified' END,NULL,json_object('call_id',id,'notify_count',notify_count),? FROM venue_calls WHERE organization_id=? AND notified_at=? AND status='sent' AND notify_count>1`).bind(stamp, stamp, org, stamp),
    db.prepare(`UPDATE venue_state SET version=version+1 WHERE organization_id=? AND maintained_at=? AND (EXISTS(SELECT 1 FROM venue_visits WHERE organization_id=? AND closed_at=? AND close_reason='timeout') OR EXISTS(SELECT 1 FROM venue_calls WHERE organization_id=? AND notified_at=? AND status='sent' AND notify_count>1))`).bind(org, stamp, org, stamp, org, stamp),
    // Guest device tokens of long-finished visits are no longer needed.
    db.prepare(`DELETE FROM venue_guest_tokens WHERE visit_id IN (SELECT id FROM venue_visits WHERE organization_id=? AND closed_at IS NOT NULL AND closed_at<?) AND ${gate}`).bind(org, iso(nowMs - 86400000), org, stamp),
    db.prepare('SELECT version FROM venue_state WHERE organization_id=?').bind(org),
    db.prepare(`SELECT c.id,c.visit_id,c.escalated_at,c.notify_count,v.zone_id,v.waiter_id,t.name AS table_name,ct.name AS type_name FROM venue_calls c JOIN venue_visits v ON v.id=c.visit_id JOIN venue_tables t ON t.id=v.table_id JOIN venue_call_types ct ON ct.id=c.call_type_id
      WHERE c.organization_id=? AND c.notified_at=? AND c.status='sent' AND c.notify_count>1 AND ${gate}`).bind(org, stamp, org, stamp),
  ]);
  const version = rows(result[7])[0]?.version ?? 0;
  const repeated = rows(result[8]);
  for (const call of repeated) {
    await notify(env, db, org, {zoneId: call.zone_id, waiterId: call.waiter_id, escalate: call.escalated_at === stamp || !!call.escalated_at},
      {title: call.escalated_at ? `Долгое ожидание: ${call.table_name}` : `Напоминание: ${call.table_name}`, body: `${call.type_name}. Вызов ещё не принят.`, tag: `call-${call.id}`, kind: 'call'});
  }
  return version;
}

/* ---------------------------------------------------------- notifications */

async function notify(env, db, org, {zoneId, waiterId = null, escalate = false, only = null}, message) {
  const vapid = vapidConfig(env);
  if (!vapid) return {configured: false, sent: 0};
  try {
    const subs = rows(await db.prepare('SELECT id,user_id,endpoint,p256dh,auth FROM venue_push_subscriptions WHERE organization_id=? LIMIT 500').bind(org).all());
    if (!subs.length) return {configured: true, sent: 0};
    const recipients = new Set(only || []);
    if (!only) {
      const shifts = rows(await db.prepare(`SELECT sh.user_id,st.role AS staff_role,st.status,m.role AS member_role,(SELECT json_group_array(zone_id) FROM venue_staff_zones z WHERE z.organization_id=sh.organization_id AND z.user_id=sh.user_id) AS zone_ids
        FROM venue_shifts sh LEFT JOIN venue_staff st ON st.organization_id=sh.organization_id AND st.user_id=sh.user_id LEFT JOIN memberships m ON m.organization_id=sh.organization_id AND m.user_id=sh.user_id
        WHERE sh.organization_id=? AND sh.ended_at IS NULL`).bind(org).all());
      const onShift = shifts.filter(s => ['owner', 'admin'].includes(s.member_role) || (s.staff_role && s.status === 'active'));
      if (waiterId && onShift.some(s => s.user_id === waiterId)) recipients.add(waiterId);
      if (!waiterId) for (const s of onShift) if (s.staff_role === 'manager' || ['owner', 'admin'].includes(s.member_role) || JSON.parse(s.zone_ids || '[]').includes(zoneId)) recipients.add(s.user_id);
      if (escalate || !recipients.size) {
        const supervisors = rows(await db.prepare("SELECT user_id FROM memberships WHERE organization_id=? AND role IN ('owner','admin') UNION SELECT user_id FROM venue_staff WHERE organization_id=? AND role='manager' AND status='active'").bind(org, org).all());
        for (const s of supervisors) recipients.add(s.user_id);
      }
    }
    const targets = subs.filter(s => recipients.has(s.user_id)).slice(0, 50);
    const outcomes = await Promise.all(targets.map(s => sendPush(s, {...message, url: `/staff?org=${org}`, org}, vapid)));
    const stamp = iso(Date.now()), updates = [];
    targets.forEach((s, index) => {
      if (outcomes[index] === 'gone') updates.push(db.prepare('DELETE FROM venue_push_subscriptions WHERE id=?').bind(s.id));
      else if (outcomes[index] === 'ok') updates.push(db.prepare('UPDATE venue_push_subscriptions SET last_success_at=?,failures=0 WHERE id=?').bind(stamp, s.id));
      else updates.push(db.prepare('UPDATE venue_push_subscriptions SET failures=failures+1 WHERE id=?').bind(s.id));
    });
    updates.push(db.prepare('DELETE FROM venue_push_subscriptions WHERE organization_id=? AND failures>=5').bind(org));
    if (updates.length) await db.batch(updates.slice(-50));
    const sent = outcomes.filter(value => value === 'ok').length;
    if (targets.length && sent < targets.length) console.warn('venue_push_partial', {targets: targets.length, sent});
    return {configured: true, sent, targets: targets.length};
  } catch {
    // Push is an extra channel; the open panel still shows and sounds the event.
    console.warn('venue_push_failed');
    return {configured: true, sent: 0};
  }
}

/* ------------------------------------------------------------------ board */

async function boardData(db, a, stamp) {
  const result = await db.batch([
    db.prepare('SELECT id,name,position FROM venue_zones WHERE organization_id=? AND active=1 ORDER BY position,id').bind(a.org),
    db.prepare('SELECT id,zone_id,name,position FROM venue_tables WHERE organization_id=? AND active=1 ORDER BY position,id').bind(a.org),
    db.prepare(`SELECT v.id,v.table_id,v.zone_id,v.status,v.waiter_id,v.guest_count,v.opened_at,v.claimed_at,v.last_activity_at,${nameSql('st', 'u')} AS waiter_name,
        (SELECT COUNT(*) FROM venue_order_items i WHERE i.visit_id=v.id AND i.status='active') AS items_count,
        (SELECT COALESCE(SUM(i.unit_price_cents*i.quantity),0) FROM venue_order_items i WHERE i.visit_id=v.id AND i.status='active') AS total_cents
      FROM venue_visits v LEFT JOIN users u ON u.id=v.waiter_id LEFT JOIN venue_staff st ON st.organization_id=v.organization_id AND st.user_id=v.waiter_id
      WHERE v.organization_id=? AND v.closed_at IS NULL ORDER BY v.opened_at`).bind(a.org),
    db.prepare(`SELECT c.id,c.visit_id,c.call_type_id,c.status,c.created_at,c.accepted_at,c.accepted_by,c.notify_count,c.escalated_at,ct.kind,ct.name,ct.icon
      FROM venue_calls c JOIN venue_call_types ct ON ct.id=c.call_type_id WHERE c.organization_id=? AND c.status IN ${ACTIVE_CALL} ORDER BY c.created_at`).bind(a.org),
    db.prepare(`SELECT sh.user_id,sh.started_at,st.role AS staff_role,st.status AS staff_status,m.role AS member_role,${nameSql('st', 'u')} AS name,
        (SELECT json_group_array(zone_id) FROM venue_staff_zones z WHERE z.organization_id=sh.organization_id AND z.user_id=sh.user_id) AS zone_ids
      FROM venue_shifts sh JOIN users u ON u.id=sh.user_id LEFT JOIN venue_staff st ON st.organization_id=sh.organization_id AND st.user_id=sh.user_id
      LEFT JOIN memberships m ON m.organization_id=sh.organization_id AND m.user_id=sh.user_id WHERE sh.organization_id=? AND sh.ended_at IS NULL ORDER BY sh.started_at`).bind(a.org),
    db.prepare('SELECT id,kind,name,icon,position FROM venue_call_types WHERE organization_id=? AND active=1 ORDER BY position,id').bind(a.org),
  ]);
  const [zones, tables, visits, calls, shifts, callTypes] = result.map(rows);
  const nowMs = Date.parse(stamp), staleBefore = nowMs - a.settings.stale_visit_min * 60000, escalateBefore = nowMs - a.settings.call_escalate_sec * 1000;
  const staff = shifts.filter(s => ['owner', 'admin'].includes(s.member_role) || (s.staff_role && s.staff_status === 'active')).map(s => {
    const role = ['owner', 'admin'].includes(s.member_role) ? s.member_role : s.staff_role;
    return {user_id: s.user_id, name: s.name, role, started_at: s.started_at, zone_ids: role === 'waiter' ? JSON.parse(s.zone_ids || '[]') : zones.map(z => z.id), all_zones: role !== 'waiter'};
  });
  const visible = v => a.supervise || a.zones.includes(v.zone_id) || v.waiter_id === a.user;
  const callsByVisit = new Map();
  for (const c of calls) {
    const list = callsByVisit.get(c.visit_id) || [];
    list.push({id: c.id, type_id: c.call_type_id, kind: c.kind, name: c.name, icon: c.icon, status: c.status, created_at: c.created_at, accepted_at: c.accepted_at, accepted_by: c.accepted_by, notify_count: c.notify_count, escalated: !!c.escalated_at || (c.status === 'sent' && Date.parse(c.created_at) < escalateBefore)});
    callsByVisit.set(c.visit_id, list);
  }
  const openVisits = visits.filter(visible).map(v => ({
    id: v.id, table_id: v.table_id, zone_id: v.zone_id, status: v.status,
    waiter: v.waiter_id ? {user_id: v.waiter_id, name: v.waiter_name} : null, mine: v.waiter_id === a.user,
    guest_count: v.guest_count, opened_at: v.opened_at, claimed_at: v.claimed_at, last_activity_at: v.last_activity_at,
    items_count: v.items_count, total_cents: v.total_cents, calls: callsByVisit.get(v.id) || [],
    stale: v.status === 'serving' && Date.parse(v.last_activity_at) < staleBefore,
  }));
  const visitByTable = new Map(visits.map(v => [v.table_id, v.id]));
  const zoneVisible = z => a.supervise || a.zones.includes(z.id) || openVisits.some(v => v.zone_id === z.id);
  const shownZones = zones.filter(zoneVisible).map(z => ({...z, staff_on_shift: staff.filter(s => s.role === 'waiter' && s.zone_ids.includes(z.id)).length}));
  const shownZoneIds = new Set(shownZones.map(z => z.id));
  const alerts = [];
  if (a.supervise) {
    for (const z of shownZones) {
      const pending = openVisits.filter(v => v.zone_id === z.id && (v.status === 'waiting' || v.calls.some(c => c.status === 'sent')));
      if (z.staff_on_shift === 0 && pending.length) alerts.push({kind: 'zone_unstaffed', zone_id: z.id, count: pending.length});
    }
    for (const v of openVisits) if (v.calls.some(c => c.escalated && c.status === 'sent')) alerts.push({kind: 'call_escalated', visit_id: v.id});
    for (const v of openVisits) if (v.stale) alerts.push({kind: 'visit_stale', visit_id: v.id});
  }
  return {
    zones: shownZones,
    tables: tables.filter(t => shownZoneIds.has(t.zone_id)).map(t => ({...t, visit_id: visitByTable.get(t.id) ?? null})),
    visits: openVisits, staff_on_shift: staff, call_types: callTypes, alerts,
  };
}
function me(a) {
  return {user_id: a.user, role: a.role, can_manage: a.manage, can_supervise: a.supervise, on_shift: a.onShift, shift_started_at: a.shiftStartedAt, zone_ids: a.zones, display_name: a.displayName};
}
async function board(request, env, h, a) {
  const since = Number(new URL(request.url).searchParams.get('since') || 0);
  const base = {organization: {id: a.org, name: a.name}, me: me(a), settings: a.settings, push: {configured: !!vapidConfig(env)}};
  if (!a.configured) return h.json({...base, configured: false, version: 0, zones: [], tables: [], visits: [], staff_on_shift: [], call_types: [], alerts: []});
  const version = await maintain(env.DB, env, a.org, a.settings);
  const stamp = h.now();
  if (since && since === version) return h.json({version, unchanged: true, server_time: stamp, me: me(a)});
  return h.json({...base, configured: true, version, server_time: stamp, ...await boardData(env.DB, a, stamp)});
}

/* ----------------------------------------------------------------- visits */

async function loadVisit(db, h, a, visitId) {
  const visit = await db.prepare(`SELECT v.*,t.name AS table_name,t.public_token,${nameSql('st', 'u')} AS waiter_name FROM venue_visits v JOIN venue_tables t ON t.id=v.table_id
    LEFT JOIN users u ON u.id=v.waiter_id LEFT JOIN venue_staff st ON st.organization_id=v.organization_id AND st.user_id=v.waiter_id
    WHERE v.id=? AND v.organization_id=?`).bind(h.id(visitId), a.org).first();
  if (!visit) h.fail(404, 'Посещение не найдено.');
  if (!a.supervise && !a.zones.includes(visit.zone_id) && visit.waiter_id !== a.user) h.fail(404, 'Посещение не найдено.');
  return visit;
}
function canOperate(a, visit) { return a.supervise || visit.waiter_id === a.user; }
function requireOperate(h, a, visit) {
  if (!canOperate(a, visit)) h.fail(403, visit.waiter_id ? 'Стол обслуживает другой сотрудник.' : 'Сначала возьмите стол.');
}
async function visitDetail(db, h, a, visit, guests) {
  const result = await db.batch([
    db.prepare('SELECT id,menu_id,item_ref,title,unit_price_cents,quantity,currency,status,created_by,created_at,updated_at,voided_at,void_reason FROM venue_order_items WHERE visit_id=? ORDER BY created_at,id').bind(visit.id),
    db.prepare(`SELECT c.id,c.call_type_id,c.status,c.created_at,c.accepted_at,c.done_at,c.cancelled_at,c.cancel_reason,c.notify_count,c.escalated_at,ct.kind,ct.name,ct.icon FROM venue_calls c JOIN venue_call_types ct ON ct.id=c.call_type_id WHERE c.visit_id=? ORDER BY c.created_at`).bind(visit.id),
    db.prepare(`SELECT e.id,e.kind,e.data_json,e.created_at,e.actor_id,${nameSql('st', 'u')} AS actor_name FROM venue_events e LEFT JOIN users u ON u.id=e.actor_id LEFT JOIN venue_staff st ON st.organization_id=e.organization_id AND st.user_id=e.actor_id WHERE e.visit_id=? ORDER BY e.created_at,e.id LIMIT 200`).bind(visit.id),
  ]);
  const [items, calls, events] = result.map(rows);
  return {
    visit: {id: visit.id, table_id: visit.table_id, table_name: visit.table_name, zone_id: visit.zone_id, status: visit.status, waiter: visit.waiter_id ? {user_id: visit.waiter_id, name: visit.waiter_name} : null, mine: visit.waiter_id === a.user, can_operate: canOperate(a, visit), guest_count: visit.guest_count, opened_at: visit.opened_at, claimed_at: visit.claimed_at, closed_at: visit.closed_at, close_reason: visit.close_reason, last_activity_at: visit.last_activity_at},
    items: items.map(i => ({...i, total_cents: lineTotal(i.unit_price_cents, i.quantity)})),
    calls: calls.map(c => ({...c, escalated: !!c.escalated_at})),
    events: events.map(e => ({id: e.id, kind: e.kind, data: JSON.parse(e.data_json || '{}'), created_at: e.created_at, actor: e.actor_id ? {user_id: e.actor_id, name: e.actor_name} : null})),
    bill: bill(items, guests ?? visit.guest_count),
  };
}
function bill(items, guests) {
  const active = items.filter(i => i.status === 'active');
  const total = active.reduce((sum, i) => sum + lineTotal(i.unit_price_cents, i.quantity), 0);
  const count = Number.isInteger(guests) && guests >= 1 && guests <= 50 ? guests : null;
  return {currency: 'KGS', total_cents: total, items_count: active.length, guests: count, shares: count ? splitEqual(total, count) : null};
}
function guestsParam(request) {
  const raw = new URL(request.url).searchParams.get('guests');
  if (raw === null) return null;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 1 && value <= 50 ? value : null;
}
async function shiftOpen(db, org, user) {
  return !!await db.prepare('SELECT 1 AS open FROM venue_shifts WHERE organization_id=? AND user_id=? AND ended_at IS NULL').bind(org, user).first();
}
const openShiftSql = 'EXISTS(SELECT 1 FROM venue_shifts WHERE organization_id=? AND user_id=? AND ended_at IS NULL)';

async function claimVisit(db, h, env, a, visit) {
  if (!a.onShift) h.fail(409, 'Начните смену, чтобы брать столы.');
  if (!coversZone(a, visit.zone_id)) h.fail(403, 'Этот стол находится не в вашей зоне.');
  if (visit.status !== 'waiting') h.fail(409, visit.waiter_id === a.user ? 'Вы уже обслуживаете этот стол.' : 'Стол уже взял другой сотрудник.');
  const stamp = h.now();
  const result = await db.batch([
    db.prepare(`UPDATE venue_visits SET status='serving',waiter_id=?,claimed_at=COALESCE(claimed_at,?),last_activity_at=?,updated_at=? WHERE id=? AND organization_id=? AND status='waiting' AND waiter_id IS NULL AND ${openShiftSql}`).bind(a.user, stamp, stamp, stamp, visit.id, a.org, a.org, a.user),
    eventIfChanged(db, a.org, visit.id, 'visit_claimed', a.user, {waiter: a.user}, stamp),
    bumpIfChanged(db, a.org, stamp),
  ]);
  if (!result[0].meta.changes) h.fail(409, 'Стол уже взял другой сотрудник.');
  return stamp;
}
async function eligibleTarget(db, h, a, target, zoneIds) {
  if (typeof target !== 'string' || !target || target.length > 256) h.fail(400, 'Выберите сотрудника.');
  const row = await db.prepare(`SELECT m.role AS member_role,st.role AS staff_role,st.status,(SELECT json_group_array(zone_id) FROM venue_staff_zones z WHERE z.organization_id=? AND z.user_id=?) AS zone_ids,
      EXISTS(SELECT 1 FROM venue_shifts WHERE organization_id=? AND user_id=? AND ended_at IS NULL) AS on_shift
    FROM (SELECT 1) LEFT JOIN memberships m ON m.organization_id=? AND m.user_id=? LEFT JOIN venue_staff st ON st.organization_id=? AND st.user_id=?`).bind(a.org, target, a.org, target, a.org, target, a.org, target).first();
  const supervisor = ['owner', 'admin'].includes(row?.member_role) || (row?.staff_role === 'manager' && row.status === 'active');
  const waiter = row?.staff_role === 'waiter' && row.status === 'active';
  if (!supervisor && !waiter) h.fail(400, 'Сотрудник недоступен.');
  if (!row.on_shift) h.fail(409, 'Выбранный сотрудник не на смене.');
  const zones = JSON.parse(row.zone_ids || '[]');
  if (!supervisor && zoneIds.some(z => !zones.includes(z))) h.fail(409, 'У выбранного сотрудника нет доступа к зоне этого стола.');
}
// Visits handed back to the queue keep their calls; accepted calls become new again.
function releaseStatements(db, a, stamp, where, binds) {
  return [
    db.prepare(`UPDATE venue_calls SET status='sent',accepted_at=NULL,accepted_by=NULL,notified_at=? WHERE status='accepted' AND visit_id IN (SELECT id FROM venue_visits WHERE organization_id=? AND status='serving' AND ${where})`).bind(stamp, a.org, ...binds),
    db.prepare(`INSERT INTO venue_events (organization_id,visit_id,kind,actor_id,data_json,created_at) SELECT organization_id,id,'visit_released',?,json_object('from',waiter_id),? FROM venue_visits WHERE organization_id=? AND status='serving' AND ${where}`).bind(a.user, stamp, a.org, ...binds),
    db.prepare(`UPDATE venue_visits SET status='waiting',waiter_id=NULL,updated_at=?,last_activity_at=? WHERE organization_id=? AND status='serving' AND ${where}`).bind(stamp, stamp, a.org, ...binds),
  ];
}

async function visitsApi(request, env, h, a, route, method) {
  const db = env.DB;
  requireConfigured(h, a);
  const visit = await loadVisit(db, h, a, route[0]);
  const action = route[1];
  if (!action && method === 'GET') return h.json(await visitDetail(db, h, a, visit, guestsParam(request)));
  if (!action && method === 'PATCH') {
    requireOperate(h, a, visit);
    const data = await h.payload(request);
    const guests = data.guest_count === null ? null : data.guest_count;
    if (guests !== null && (!Number.isInteger(guests) || guests < 1 || guests > 50)) h.fail(400, 'Количество гостей: от 1 до 50.');
    const stamp = h.now();
    const result = await db.batch([
      db.prepare('UPDATE venue_visits SET guest_count=?,updated_at=? WHERE id=? AND closed_at IS NULL AND (waiter_id=? OR ?=1)').bind(guests, stamp, visit.id, a.user, a.supervise ? 1 : 0),
      eventIfChanged(db, a.org, visit.id, 'guest_count_set', a.user, {guest_count: guests}, stamp),
      bumpIfChanged(db, a.org, stamp),
    ]);
    if (!result[0].meta.changes) h.fail(409, 'Посещение уже завершено.');
    return h.json(await visitDetail(db, h, a, {...visit, guest_count: guests}, null));
  }
  if (method !== 'POST') h.fail(405, 'Метод не поддерживается.');
  if (action === 'claim') {
    await claimVisit(db, h, env, a, visit);
    return h.json(await visitDetail(db, h, a, await loadVisit(db, h, a, visit.id), null));
  }
  if (action === 'transfer') {
    requireOperate(h, a, visit);
    if (visit.status !== 'serving') h.fail(409, 'Передать можно только обслуживаемый стол.');
    const data = await h.payload(request);
    if (data.to === visit.waiter_id) h.fail(409, 'Стол уже закреплён за этим сотрудником.');
    await eligibleTarget(db, h, a, data.to, [visit.zone_id]);
    const stamp = h.now();
    const result = await db.batch([
      db.prepare(`UPDATE venue_visits SET waiter_id=?,updated_at=?,last_activity_at=? WHERE id=? AND status='serving' AND waiter_id=? AND ${openShiftSql}`).bind(data.to, stamp, stamp, visit.id, visit.waiter_id, a.org, data.to),
      eventIfChanged(db, a.org, visit.id, 'visit_transferred', a.user, {from: visit.waiter_id, to: data.to}, stamp),
      bumpIfChanged(db, a.org, stamp),
    ]);
    if (!result[0].meta.changes) h.fail(409, 'Стол изменился. Обновите данные.');
    await notify(env, db, a.org, {only: [data.to]}, {title: `Вам передан стол: ${visit.table_name}`, body: 'Откройте панель официанта.', tag: `visit-${visit.id}`, kind: 'visit'});
    return h.json(await visitDetail(db, h, a, await loadVisit(db, h, a, visit.id), null));
  }
  if (action === 'release') {
    requireOperate(h, a, visit);
    if (visit.status !== 'serving') h.fail(409, 'Стол уже в очереди.');
    const stamp = h.now();
    const result = await db.batch([...releaseStatements(db, a, stamp, 'id=? AND waiter_id=?', [visit.id, visit.waiter_id]), bumpIfChanged(db, a.org, stamp)]);
    if (!result[2].meta.changes) h.fail(409, 'Стол изменился. Обновите данные.');
    await notify(env, db, a.org, {zoneId: visit.zone_id}, {title: `Стол снова ждёт официанта: ${visit.table_name}`, body: 'Стол возвращён в очередь.', tag: `visit-${visit.id}`, kind: 'visit'});
    return h.json(await visitDetail(db, h, a, await loadVisit(db, h, a, visit.id), null));
  }
  if (action === 'close') {
    const data = await h.payload(request);
    const force = data.force === true;
    const stamp = h.now();
    if (visit.status === 'waiting') {
      // A scan nobody serves: dismissed as a false or abandoned visit.
      if (!coversZone(a, visit.zone_id)) h.fail(403, 'Этот стол находится не в вашей зоне.');
      const result = await db.batch([
        db.prepare(`UPDATE venue_visits SET status='abandoned',closed_at=?,closed_by=?,close_reason='dismissed',updated_at=? WHERE id=? AND status='waiting' AND NOT EXISTS(SELECT 1 FROM venue_order_items WHERE visit_id=? AND status='active')`).bind(stamp, a.user, stamp, visit.id, visit.id),
        db.prepare("UPDATE venue_calls SET status='cancelled',cancelled_at=?,cancel_reason='visit_dismissed' WHERE visit_id=? AND status IN ('sent','accepted') AND (SELECT closed_at FROM venue_visits WHERE id=?)=?").bind(stamp, visit.id, visit.id, stamp),
        db.prepare("INSERT INTO venue_events (organization_id,visit_id,kind,actor_id,data_json,created_at) SELECT ?,?,'visit_dismissed',?,'{}',? WHERE (SELECT closed_at FROM venue_visits WHERE id=?)=?").bind(a.org, visit.id, a.user, stamp, visit.id, stamp),
        db.prepare('UPDATE venue_state SET version=version+1,updated_at=? WHERE organization_id=? AND (SELECT closed_at FROM venue_visits WHERE id=?)=?').bind(stamp, a.org, visit.id, stamp),
      ]);
      if (!result[0].meta.changes) h.fail(409, 'Стол изменился. Обновите данные.');
      return h.json(await visitDetail(db, h, a, await loadVisit(db, h, a, visit.id), null));
    }
    if (visit.status !== 'serving') h.fail(409, 'Посещение уже завершено.');
    requireOperate(h, a, visit);
    const openCalls = "EXISTS(SELECT 1 FROM venue_calls c JOIN venue_call_types t ON t.id=c.call_type_id WHERE c.visit_id=venue_visits.id AND c.status IN ('sent','accepted') AND t.kind!='bill')";
    const guard = '(SELECT closed_at FROM venue_visits WHERE id=?)=?';
    const result = await db.batch([
      db.prepare(`UPDATE venue_visits SET status='closed',closed_at=?,closed_by=?,close_reason='served',updated_at=? WHERE id=? AND status='serving' AND waiter_id IS ? AND (?=1 OR NOT ${openCalls})`).bind(stamp, a.user, stamp, visit.id, visit.waiter_id, force ? 1 : 0),
      db.prepare(`UPDATE venue_calls SET status='done',done_at=?,done_by=? WHERE visit_id=? AND status IN ('sent','accepted') AND call_type_id IN (SELECT id FROM venue_call_types WHERE organization_id=? AND kind='bill') AND ${guard}`).bind(stamp, a.user, visit.id, a.org, visit.id, stamp),
      db.prepare(`UPDATE venue_calls SET status='cancelled',cancelled_at=?,cancel_reason='visit_closed' WHERE visit_id=? AND status IN ('sent','accepted') AND ${guard}`).bind(stamp, visit.id, visit.id, stamp),
      db.prepare(`INSERT INTO venue_events (organization_id,visit_id,kind,actor_id,data_json,created_at) SELECT ?,?,'visit_closed',?,json_object('force',?,'total_cents',(SELECT COALESCE(SUM(unit_price_cents*quantity),0) FROM venue_order_items WHERE visit_id=? AND status='active'),'guest_count',guest_count),? FROM venue_visits WHERE id=? AND closed_at=?`).bind(a.org, visit.id, a.user, force ? 1 : 0, visit.id, stamp, visit.id, stamp),
      db.prepare(`UPDATE venue_state SET version=version+1,updated_at=? WHERE organization_id=? AND ${guard}`).bind(stamp, a.org, visit.id, stamp),
    ]);
    if (!result[0].meta.changes) {
      const current = await loadVisit(db, h, a, visit.id);
      if (current.status === 'serving' && current.waiter_id === visit.waiter_id) throw new h.HttpError(409, 'Есть незавершённые вызовы. Завершите их или подтвердите закрытие.', {}, {code: 'open_calls'});
      h.fail(409, 'Стол изменился. Обновите данные.');
    }
    return h.json(await visitDetail(db, h, a, await loadVisit(db, h, a, visit.id), null));
  }
  if (action === 'items') {
    requireOperate(h, a, visit);
    if (visit.status !== 'serving') h.fail(409, 'Добавлять позиции можно только в обслуживаемый стол.');
    const data = await h.payload(request);
    const menuId = data.menu_id == null ? a.menuId : h.id(data.menu_id);
    if (!menuId) h.fail(400, 'К заведению не привязано меню. Владелец может выбрать его в настройках.');
    const quantity = data.quantity ?? 1;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) h.fail(400, 'Количество: от 1 до 99.');
    if (!Number.isInteger(data.category) || !Number.isInteger(data.item)) h.fail(400, 'Выберите позицию меню.');
    const menu = await db.prepare('SELECT id,published_json FROM menus WHERE id=? AND organization_id=? AND published_json IS NOT NULL').bind(menuId, a.org).first();
    if (!menu) h.fail(400, 'Меню не найдено или не опубликовано.');
    const item = JSON.parse(menu.published_json).categories?.[data.category]?.items?.[data.item];
    if (!item) h.fail(409, 'Меню изменилось. Откройте его заново.');
    if (typeof data.expect_title === 'string' && data.expect_title !== item.title) h.fail(409, 'Меню изменилось. Откройте его заново.');
    if (Number.isInteger(data.expect_price_cents) && data.expect_price_cents !== item.price_cents) h.fail(409, 'Цена позиции изменилась. Откройте меню заново.');
    if (!item.available) h.fail(409, 'Позиции нет в наличии.');
    if (item.price_cents > 1_000_000_000) h.fail(400, 'Цена позиции превышает допустимую.');
    lineTotal(item.price_cents, quantity);
    const stamp = h.now(), itemId = h.randomId();
    const result = await db.batch([
      db.prepare(`INSERT INTO venue_order_items (id,organization_id,visit_id,menu_id,item_ref,title,unit_price_cents,quantity,currency,status,created_by,created_at,updated_at)
        SELECT ?,?,?,?,?,?,?,?,'KGS','active',?,?,? WHERE EXISTS(SELECT 1 FROM venue_visits WHERE id=? AND organization_id=? AND status='serving' AND (waiter_id=? OR ?=1))
        AND (SELECT COUNT(*) FROM venue_order_items WHERE visit_id=?)<?`).bind(itemId, a.org, visit.id, menu.id, `${menu.id}:${data.category}:${data.item}`, item.title, item.price_cents, quantity, a.user, stamp, stamp, visit.id, a.org, a.user, a.supervise ? 1 : 0, visit.id, VENUE_LIMITS.items_per_visit),
      eventIfChanged(db, a.org, visit.id, 'item_added', a.user, {item_id: itemId, title: item.title, quantity, unit_price_cents: item.price_cents}, stamp),
      bumpIfChanged(db, a.org, stamp),
      db.prepare('UPDATE venue_visits SET last_activity_at=?,updated_at=? WHERE id=? AND closed_at IS NULL').bind(stamp, stamp, visit.id),
    ]);
    if (!result[0].meta.changes) h.fail(409, 'Посещение закрыто или стол передан другому сотруднику.');
    return h.json(await visitDetail(db, h, a, await loadVisit(db, h, a, visit.id), null), 201);
  }
  h.fail(404, 'Действие не найдено.');
}

async function itemsApi(request, env, h, a, route, method) {
  const db = env.DB;
  requireConfigured(h, a);
  const item = await db.prepare('SELECT * FROM venue_order_items WHERE id=? AND organization_id=?').bind(h.id(route[0]), a.org).first();
  if (!item) h.fail(404, 'Позиция не найдена.');
  const visit = await loadVisit(db, h, a, item.visit_id);
  requireOperate(h, a, visit);
  if (item.status !== 'active') h.fail(409, 'Позиция уже отменена.');
  const data = await h.payload(request);
  const stamp = h.now();
  const guard = `EXISTS(SELECT 1 FROM venue_visits WHERE id=? AND status='serving' AND (waiter_id=? OR ?=1))`;
  let statement, kind, details;
  if (!route[1] && method === 'PATCH') {
    if (!Number.isInteger(data.quantity) || data.quantity < 1 || data.quantity > 99) h.fail(400, 'Количество: от 1 до 99.');
    if (data.if_updated_at !== item.updated_at) h.fail(409, 'Позиция изменена на другом устройстве. Обновите счёт.');
    statement = db.prepare(`UPDATE venue_order_items SET quantity=?,updated_at=? WHERE id=? AND status='active' AND updated_at=? AND ${guard}`).bind(data.quantity, stamp, item.id, item.updated_at, visit.id, a.user, a.supervise ? 1 : 0);
    kind = 'item_quantity_changed'; details = {item_id: item.id, title: item.title, before: item.quantity, after: data.quantity, unit_price_cents: item.unit_price_cents};
  } else if (route[1] === 'void' && method === 'POST') {
    const reason = h.text(data.reason ?? '', 'Причина', 200);
    statement = db.prepare(`UPDATE venue_order_items SET status='void',voided_at=?,voided_by=?,void_reason=?,updated_at=? WHERE id=? AND status='active' AND ${guard}`).bind(stamp, a.user, reason, stamp, item.id, visit.id, a.user, a.supervise ? 1 : 0);
    kind = 'item_voided'; details = {item_id: item.id, title: item.title, quantity: item.quantity, unit_price_cents: item.unit_price_cents, reason};
  } else h.fail(405, 'Метод не поддерживается.');
  const result = await db.batch([statement, eventIfChanged(db, a.org, visit.id, kind, a.user, details, stamp), bumpIfChanged(db, a.org, stamp), db.prepare('UPDATE venue_visits SET last_activity_at=? WHERE id=? AND closed_at IS NULL').bind(stamp, visit.id)]);
  if (!result[0].meta.changes) h.fail(409, 'Счёт изменился или посещение закрыто. Обновите данные.');
  return h.json(await visitDetail(db, h, a, await loadVisit(db, h, a, visit.id), null));
}

async function callsApi(request, env, h, a, route, method) {
  const db = env.DB;
  requireConfigured(h, a);
  if (method !== 'POST' || !['accept', 'done'].includes(route[1])) h.fail(404, 'Действие не найдено.');
  const call = await db.prepare(`SELECT c.*,ct.name AS type_name FROM venue_calls c JOIN venue_call_types ct ON ct.id=c.call_type_id WHERE c.id=? AND c.organization_id=?`).bind(h.id(route[0]), a.org).first();
  if (!call) h.fail(404, 'Вызов не найден.');
  const visit = await loadVisit(db, h, a, call.visit_id);
  if (visit.closed_at) h.fail(409, 'Посещение уже завершено.');
  if (!['sent', 'accepted'].includes(call.status)) h.fail(409, call.status === 'done' ? 'Вызов уже выполнен.' : 'Вызов отменён.');
  if (route[1] === 'accept' && call.status !== 'sent') h.fail(409, 'Вызов уже принят.');
  // An unserved table is claimed by whoever answers its first call.
  if (visit.status === 'waiting') await claimVisit(db, h, env, a, visit);
  else requireOperate(h, a, visit);
  const stamp = h.now();
  const owner = `((SELECT waiter_id FROM venue_visits WHERE id=?)=? OR ?=1)`;
  const statement = route[1] === 'accept'
    ? db.prepare(`UPDATE venue_calls SET status='accepted',accepted_at=?,accepted_by=? WHERE id=? AND status='sent' AND ${owner}`).bind(stamp, a.user, call.id, visit.id, a.user, a.supervise ? 1 : 0)
    : db.prepare(`UPDATE venue_calls SET status='done',done_at=?,done_by=?,accepted_at=COALESCE(accepted_at,?),accepted_by=COALESCE(accepted_by,?) WHERE id=? AND status IN ('sent','accepted') AND ${owner}`).bind(stamp, a.user, stamp, a.user, call.id, visit.id, a.user, a.supervise ? 1 : 0);
  const result = await db.batch([
    statement,
    eventIfChanged(db, a.org, visit.id, route[1] === 'accept' ? 'call_accepted' : 'call_done', a.user, {call_id: call.id, type: call.type_name}, stamp),
    bumpIfChanged(db, a.org, stamp),
    db.prepare('UPDATE venue_visits SET last_activity_at=? WHERE id=? AND closed_at IS NULL').bind(stamp, visit.id),
  ]);
  if (!result[0].meta.changes) h.fail(409, 'Вызов уже обработан другим сотрудником.');
  return h.json(await visitDetail(db, h, a, await loadVisit(db, h, a, visit.id), null));
}

async function shiftApi(request, env, h, a, route, method) {
  const db = env.DB;
  if (method !== 'POST' || !['start', 'end'].includes(route[0])) h.fail(404, 'Действие не найдено.');
  requireConfigured(h, a);
  const stamp = h.now();
  if (route[0] === 'start') {
    if (a.role === 'waiter' && !a.zones.length) h.fail(409, 'Владелец ещё не назначил вам зону.');
    await db.batch([
      db.prepare('INSERT INTO venue_shifts (id,organization_id,user_id,started_at) VALUES (?,?,?,?) ON CONFLICT DO NOTHING').bind(h.randomId(), a.org, a.user, stamp),
      eventIfChanged(db, a.org, null, 'shift_started', a.user, {}, stamp),
      bumpIfChanged(db, a.org, stamp),
    ]);
    return h.json({on_shift: true});
  }
  const data = await h.payload(request);
  const mine = rows(await db.prepare("SELECT id,zone_id FROM venue_visits WHERE organization_id=? AND waiter_id=? AND status='serving'").bind(a.org, a.user).all());
  const statements = [];
  if (mine.length) {
    if (data.mode === 'transfer') {
      if (data.to === a.user) h.fail(400, 'Выберите другого сотрудника.');
      await eligibleTarget(db, h, a, data.to, [...new Set(mine.map(v => v.zone_id))]);
      statements.push(
        db.prepare(`INSERT INTO venue_events (organization_id,visit_id,kind,actor_id,data_json,created_at) SELECT organization_id,id,'visit_transferred',?,json_object('from',?,'to',?,'reason','shift_end'),? FROM venue_visits WHERE organization_id=? AND waiter_id=? AND status='serving' AND id IN (SELECT value FROM json_each(?)) AND ${openShiftSql}`).bind(a.user, a.user, data.to, stamp, a.org, a.user, JSON.stringify(mine.map(v => v.id)), a.org, data.to),
        db.prepare(`UPDATE venue_visits SET waiter_id=?,updated_at=? WHERE organization_id=? AND waiter_id=? AND status='serving' AND id IN (SELECT value FROM json_each(?)) AND ${openShiftSql}`).bind(data.to, stamp, a.org, a.user, JSON.stringify(mine.map(v => v.id)), a.org, data.to),
      );
    } else if (data.mode === 'release') {
      statements.push(...releaseStatements(db, a, stamp, 'waiter_id=?', [a.user]));
    } else throw new h.HttpError(409, `У вас ${mine.length} активных столов. Передайте их другому сотруднику или верните в очередь.`, {}, {code: 'active_visits', count: mine.length});
  }
  // The shift ends only if no table is still held at commit time: a claim that
  // lands between the check above and this batch makes the end fail instead.
  statements.push(
    db.prepare("UPDATE venue_shifts SET ended_at=?,end_reason='manual' WHERE organization_id=? AND user_id=? AND ended_at IS NULL AND NOT EXISTS(SELECT 1 FROM venue_visits WHERE organization_id=? AND waiter_id=? AND status='serving')").bind(stamp, a.org, a.user, a.org, a.user),
    eventIfChanged(db, a.org, null, 'shift_ended', a.user, {mode: ['transfer', 'release'].includes(data.mode) ? data.mode : null, to: typeof data.to === 'string' && data.to.length <= 256 ? data.to : null, visits: mine.length}, stamp),
    bump(db, a.org, stamp),
  );
  const ended = await db.batch(statements);
  if (!ended[statements.length - 3].meta.changes && await shiftOpen(db, a.org, a.user)) throw new h.HttpError(409, 'Пока вы завершали смену, за вами закрепили стол. Передайте его или верните в очередь.', {}, {code: 'active_visits', count: 1});
  if (mine.length && data.mode === 'transfer') await notify(env, db, a.org, {only: [data.to]}, {title: `Вам переданы столы: ${mine.length}`, body: 'Коллега завершил смену.', tag: 'transfer', kind: 'visit'});
  if (mine.length && data.mode === 'release') for (const zone of new Set(mine.map(v => v.zone_id))) await notify(env, db, a.org, {zoneId: zone}, {title: 'Столы вернулись в очередь', body: 'Коллега завершил смену.', tag: `zone-${zone}`, kind: 'visit'});
  return h.json({on_shift: false, moved: mine.length});
}

async function staffMenu(request, env, h, a) {
  requireConfigured(h, a);
  const menuId = new URL(request.url).searchParams.get('menu');
  const target = menuId ? h.id(menuId) : a.menuId;
  if (!target) return h.json({menu: null});
  const row = await env.DB.prepare('SELECT id,published_json FROM menus WHERE id=? AND organization_id=? AND published_json IS NOT NULL').bind(target, a.org).first();
  if (!row) return h.json({menu: null});
  const content = JSON.parse(row.published_json);
  return h.json({menu: {id: row.id, title: content.title, categories: content.categories.map(c => ({title: c.title, items: c.items.map(i => ({title: i.title, description: i.description, price_cents: i.price_cents, available: i.available}))}))}});
}

async function pushApi(request, env, h, a, route, method) {
  const db = env.DB;
  if (method !== 'POST') h.fail(405, 'Метод не поддерживается.');
  const data = await h.payload(request);
  if (route[0] === 'subscribe') {
    if (!vapidConfig(env)) h.fail(503, 'Push-уведомления пока не настроены на сервере.');
    const sub = validSubscription(data.subscription);
    if (!sub) h.fail(400, 'Некорректная подписка браузера.');
    const count = await db.prepare('SELECT COUNT(*) AS n FROM venue_push_subscriptions WHERE organization_id=? AND user_id=?').bind(a.org, a.user).first();
    if (count.n >= 10) await db.prepare('DELETE FROM venue_push_subscriptions WHERE id IN (SELECT id FROM venue_push_subscriptions WHERE organization_id=? AND user_id=? ORDER BY created_at LIMIT 1)').bind(a.org, a.user).run();
    await db.prepare('INSERT INTO venue_push_subscriptions (id,organization_id,user_id,endpoint,p256dh,auth,created_at,failures) VALUES (?,?,?,?,?,?,?,0) ON CONFLICT(organization_id,endpoint) DO UPDATE SET user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth,failures=0 WHERE venue_push_subscriptions.user_id=excluded.user_id OR venue_push_subscriptions.p256dh=excluded.p256dh').bind(h.randomId(), a.org, a.user, sub.endpoint, sub.p256dh, sub.auth, h.now()).run();
    return h.json({subscribed: true}, 201);
  }
  if (route[0] === 'unsubscribe') {
    if (typeof data.endpoint !== 'string' || data.endpoint.length > 1024) h.fail(400, 'Некорректная подписка.');
    await db.prepare('DELETE FROM venue_push_subscriptions WHERE organization_id=? AND user_id=? AND endpoint=?').bind(a.org, a.user, data.endpoint).run();
    return h.json({subscribed: false});
  }
  if (route[0] === 'test') {
    const result = await notify(env, db, a.org, {only: [a.user]}, {title: 'DEO TAP: проверка уведомлений', body: 'Если вы видите это сообщение, push-уведомления работают на этом устройстве.', tag: 'test', kind: 'test'});
    return h.json(result);
  }
  h.fail(404, 'Действие не найдено.');
}

/* ------------------------------------------------------------- management */

function guestUrl(h, request, env, token) { return `${h.publicBase(request, env)}/g/${token}`; }
async function setup(request, env, h, a) {
  const db = env.DB;
  await ensureState(db, h, a);
  const result = await db.batch([
    db.prepare('SELECT id,name,position,active,created_at FROM venue_zones WHERE organization_id=? ORDER BY position,id').bind(a.org),
    db.prepare(`SELECT t.id,t.zone_id,t.name,t.position,t.active,t.public_token,t.created_at,(SELECT status FROM venue_visits v WHERE v.table_id=t.id AND v.closed_at IS NULL) AS visit_status FROM venue_tables t WHERE t.organization_id=? ORDER BY t.position,t.id`).bind(a.org),
    db.prepare('SELECT id,kind,name,icon,position,active FROM venue_call_types WHERE organization_id=? ORDER BY position,id').bind(a.org),
    db.prepare(`SELECT st.user_id,st.role,st.status,st.display_name,st.created_at,u.email,(SELECT json_group_array(zone_id) FROM venue_staff_zones z WHERE z.organization_id=st.organization_id AND z.user_id=st.user_id) AS zone_ids,
      EXISTS(SELECT 1 FROM venue_shifts sh WHERE sh.organization_id=st.organization_id AND sh.user_id=st.user_id AND sh.ended_at IS NULL) AS on_shift FROM venue_staff st JOIN users u ON u.id=st.user_id WHERE st.organization_id=? ORDER BY st.created_at`).bind(a.org),
    db.prepare("SELECT id,role,display_name,zone_ids_json,status,created_at,expires_at,accepted_at FROM venue_invitations WHERE organization_id=? AND (status='pending' OR created_at>?) ORDER BY created_at DESC LIMIT 100").bind(a.org, iso(Date.now() - 30 * 86400000)),
    db.prepare("SELECT id,json_extract(published_json,'$.title') AS title,COALESCE(json_extract(published_json,'$.kind'),'menu') AS kind FROM menus WHERE organization_id=? AND published_json IS NOT NULL ORDER BY created_at").bind(a.org),
    db.prepare('SELECT menu_id,settings_json FROM venue_state WHERE organization_id=?').bind(a.org),
  ]);
  const [zones, tables, callTypes, staff, invitations, menus, state] = result.map(rows);
  const nowMs = Date.now();
  let stored = {};
  try { stored = JSON.parse(state[0]?.settings_json || '{}'); } catch { stored = {}; }
  return h.json({
    organization: {id: a.org, name: a.name}, role: a.role,
    zones: zones.map(z => ({...z, active: !!z.active})),
    tables: tables.map(t => ({id: t.id, zone_id: t.zone_id, name: t.name, position: t.position, active: !!t.active, guest_url: guestUrl(h, request, env, t.public_token), visit_status: t.visit_status ?? null, created_at: t.created_at})),
    call_types: callTypes.map(c => ({...c, active: !!c.active})),
    staff: staff.map(s => ({user_id: s.user_id, role: s.role, status: s.status, display_name: s.display_name, email: s.email, zone_ids: JSON.parse(s.zone_ids || '[]'), on_shift: !!s.on_shift, created_at: s.created_at})),
    invitations: invitations.map(i => ({id: i.id, role: i.role, display_name: i.display_name, zone_ids: JSON.parse(i.zone_ids_json), status: i.status === 'pending' && Date.parse(i.expires_at) <= nowMs ? 'expired' : i.status, created_at: i.created_at, expires_at: i.expires_at, accepted_at: i.accepted_at})),
    menus, menu_id: state[0]?.menu_id ?? null, settings: venueSettings(stored), setting_bounds: VENUE_SETTING_BOUNDS, icons: CALL_ICONS,
    push: {configured: !!vapidConfig(env)},
  });
}
function flag(h, value, field) { if (typeof value !== 'boolean') h.fail(400, `${field}: укажите да или нет.`); return value ? 1 : 0; }
function position(h, value) { if (!Number.isInteger(value) || value < 0 || value > 10000) h.fail(400, 'Порядок: целое число от 0 до 10000.'); return value; }
async function zoneOf(db, h, a, zoneId) {
  const zone = await db.prepare('SELECT * FROM venue_zones WHERE id=? AND organization_id=?').bind(h.id(zoneId), a.org).first();
  if (!zone) h.fail(400, 'Зона не найдена.');
  return zone;
}
function newToken(h) { return h.randomCode(24); }

async function manageApi(request, env, h, a, route, method) {
  const db = env.DB;
  requireManage(h, a);
  await ensureState(db, h, a);
  const stamp = h.now(), kind = route[0];
  const done = async () => setup(request, env, h, {...a, configured: true});
  if (kind === 'zones') {
    const data = await h.payload(request);
    if (route.length === 1 && method === 'POST') {
      const count = await db.prepare('SELECT COUNT(*) AS n FROM venue_zones WHERE organization_id=?').bind(a.org).first();
      if (count.n >= VENUE_LIMITS.zones) h.fail(409, `Допускается до ${VENUE_LIMITS.zones} зон.`);
      const zoneId = h.randomId();
      await db.batch([
        db.prepare('INSERT INTO venue_zones (id,organization_id,name,position,active,created_at,updated_at) VALUES (?,?,?,?,1,?,?)').bind(zoneId, a.org, h.text(data.name, 'Название зоны', 80, true), count.n, stamp, stamp),
        event(db, a.org, null, 'zone_created', a.user, {zone_id: zoneId}), bump(db, a.org, stamp),
      ]);
      return done();
    }
    if (route.length === 2 && method === 'PATCH') {
      const zone = await zoneOf(db, h, a, route[1]);
      const next = {name: data.name === undefined ? zone.name : h.text(data.name, 'Название зоны', 80, true), position: data.position === undefined ? zone.position : position(h, data.position), active: data.active === undefined ? zone.active : flag(h, data.active, 'Активность')};
      if (!next.active && zone.active) {
        const open = await db.prepare('SELECT COUNT(*) AS n FROM venue_visits WHERE zone_id=? AND closed_at IS NULL').bind(zone.id).first();
        if (open.n) h.fail(409, 'В зоне есть незавершённые посещения. Завершите их перед отключением зоны.');
      }
      await db.batch([db.prepare('UPDATE venue_zones SET name=?,position=?,active=?,updated_at=? WHERE id=?').bind(next.name, next.position, next.active, stamp, zone.id), event(db, a.org, null, 'zone_updated', a.user, {zone_id: zone.id, ...next}), bump(db, a.org, stamp)]);
      return done();
    }
  }
  if (kind === 'tables') {
    if (route.length === 1 && method === 'POST') {
      const data = await h.payload(request);
      const zone = await zoneOf(db, h, a, data.zone_id);
      const count = await db.prepare('SELECT COUNT(*) AS n FROM venue_tables WHERE organization_id=?').bind(a.org).first();
      const names = data.names ?? [data.name];
      if (!Array.isArray(names) || !names.length || names.length > 48) h.fail(400, 'Передайте от 1 до 48 названий столов за раз.');
      if (count.n + names.length > VENUE_LIMITS.tables) h.fail(409, `Допускается до ${VENUE_LIMITS.tables} столов.`);
      const statements = names.map((name, index) => db.prepare('INSERT INTO venue_tables (id,organization_id,zone_id,name,position,active,public_token,created_at,updated_at) VALUES (?,?,?,?,?,1,?,?,?)').bind(h.randomId(), a.org, zone.id, h.text(name, 'Название стола', 60, true), count.n + index, newToken(h), stamp, stamp));
      await db.batch([...statements, event(db, a.org, null, 'tables_created', a.user, {zone_id: zone.id, count: names.length}), bump(db, a.org, stamp)]);
      return done();
    }
    const table = route[1] ? await db.prepare('SELECT * FROM venue_tables WHERE id=? AND organization_id=?').bind(h.id(route[1]), a.org).first() : null;
    if (route[1] && !table) h.fail(404, 'Стол не найден.');
    if (route.length === 2 && method === 'PATCH') {
      const data = await h.payload(request);
      const next = {name: data.name === undefined ? table.name : h.text(data.name, 'Название стола', 60, true), position: data.position === undefined ? table.position : position(h, data.position), active: data.active === undefined ? table.active : flag(h, data.active, 'Активность'), zone_id: data.zone_id === undefined ? table.zone_id : (await zoneOf(db, h, a, data.zone_id)).id};
      if (!next.active && table.active) {
        const open = await db.prepare('SELECT 1 AS open FROM venue_visits WHERE table_id=? AND closed_at IS NULL').bind(table.id).first();
        if (open) h.fail(409, 'За столом идёт обслуживание. Завершите его перед отключением.');
      }
      await db.batch([db.prepare('UPDATE venue_tables SET name=?,position=?,active=?,zone_id=?,updated_at=? WHERE id=?').bind(next.name, next.position, next.active, next.zone_id, stamp, table.id), event(db, a.org, null, 'table_updated', a.user, {table_id: table.id, ...next}), bump(db, a.org, stamp)]);
      return done();
    }
    if (route.length === 3 && route[2] === 'rotate' && method === 'POST') {
      await db.batch([db.prepare('UPDATE venue_tables SET public_token=?,updated_at=? WHERE id=?').bind(newToken(h), stamp, table.id), event(db, a.org, null, 'table_link_rotated', a.user, {table_id: table.id}), bump(db, a.org, stamp)]);
      return done();
    }
    if (route.length === 3 && route[2] === 'qr' && method === 'GET') return h.qrResponse(guestUrl(h, request, env, table.public_token), `deo-tap-table-${table.id}`);
  }
  if (kind === 'call-types') {
    const data = await h.payload(request);
    const icon = value => { if (!CALL_ICONS.includes(value)) h.fail(400, 'Выберите иконку из списка.'); return value; };
    if (route.length === 1 && method === 'POST') {
      const count = await db.prepare('SELECT COUNT(*) AS n FROM venue_call_types WHERE organization_id=?').bind(a.org).first();
      if (count.n >= VENUE_LIMITS.call_types) h.fail(409, `Допускается до ${VENUE_LIMITS.call_types} типов обращений.`);
      await db.batch([db.prepare("INSERT INTO venue_call_types (id,organization_id,kind,name,icon,position,active,created_at,updated_at) VALUES (?,?,'custom',?,?,?,1,?,?)").bind(h.randomId(), a.org, h.text(data.name, 'Название обращения', 60, true), icon(data.icon ?? 'bell'), count.n, stamp, stamp), bump(db, a.org, stamp)]);
      return done();
    }
    if (route.length === 2 && method === 'PATCH') {
      const type = await db.prepare('SELECT * FROM venue_call_types WHERE id=? AND organization_id=?').bind(h.id(route[1]), a.org).first();
      if (!type) h.fail(404, 'Тип обращения не найден.');
      const next = {name: data.name === undefined ? type.name : h.text(data.name, 'Название обращения', 60, true), icon: data.icon === undefined ? type.icon : icon(data.icon), position: data.position === undefined ? type.position : position(h, data.position), active: data.active === undefined ? type.active : flag(h, data.active, 'Активность')};
      await db.batch([db.prepare('UPDATE venue_call_types SET name=?,icon=?,position=?,active=?,updated_at=? WHERE id=?').bind(next.name, next.icon, next.position, next.active, stamp, type.id), event(db, a.org, null, 'call_type_updated', a.user, {call_type_id: type.id, ...next}), bump(db, a.org, stamp)]);
      return done();
    }
  }
  if (kind === 'settings' && route.length === 1 && method === 'PATCH') {
    const data = await h.payload(request);
    let menuId = a.menuId;
    if (data.menu_id !== undefined) {
      menuId = data.menu_id === null ? null : h.id(data.menu_id);
      if (menuId && !await db.prepare('SELECT 1 AS ok FROM menus WHERE id=? AND organization_id=? AND published_json IS NOT NULL').bind(menuId, a.org).first()) h.fail(400, 'Выберите опубликованное меню своей организации.');
    }
    const settings = {...a.rawSettings};
    for (const [key, [min, max]] of Object.entries(VENUE_SETTING_BOUNDS)) {
      if (data[key] === undefined) continue;
      if (!Number.isInteger(data[key]) || data[key] < min || data[key] > max) h.fail(400, `Значение ${key}: от ${min} до ${max}.`);
      settings[key] = data[key];
    }
    await db.batch([db.prepare('UPDATE venue_state SET menu_id=?,settings_json=?,updated_at=? WHERE organization_id=?').bind(menuId, JSON.stringify(settings), stamp, a.org), event(db, a.org, null, 'settings_updated', a.user, {menu_id: menuId, settings}), bump(db, a.org, stamp)]);
    return done();
  }
  if (kind === 'invitations') {
    if (route.length === 1 && method === 'POST') {
      const data = await h.payload(request);
      if (!['waiter', 'manager'].includes(data.role)) h.fail(400, 'Выберите роль: официант или менеджер.');
      if (data.role === 'manager' && a.role !== 'owner') h.fail(403, 'Менеджера может пригласить только владелец.');
      const zoneIds = data.zone_ids ?? [];
      if (!Array.isArray(zoneIds) || zoneIds.length > VENUE_LIMITS.zones) h.fail(400, 'Выберите зоны.');
      const valid = rows(await db.prepare('SELECT id FROM venue_zones WHERE organization_id=?').bind(a.org).all()).map(z => z.id);
      const zones = [...new Set(zoneIds.map(z => h.id(z)))];
      if (zones.some(z => !valid.includes(z))) h.fail(400, 'Зона не найдена.');
      const pending = await db.prepare("SELECT COUNT(*) AS n FROM venue_invitations WHERE organization_id=? AND status='pending' AND expires_at>?").bind(a.org, stamp).first();
      if (pending.n >= 50) h.fail(409, 'Слишком много активных приглашений. Отзовите неиспользованные.');
      const raw = h.randomCode(32), inviteId = h.randomId(), expires = iso(Date.now() + VENUE_LIMITS.invite_days * 86400000);
      await db.batch([
        db.prepare("INSERT INTO venue_invitations (id,organization_id,token_hash,role,display_name,zone_ids_json,status,created_by,created_at,expires_at) VALUES (?,?,?,?,?,?,'pending',?,?,?)").bind(inviteId, a.org, await sha256(`invite:${raw}`), data.role, h.text(data.display_name ?? '', 'Имя', 80), JSON.stringify(zones), a.user, stamp, expires),
        event(db, a.org, null, 'invitation_created', a.user, {invitation_id: inviteId, role: data.role}),
      ]);
      // The raw secret is returned exactly once; only its hash is stored.
      return h.json({id: inviteId, url: `${h.publicBase(request, env)}/invite/${raw}`, expires_at: expires}, 201);
    }
    if (route.length === 3 && route[2] === 'revoke' && method === 'POST') {
      const result = await db.batch([
        db.prepare("UPDATE venue_invitations SET status='revoked' WHERE id=? AND organization_id=? AND status='pending'").bind(h.id(route[1]), a.org),
        eventIfChanged(db, a.org, null, 'invitation_revoked', a.user, {invitation_id: Number(route[1])}, stamp),
      ]);
      if (!result[0].meta.changes) h.fail(409, 'Приглашение уже использовано или отозвано.');
      return done();
    }
  }
  if (kind === 'staff' && route.length === 2 && method === 'PATCH') {
    const target = route[1];
    const staff = await db.prepare('SELECT * FROM venue_staff WHERE organization_id=? AND user_id=?').bind(a.org, target).first();
    if (!staff) h.fail(404, 'Сотрудник не найден.');
    const data = await h.payload(request);
    if (staff.role === 'manager' && a.role !== 'owner') h.fail(403, 'Менеджеров изменяет только владелец.');
    if (data.if_updated_at !== undefined && data.if_updated_at !== staff.updated_at) h.fail(409, 'Данные сотрудника изменились. Обновите страницу.');
    const role = data.role ?? staff.role, status = data.status ?? staff.status;
    if (!['waiter', 'manager'].includes(role) || !['active', 'disabled'].includes(status)) h.fail(400, 'Некорректная роль или статус.');
    if ((role === 'manager' || staff.role === 'manager') && role !== staff.role && a.role !== 'owner') h.fail(403, 'Роль менеджера меняет только владелец.');
    // Optimistic lock: the UPDATE only wins against the row we read; every
    // follow-up statement is guarded by "this request's stamp is on the row".
    const won = '(SELECT updated_at FROM venue_staff WHERE organization_id=? AND user_id=?)=?', wb = [a.org, target, stamp];
    const statements = [db.prepare('UPDATE venue_staff SET role=?,status=?,display_name=?,updated_at=? WHERE organization_id=? AND user_id=? AND updated_at=? AND role=? AND status=?').bind(role, status, data.display_name === undefined ? staff.display_name : h.text(data.display_name, 'Имя', 80), stamp, a.org, target, staff.updated_at, staff.role, staff.status)];
    if (data.zone_ids !== undefined) {
      if (!Array.isArray(data.zone_ids)) h.fail(400, 'Выберите зоны.');
      const valid = rows(await db.prepare('SELECT id FROM venue_zones WHERE organization_id=?').bind(a.org).all()).map(z => z.id);
      const zones = [...new Set(data.zone_ids.map(z => h.id(z)))];
      if (zones.some(z => !valid.includes(z))) h.fail(400, 'Зона не найдена.');
      statements.push(db.prepare(`DELETE FROM venue_staff_zones WHERE organization_id=? AND user_id=? AND ${won}`).bind(a.org, target, ...wb));
      statements.push(db.prepare(`INSERT INTO venue_staff_zones (organization_id,user_id,zone_id) SELECT ?,?,value FROM json_each(?) WHERE ${won}`).bind(a.org, target, JSON.stringify(zones), ...wb));
    }
    if (status === 'disabled' && staff.status !== 'disabled') {
      // Disabling revokes new operations at once and hands active tables back to the queue.
      statements.push(...releaseStatements(db, a, stamp, `waiter_id=? AND ${won}`, [target, ...wb]),
        db.prepare(`UPDATE venue_shifts SET ended_at=?,end_reason='disabled' WHERE organization_id=? AND user_id=? AND ended_at IS NULL AND ${won}`).bind(stamp, a.org, target, ...wb),
        db.prepare(`DELETE FROM venue_push_subscriptions WHERE organization_id=? AND user_id=? AND ${won}`).bind(a.org, target, ...wb));
    }
    statements.push(
      db.prepare(`INSERT INTO venue_events (organization_id,visit_id,kind,actor_id,data_json,created_at) SELECT ?,NULL,'staff_updated',?,?,? WHERE ${won}`).bind(a.org, a.user, JSON.stringify({user_id: target, role, status, zone_ids: data.zone_ids}), stamp, ...wb),
      db.prepare(`UPDATE venue_state SET version=version+1,updated_at=? WHERE organization_id=? AND ${won}`).bind(stamp, a.org, ...wb));
    const result = await db.batch(statements);
    if (!result[0].meta.changes) h.fail(409, 'Данные сотрудника изменились. Обновите страницу.');
    return done();
  }
  h.fail(404, 'Маршрут не найден.');
}

/* ---------------------------------------------------- history & analytics */

async function historyApi(request, env, h, a) {
  requireSupervise(h, a);
  requireConfigured(h, a);
  const params = new URL(request.url).searchParams;
  const offset = Number(params.get('offset') || 0);
  if (!Number.isSafeInteger(offset) || offset < 0) h.fail(400, 'Некорректная страница.');
  const list = rows(await env.DB.prepare(`SELECT v.id,v.status,v.opened_at,v.claimed_at,v.closed_at,v.close_reason,v.guest_count,t.name AS table_name,z.name AS zone_name,${nameSql('st', 'u')} AS waiter_name,
      (SELECT COALESCE(SUM(i.unit_price_cents*i.quantity),0) FROM venue_order_items i WHERE i.visit_id=v.id AND i.status='active') AS total_cents,
      (SELECT COUNT(*) FROM venue_calls c WHERE c.visit_id=v.id) AS calls_count
    FROM venue_visits v JOIN venue_tables t ON t.id=v.table_id JOIN venue_zones z ON z.id=v.zone_id LEFT JOIN users u ON u.id=v.waiter_id LEFT JOIN venue_staff st ON st.organization_id=v.organization_id AND st.user_id=v.waiter_id
    WHERE v.organization_id=? AND v.closed_at IS NOT NULL AND (?='all' OR v.status=?) ORDER BY v.closed_at DESC,v.id DESC LIMIT ? OFFSET ?`).bind(a.org, params.get('status') === 'abandoned' ? 'abandoned' : params.get('status') === 'all' ? 'all' : 'closed', params.get('status') === 'abandoned' ? 'abandoned' : 'closed', VENUE_LIMITS.history_page + 1, offset).all());
  return h.json({results: list.slice(0, VENUE_LIMITS.history_page), has_more: list.length > VENUE_LIMITS.history_page});
}
const dayKey = (value, timeZone) => new Intl.DateTimeFormat('en-CA', {timeZone, year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date(value));
function stats(values) {
  if (!values.length) return {count: 0, avg_sec: null, median_sec: null, p90_sec: null};
  const sorted = [...values].sort((x, y) => x - y), pick = q => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
  return {count: values.length, avg_sec: Math.round(values.reduce((s, v) => s + v, 0) / values.length), median_sec: Math.round(pick(0.5)), p90_sec: Math.round(pick(0.9))};
}
async function analyticsApi(request, env, h, a) {
  requireSupervise(h, a);
  requireConfigured(h, a);
  const days = Number(new URL(request.url).searchParams.get('days') || 7);
  if (![1, 7, 30].includes(days)) h.fail(400, 'Период: 1, 7 или 30 дней.');
  const since = iso(Date.now() - days * 86400000), db = env.DB, tz = a.settings.timezone;
  const result = await db.batch([
    db.prepare(`SELECT v.id,v.status,v.zone_id,v.waiter_id,v.opened_at,v.claimed_at,v.closed_at,v.close_reason,z.name AS zone_name,${nameSql('st', 'u')} AS waiter_name,
        (SELECT COALESCE(SUM(i.unit_price_cents*i.quantity),0) FROM venue_order_items i WHERE i.visit_id=v.id AND i.status='active') AS total_cents
      FROM venue_visits v JOIN venue_zones z ON z.id=v.zone_id LEFT JOIN users u ON u.id=v.waiter_id LEFT JOIN venue_staff st ON st.organization_id=v.organization_id AND st.user_id=v.waiter_id
      WHERE v.organization_id=? AND v.opened_at>=? LIMIT 20000`).bind(a.org, since),
    db.prepare(`SELECT c.status,c.created_at,c.accepted_at,c.done_at,c.escalated_at,ct.kind,ct.name FROM venue_calls c JOIN venue_call_types ct ON ct.id=c.call_type_id WHERE c.organization_id=? AND c.created_at>=? LIMIT 50000`).bind(a.org, since),
  ]);
  const [visits, calls] = result.map(rows);
  const sec = (from, to) => (Date.parse(to) - Date.parse(from)) / 1000;
  const served = visits.filter(v => v.status === 'closed');
  const byDay = new Map();
  for (const v of served) { const key = dayKey(v.closed_at, tz); byDay.set(key, (byDay.get(key) || 0) + 1); }
  const group = (list, key, name) => {
    const map = new Map();
    for (const v of list) { if (v[key] == null) continue; const entry = map.get(v[key]) || {id: v[key], name: v[name], visits: 0, total_cents: 0}; entry.visits++; entry.total_cents += v.total_cents; map.set(v[key], entry); }
    return [...map.values()].sort((x, y) => y.visits - x.visits);
  };
  const counted = calls.filter(c => c.status !== 'cancelled');
  const kinds = new Map();
  for (const c of calls) { const entry = kinds.get(c.name) || {name: c.name, kind: c.kind, total: 0, cancelled: 0}; entry.total++; if (c.status === 'cancelled') entry.cancelled++; kinds.set(c.name, entry); }
  return h.json({
    period: {days, since, until: h.now(), timezone: tz},
    definitions: {
      visits_served: 'Посещения, закрытые сотрудником после обслуживания (статус «завершено»), по времени открытия в периоде.',
      visits_abandoned: 'Ложные или заброшенные сканирования: сняты по таймауту или сотрудником без обслуживания.',
      claim_time: 'От открытия посещения (сканирование QR/NFC) до закрепления официанта.',
      accept_time: 'От отправки вызова до принятия сотрудником. Отменённые вызовы не учитываются.',
      done_time: 'От отправки вызова до отметки «выполнено». Отменённые вызовы не учитываются.',
      bill_total: 'Сумма действующих позиций счетов обслуженных посещений. Это не подтверждённая оплата.',
    },
    visits: {opened: visits.length, served: served.length, abandoned: visits.filter(v => v.status === 'abandoned').length, open_now: visits.filter(v => !v.closed_at).length},
    claim_time: stats(visits.filter(v => v.claimed_at).map(v => sec(v.opened_at, v.claimed_at))),
    calls: {total: calls.length, cancelled: calls.length - counted.length, escalated: counted.filter(c => c.escalated_at).length, by_type: [...kinds.values()]},
    accept_time: stats(counted.filter(c => c.accepted_at).map(c => sec(c.created_at, c.accepted_at))),
    done_time: stats(counted.filter(c => c.done_at).map(c => sec(c.created_at, c.done_at))),
    bill_total_cents: served.reduce((s, v) => s + v.total_cents, 0),
    served_by_day: [...byDay.entries()].sort().map(([day, count]) => ({day, count})),
    by_waiter: group(served, 'waiter_id', 'waiter_name'),
    by_zone: group(served, 'zone_id', 'zone_name'),
  });
}

/* ------------------------------------------------------------- invitations */

async function invitationsApi(request, env, h, user, route, method) {
  const db = env.DB;
  if (route[0] === 'accept' && method === 'POST') {
    const data = await h.payload(request);
    if (typeof data.token !== 'string' || !/^[A-Za-z0-9_-]{40,64}$/.test(data.token)) h.fail(400, 'Ссылка приглашения повреждена.');
    const invite = await db.prepare('SELECT i.*,o.name AS org_name FROM venue_invitations i JOIN organizations o ON o.id=i.organization_id WHERE i.token_hash=?').bind(await sha256(`invite:${data.token}`)).first();
    if (!invite) h.fail(404, 'Приглашение не найдено.');
    if (invite.status !== 'pending') h.fail(410, invite.status === 'accepted' ? 'Приглашение уже использовано.' : 'Приглашение отозвано владельцем.');
    if (Date.parse(invite.expires_at) <= Date.now()) h.fail(410, 'Срок действия приглашения истёк. Попросите новое.');
    const member = await db.prepare('SELECT role FROM memberships WHERE organization_id=? AND user_id=?').bind(invite.organization_id, user.id).first();
    if (member && ['owner', 'admin'].includes(member.role)) h.fail(409, 'Вы уже управляете этим заведением как владелец или администратор.');
    const existing = await db.prepare('SELECT role,status FROM venue_staff WHERE organization_id=? AND user_id=?').bind(invite.organization_id, user.id).first();
    // An invitation never revives an account the owner disabled, nor demotes a manager.
    if (existing?.status === 'disabled') h.fail(403, 'Доступ к заведению отключён владельцем. Обратитесь к нему напрямую.');
    if (existing?.role === 'manager' && invite.role === 'waiter') h.fail(409, 'Вы уже менеджер этого заведения.');
    if (!existing) {
      const count = await db.prepare('SELECT COUNT(*) AS n FROM venue_staff WHERE organization_id=?').bind(invite.organization_id).first();
      if (count.n >= VENUE_LIMITS.staff) h.fail(409, `В заведении уже ${VENUE_LIMITS.staff} сотрудников — это предел.`);
    }
    const stamp = h.now(), guard = "EXISTS(SELECT 1 FROM venue_invitations WHERE id=? AND status='accepted' AND accepted_by=? AND accepted_at=?)";
    const result = await db.batch([
      db.prepare("UPDATE venue_invitations SET status='accepted',accepted_by=?,accepted_at=? WHERE id=? AND status='pending' AND expires_at>?").bind(user.id, stamp, invite.id, stamp),
      db.prepare(`INSERT INTO venue_staff (organization_id,user_id,role,status,display_name,created_at,updated_at) SELECT ?,?,?,'active',?,?,? WHERE ${guard} ON CONFLICT(organization_id,user_id) DO UPDATE SET role=excluded.role,status='active',display_name=CASE WHEN excluded.display_name!='' THEN excluded.display_name ELSE venue_staff.display_name END,updated_at=excluded.updated_at`).bind(invite.organization_id, user.id, invite.role, invite.display_name, stamp, stamp, invite.id, user.id, stamp),
      db.prepare(`DELETE FROM venue_staff_zones WHERE organization_id=? AND user_id=? AND ${guard}`).bind(invite.organization_id, user.id, invite.id, user.id, stamp),
      db.prepare(`INSERT OR IGNORE INTO venue_staff_zones (organization_id,user_id,zone_id) SELECT ?,?,z.id FROM venue_zones z WHERE z.organization_id=? AND z.id IN (SELECT value FROM json_each(?)) AND ${guard}`).bind(invite.organization_id, user.id, invite.organization_id, invite.zone_ids_json, invite.id, user.id, stamp),
      db.prepare(`INSERT INTO venue_events (organization_id,visit_id,kind,actor_id,data_json,created_at) SELECT ?,NULL,'invitation_accepted',?,json_object('invitation_id',?,'role',?),? WHERE ${guard}`).bind(invite.organization_id, user.id, invite.id, invite.role, stamp, invite.id, user.id, stamp),
      db.prepare(`UPDATE venue_state SET version=version+1,updated_at=? WHERE organization_id=? AND ${guard}`).bind(stamp, invite.organization_id, invite.id, user.id, stamp),
    ]);
    if (!result[0].meta.changes) h.fail(410, 'Приглашение уже использовано или истекло.');
    return h.json({organization: {id: invite.organization_id, name: invite.org_name}, role: invite.role});
  }
  if (route[0] === 'preview' && method === 'POST') {
    const {token} = await h.payload(request);
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{40,64}$/.test(token)) h.fail(404, 'Приглашение не найдено.');
    const invite = await db.prepare('SELECT i.status,i.role,i.expires_at,o.name AS org_name FROM venue_invitations i JOIN organizations o ON o.id=i.organization_id WHERE i.token_hash=?').bind(await sha256(`invite:${token}`)).first();
    if (!invite) h.fail(404, 'Приглашение не найдено.');
    const status = invite.status === 'pending' && Date.parse(invite.expires_at) <= Date.now() ? 'expired' : invite.status;
    return h.json({organization_name: invite.org_name, role: invite.role, status, expires_at: invite.expires_at});
  }
  h.fail(404, 'Маршрут не найден.');
}

async function workspaces(env, h, user) {
  const list = rows(await env.DB.prepare(`SELECT o.id,o.name,m.role AS role,vs.version IS NOT NULL AS configured FROM organizations o JOIN memberships m ON m.organization_id=o.id AND m.user_id=? AND m.role IN ('owner','admin') LEFT JOIN venue_state vs ON vs.organization_id=o.id
    UNION SELECT o.id,o.name,s.role AS role,vs.version IS NOT NULL AS configured FROM organizations o JOIN venue_staff s ON s.organization_id=o.id AND s.user_id=? AND s.status='active' LEFT JOIN venue_state vs ON vs.organization_id=o.id
      WHERE NOT EXISTS(SELECT 1 FROM memberships m2 WHERE m2.organization_id=o.id AND m2.user_id=? AND m2.role IN ('owner','admin'))
    ORDER BY 2`).bind(user.id, user.id, user.id).all());
  return h.json(list.map(w => ({...w, configured: !!w.configured})));
}

/**
 * Authenticated venue API under /api/v1/venue/. The caller (api.js) has
 * already verified the session, CSRF and a per-user write limit.
 */
export async function venueApi(request, env, user, route, h) {
  const method = request.method === 'HEAD' ? 'GET' : request.method;
  if (route[0] === 'workspaces' && route.length === 1 && method === 'GET') return workspaces(env, h, user);
  if (route[0] === 'push-key' && route.length === 1 && method === 'GET') return h.json({public_key: vapidConfig(env)?.publicKey ?? null});
  if (route[0] === 'invitations') return invitationsApi(request, env, h, user, route.slice(1), method);
  const a = await access(env.DB, h, user, route[0]);
  const rest = route.slice(1), section = rest[0];
  if (method !== 'GET' && !await h.organizationSubscriptionActive(env.DB, a.org)) h.fail(402, 'Подписка владельца заведения неактивна. Данные сохранены.');
  if (section === 'board' && rest.length === 1 && method === 'GET') return board(request, env, h, a);
  if (section === 'setup' && rest.length === 1 && method === 'GET') { requireManage(h, a); return setup(request, env, h, a); }
  if (section === 'menu' && rest.length === 1 && method === 'GET') return staffMenu(request, env, h, a);
  if (section === 'history' && method === 'GET') return historyApi(request, env, h, a);
  if (section === 'analytics' && method === 'GET') return analyticsApi(request, env, h, a);
  if (section === 'shift') return shiftApi(request, env, h, a, rest.slice(1), method);
  if (section === 'visits' && rest.length >= 2) return visitsApi(request, env, h, a, rest.slice(1), method);
  if (section === 'items' && rest.length >= 2) return itemsApi(request, env, h, a, rest.slice(1), method);
  if (section === 'calls' && rest.length === 3) return callsApi(request, env, h, a, rest.slice(1), method);
  if (section === 'push' && rest.length === 2) return pushApi(request, env, h, a, rest.slice(1), method);
  if (['zones', 'tables', 'call-types', 'settings', 'invitations', 'staff'].includes(section)) return manageApi(request, env, h, a, rest, method);
  h.fail(404, 'Маршрут не найден.');
}

/* ------------------------------------------------------------------ guest */

async function guestTable(db, h, token) {
  if (!/^[A-Za-z0-9_-]{32}$/.test(token || '')) h.fail(404, 'Стол не найден. Проверьте QR-код или NFC-метку.');
  const table = await db.prepare(`SELECT t.id,t.organization_id,t.zone_id,t.name,o.name AS org_name,vs.menu_id,vs.settings_json FROM venue_tables t JOIN venue_zones z ON z.id=t.zone_id AND z.active=1
    JOIN organizations o ON o.id=t.organization_id JOIN venue_state vs ON vs.organization_id=t.organization_id WHERE t.public_token=? AND t.active=1`).bind(token).first();
  if (!table) h.fail(404, 'Стол не найден. Проверьте QR-код или NFC-метку.');
  let settings = {};
  try { settings = JSON.parse(table.settings_json || '{}'); } catch { settings = {}; }
  table.settings = venueSettings(settings);
  return table;
}
async function guestVisit(db, h, request, table) {
  const raw = h.cookie(request, GUEST_COOKIE);
  if (!/^[A-Za-z0-9_-]{43}$/.test(raw)) return {hash: null, visit: null};
  const hash = await sha256(`guest:${raw}`);
  const visit = await db.prepare('SELECT v.* FROM venue_guest_tokens g JOIN venue_visits v ON v.id=g.visit_id WHERE g.token_hash=? AND v.table_id=?').bind(hash, table.id).first();
  return {hash, visit};
}
function guestCookie(raw) { return `${GUEST_COOKIE}=${raw}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${VENUE_LIMITS.guest_cookie_hours * 3600}`; }
async function guestState(db, h, table, visit, guests, heartbeat = true) {
  const stamp = h.now(), nowMs = Date.parse(stamp);
  const statements = [db.prepare('SELECT id,kind,name,icon FROM venue_call_types WHERE organization_id=? AND active=1 ORDER BY position,id').bind(table.organization_id)];
  if (visit) statements.push(
    db.prepare(`SELECT c.id,c.call_type_id,c.status,c.created_at,c.accepted_at,c.done_at,ct.name,ct.kind FROM venue_calls c JOIN venue_call_types ct ON ct.id=c.call_type_id WHERE c.visit_id=? AND (c.status IN ('sent','accepted') OR c.created_at>?) ORDER BY c.created_at DESC LIMIT 30`).bind(visit.id, iso(nowMs - 3 * 3600000)),
    db.prepare("SELECT title,unit_price_cents,quantity FROM venue_order_items WHERE visit_id=? AND status='active' ORDER BY created_at,id").bind(visit.id),
    db.prepare(`SELECT NULLIF(st.display_name,'') AS name FROM venue_staff st WHERE st.organization_id=? AND st.user_id=?`).bind(table.organization_id, visit.waiter_id ?? ''),
    // Guest presence heartbeat keeps a waiting visit from being treated as abandoned.
    // Only a visible page counts as presence, so a forgotten background tab lets a false scan expire.
    db.prepare('UPDATE venue_visits SET last_activity_at=? WHERE id=? AND closed_at IS NULL AND last_activity_at<? AND ?=1').bind(stamp, visit.id, iso(nowMs - VENUE_LIMITS.guest_heartbeat_sec * 1000), heartbeat ? 1 : 0),
  );
  const result = (await db.batch(statements)).map(rows);
  const callTypes = result[0];
  const base = {organization: {name: table.org_name}, table: {name: table.name}, call_types: callTypes, has_menu: !!table.menu_id, server_time: stamp};
  if (!visit) return {...base, visit: null, calls: [], bill: null};
  const [, calls, items, waiter] = result;
  const escalateBefore = nowMs - table.settings.call_escalate_sec * 1000;
  const lines = items.map(i => ({title: i.title, quantity: i.quantity, unit_price_cents: i.unit_price_cents, total_cents: lineTotal(i.unit_price_cents, i.quantity)}));
  const count = guests ?? visit.guest_count;
  const total = lines.reduce((s, i) => s + i.total_cents, 0);
  return {
    ...base,
    visit: {status: visit.status, open: !visit.closed_at, opened_at: visit.opened_at, claimed_at: visit.claimed_at, closed_at: visit.closed_at, waiter_name: visit.waiter_id ? waiter[0]?.name ?? null : null, guest_count: visit.guest_count},
    calls: calls.map(c => ({id: c.id, type_id: c.call_type_id, name: c.name, kind: c.kind, status: c.status, created_at: c.created_at, accepted_at: c.accepted_at, done_at: c.done_at, delayed: c.status === 'sent' && Date.parse(c.created_at) < escalateBefore})),
    bill: {currency: 'KGS', items: lines, total_cents: total, guests: Number.isInteger(count) ? count : null, shares: Number.isInteger(count) ? splitEqual(total, count) : null},
  };
}
function guestGuard(request, h) {
  if (request.headers.get('origin') !== new URL(request.url).origin || request.headers.get('x-deo-guest') !== '1') h.fail(403, 'Проверка источника запроса не пройдена. Обновите страницу.');
}

/** Public guest API under /api/v1/guest/{tableToken}/… — no account required. */
export async function guestApi(request, env, route, h) {
  const db = env.DB, method = request.method === 'HEAD' ? 'GET' : request.method;
  if (!['GET', 'POST'].includes(method)) h.fail(405, 'Метод не поддерживается.');
  if (method === 'POST') guestGuard(request, h);
  const table = await guestTable(db, h, route[0]);
  const action = route[1];
  const ip = request.headers.get('cf-connecting-ip') || 'anonymous';
  if (action === 'state' && method === 'GET' && route.length === 2) {
    await maintain(db, env, table.organization_id, table.settings);
    const {visit} = await guestVisit(db, h, request, table);
    const visible = new URL(request.url).searchParams.get('visible') === '1';
    return h.json(await guestState(db, h, table, visit, guestsParam(request), visible));
  }
  if (action === 'menu' && method === 'GET' && route.length === 2) {
    if (!table.menu_id) return h.json({menu: null});
    const row = await db.prepare('SELECT published_json FROM menus WHERE id=? AND organization_id=? AND published_json IS NOT NULL').bind(table.menu_id, table.organization_id).first();
    if (!row) return h.json({menu: null});
    const content = h.publicMenuData(JSON.parse(row.published_json));
    return h.json({menu: {title: content.title, title_kg: content.title_kg, title_en: content.title_en, description: content.description, categories: content.categories.map(c => ({title: c.title, title_kg: c.title_kg, title_en: c.title_en, items: c.items.map(i => ({title: i.title, title_kg: i.title_kg, title_en: i.title_en, description: i.description, description_kg: i.description_kg, description_en: i.description_en, price: i.price, image_url: i.image_url, available: i.available}))}))}}, 200, {'Cache-Control': 'private, max-age=60'});
  }
  if (method !== 'POST') h.fail(404, 'Маршрут не найден.');
  if (!await h.organizationSubscriptionActive(db, table.organization_id, 'public_access')) h.fail(402, 'Заведение временно не принимает обращения через DEO TAP. Обратитесь к персоналу.');
  if (action === 'visit' && route.length === 2) {
    const data = await h.payload(request);
    // Resuming this device's open visit costs no quota, so nobody can lock out seated guests.
    const current = await guestVisit(db, h, request, table);
    if (current.visit && !current.visit.closed_at) return h.json(await guestState(db, h, table, current.visit, null));
    // A finished visit stays finished: a stale tab never reopens the table or joins
    // the next party's visit without an explicit "start again" tap.
    if (current.visit && data.restart !== true) return h.json(await guestState(db, h, table, current.visit, null));
    await h.limit(db, request, {id: `guest-ip:${ip}`}, 'guest-visit-ip', VENUE_LIMITS.guest_visit_per_ip_hour);
    await h.limit(db, request, {id: `guest-table:${table.id}`}, 'guest-visit', VENUE_LIMITS.guest_visit_per_table_hour);
    const stamp = h.now(), visitId = h.randomId();
    const result = await db.batch([
      db.prepare("INSERT INTO venue_visits (id,organization_id,table_id,zone_id,status,opened_at,last_activity_at,updated_at) VALUES (?,?,?,?,'waiting',?,?,?) ON CONFLICT DO NOTHING").bind(visitId, table.organization_id, table.id, table.zone_id, stamp, stamp, stamp),
      eventIfChanged(db, table.organization_id, visitId, 'visit_opened', null, {table_id: table.id}, stamp),
      bumpIfChanged(db, table.organization_id, stamp),
    ]);
    const created = result[0].meta.changes === 1;
    const visit = await db.prepare('SELECT * FROM venue_visits WHERE table_id=? AND closed_at IS NULL').bind(table.id).first();
    if (!visit) h.fail(409, 'Не удалось открыть стол. Обновите страницу.');
    const raw = h.randomCode(32);
    await db.prepare('INSERT INTO venue_guest_tokens (token_hash,visit_id,created_at) VALUES (?,?,?)').bind(await sha256(`guest:${raw}`), visit.id, stamp).run();
    if (created) await notify(env, db, table.organization_id, {zoneId: table.zone_id}, {title: `Новый гость: ${table.name}`, body: 'Стол ожидает официанта.', tag: `visit-${visit.id}`, kind: 'visit'});
    return h.json(await guestState(db, h, table, visit, null), created ? 201 : 200, {'Set-Cookie': guestCookie(raw)});
  }
  const {hash, visit} = await guestVisit(db, h, request, table);
  if (!visit) h.fail(401, 'Отсканируйте QR-код или приложите телефон к метке на столе.');
  if (visit.closed_at) h.fail(410, 'Обслуживание за этим столом завершено. Отсканируйте QR-код снова, если вы ещё здесь.');
  if (action === 'calls' && route.length === 2) {
    const data = await h.payload(request);
    const type = await db.prepare('SELECT id,name FROM venue_call_types WHERE id=? AND organization_id=? AND active=1').bind(h.id(data.call_type_id), table.organization_id).first();
    if (!type) h.fail(400, 'Этот тип обращения недоступен.');
    // A repeated tap on an active request is answered without spending anyone's quota.
    if (await db.prepare(`SELECT id FROM venue_calls WHERE visit_id=? AND call_type_id=? AND status IN ${ACTIVE_CALL}`).bind(visit.id, type.id).first()) return h.json({...await guestState(db, h, table, visit, null), deduplicated: true});
    await h.limit(db, request, {id: `guest-token:${hash}`}, 'guest-call', VENUE_LIMITS.guest_calls_per_token_hour);
    await h.limit(db, request, {id: `guest-visit:${visit.id}`}, 'guest-call-visit', VENUE_LIMITS.guest_calls_per_visit_hour);
    const stamp = h.now(), callId = h.randomId();
    const result = await db.batch([
      db.prepare("INSERT INTO venue_calls (id,organization_id,visit_id,call_type_id,status,created_at,notified_at,notify_count) SELECT ?,?,?,?,'sent',?,?,1 WHERE EXISTS(SELECT 1 FROM venue_visits WHERE id=? AND closed_at IS NULL) ON CONFLICT DO NOTHING").bind(callId, table.organization_id, visit.id, type.id, stamp, stamp, visit.id),
      eventIfChanged(db, table.organization_id, visit.id, 'call_created', null, {call_id: callId, type: type.name}, stamp),
      bumpIfChanged(db, table.organization_id, stamp),
      db.prepare('UPDATE venue_visits SET last_activity_at=? WHERE id=? AND closed_at IS NULL').bind(stamp, visit.id),
    ]);
    const created = result[0].meta.changes === 1;
    if (!created) {
      const existing = await db.prepare(`SELECT id FROM venue_calls WHERE visit_id=? AND call_type_id=? AND status IN ${ACTIVE_CALL}`).bind(visit.id, type.id).first();
      if (!existing) h.fail(410, 'Обслуживание за этим столом завершено.');
    } else {
      await notify(env, db, table.organization_id, {zoneId: table.zone_id, waiterId: visit.waiter_id}, {title: `${table.name}: ${type.name}`, body: visit.waiter_id ? 'Гость ждёт вас.' : 'Стол ещё не закреплён за официантом.', tag: `call-${callId}`, kind: 'call'});
    }
    const fresh = await db.prepare('SELECT * FROM venue_visits WHERE id=?').bind(visit.id).first();
    return h.json({...await guestState(db, h, table, fresh, null), deduplicated: !created}, created ? 201 : 200);
  }
  if (action === 'calls' && route.length === 4 && route[3] === 'cancel') {
    const stamp = h.now(), callId = h.id(route[2]);
    const result = await db.batch([
      db.prepare("UPDATE venue_calls SET status='cancelled',cancelled_at=?,cancel_reason='guest' WHERE id=? AND visit_id=? AND status='sent'").bind(stamp, callId, visit.id),
      eventIfChanged(db, table.organization_id, visit.id, 'call_cancelled', null, {call_id: callId, by: 'guest'}, stamp),
      bumpIfChanged(db, table.organization_id, stamp),
    ]);
    if (!result[0].meta.changes) h.fail(409, 'Вызов уже принят или завершён.');
    return h.json(await guestState(db, h, table, visit, null));
  }
  h.fail(404, 'Маршрут не найден.');
}
