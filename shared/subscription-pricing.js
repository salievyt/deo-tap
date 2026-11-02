export const ANNUAL_DISCOUNT_PERCENT = 20;
export function subscriptionQuote(monthlyCents, period) {
  if (!Number.isSafeInteger(monthlyCents) || monthlyCents < 0 || monthlyCents > 999999999999 || !['monthly','yearly'].includes(period)) throw new Error('Некорректная цена или период подписки.');
  const months=period === 'yearly' ? 12 : 1;
  const list=monthlyCents*months;
  const discount=period === 'yearly' ? ANNUAL_DISCOUNT_PERCENT : 0;
  const total=Math.floor((list*(100-discount)+50)/100);
  return {period,months,days:period === 'yearly' ? 365 : 30,monthly_price_cents:monthlyCents,list_price_cents:list,total_cents:total,discount_cents:list-total,discount_percent:discount};
}
