import {DEFAULT_FEATURES,DEFAULT_LIMITS} from '../shared/plan-policy.js';
import {subscriptionQuote} from '../shared/subscription-pricing.js';
const names={basic:'Basic',smart:'Smart',business:'Business'};
export function planData(id,row) {
  return {id,name:row?.name || names[id],description:row?.description || '',monthly_price_cents:row?.monthly_price_cents ?? null,enabled:row ? !!row.enabled : true,features:row ? JSON.parse(row.features_json) : {...DEFAULT_FEATURES},limits:row ? JSON.parse(row.limits_json) : {...DEFAULT_LIMITS},updated_at:row?.updated_at || null};
}
export async function getPlan(db,id) {return planData(id,await db.prepare('SELECT * FROM subscription_plans WHERE id=?').bind(id).first());}
export async function getPlans(db) {const rows=await db.prepare('SELECT * FROM subscription_plans').all();return Object.keys(names).map(id=>planData(id,rows.results.find(row=>row.id===id)));}
export function applyPlan(sub,config,overrides={}) {
  const monthly=config.monthly_price_cents ?? sub.billing?.monthly_price_cents;
  return {...sub,plan_name:config.name,plan_description:config.description,plan_enabled:config.enabled,monthly_price_cents:config.monthly_price_cents,features:sub.status==='exempt' ? {...DEFAULT_FEATURES} : {...config.features,...overrides},feature_overrides:overrides,limits:config.limits,quotes:monthly == null ? [] : [subscriptionQuote(monthly,'monthly'),subscriptionQuote(monthly,'yearly')]};
}
