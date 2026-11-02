export const ANNUAL_DISCOUNT_PERCENT: number;
export type SubscriptionQuote = {period:"monthly"|"yearly";months:number;days:number;monthly_price_cents:number;list_price_cents:number;total_cents:number;discount_cents:number;discount_percent:number};
export function subscriptionQuote(monthlyCents:number,period:"monthly"|"yearly"):SubscriptionQuote;
