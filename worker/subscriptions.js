import {getPlan,applyPlan} from './plan-policy.js';
import { subscriptionQuote } from '../shared/subscription-pricing.js';
import { SYSTEM_OWNER_EMAIL } from './system-access.js';
export const PLANS = {basic:'Basic',smart:'Smart',business:'Business'};
export const SUBSCRIPTION_LAUNCH = '2026-11-02T00:00:00.000Z';
export const TRIAL_DAYS = 30;
export const DAY = 86400000;
export function subscriptionData(row, time = Date.now()) {
  const billing = row.billing_json ? JSON.parse(row.billing_json) : null;
  const exempt = !!row.is_exempt;
  const expiry = row.expires_at || new Date(Math.max(Date.parse(row.created_at),Date.parse(SUBSCRIPTION_LAUNCH)) + TRIAL_DAYS * DAY).toISOString();
  const status = exempt ? 'exempt' : row.status === 'suspended' ? 'suspended' : Date.parse(expiry) <= time ? 'expired' : row.status || 'trial';
  return {billing,quotes:billing ? [subscriptionQuote(billing.monthly_price_cents,'monthly'),subscriptionQuote(billing.monthly_price_cents,'yearly')] : [],user_id:row.user_id,plan:exempt ? 'business' : row.plan || 'basic',status,stored_status:row.status || 'trial',expires_at:exempt ? null : expiry,can_manage:['exempt','trial','active'].includes(status),updated_at:row.updated_at || null,trial_days:TRIAL_DAYS};
}
export async function accountSubscription(db, userId) {
  // Verified identity email is authoritative for app users; profile text is not.
  const row = await db.prepare(`SELECT u.id AS user_id,u.email,u.created_at,s.plan,s.status,s.expires_at,s.updated_at,s.billing_json,s.feature_overrides_json,
    CASE WHEN u.id='deo-managed-service' OR
      (substr(u.id,1,4)!='app_' AND lower(u.email)=?) OR
      EXISTS(SELECT 1 FROM auth_identities a WHERE a.user_id=u.id AND a.provider IN ('email','google') AND lower(a.email)=?)
    THEN 1 ELSE 0 END AS is_exempt
    FROM users u LEFT JOIN subscriptions s ON s.user_id=u.id WHERE u.id=?`).bind(SYSTEM_OWNER_EMAIL,SYSTEM_OWNER_EMAIL,userId).first();
  if (!row) return null;
  const sub={...row,...subscriptionData(row)};
  return applyPlan(sub,await getPlan(db,sub.plan),row.feature_overrides_json ? JSON.parse(row.feature_overrides_json) : {});
}
export async function ensureSubscription(db,userId) {
  const sub = await accountSubscription(db,userId);
  if (!sub || sub.is_exempt || sub.updated_at) return sub;
  const stamp=new Date().toISOString();
  await db.prepare("INSERT INTO subscriptions(user_id,plan,status,expires_at,created_at,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(user_id) DO NOTHING").bind(userId,sub.plan,'trial',sub.expires_at,stamp,stamp).run();
  return accountSubscription(db,userId);
}
export async function organizationSubscriptionActive(db, orgId, feature = null) {
  const owners=await db.prepare("SELECT user_id FROM memberships WHERE organization_id=? AND role='owner'").bind(orgId).all();
  for (const owner of owners.results) {
    const sub=await accountSubscription(db,owner.user_id);
    if (sub?.can_manage && (!feature || sub.features[feature])) return true;
  }
  return false;
}
