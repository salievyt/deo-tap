import test from 'node:test';
import assert from 'node:assert/strict';
import {subscriptionQuote} from '../shared/subscription-pricing.js';
import {subscriptionData,SUBSCRIPTION_LAUNCH,DAY} from './subscriptions.js';

test('annual discount uses exact cents and rounds the payable amount once',()=>{
  assert.deepEqual(subscriptionQuote(100000,'yearly'),{period:'yearly',months:12,days:365,monthly_price_cents:100000,list_price_cents:1200000,total_cents:960000,discount_cents:240000,discount_percent:20});
  assert.equal(subscriptionQuote(19929,'yearly').total_cents,191318);
  assert.equal(subscriptionQuote(1,'yearly').total_cents,10);
  assert.equal(subscriptionQuote(999999999999,'yearly').total_cents,9599999999990);
  assert.equal(subscriptionQuote(19929,'monthly').total_cents,19929);
  for(const amount of [-1,NaN,1.1,1000000000000])assert.throws(()=>subscriptionQuote(amount,'yearly'));
  assert.throws(()=>subscriptionQuote(100,'weekly'));
});
test('legacy trial is fixed at launch and expires exactly at its boundary without a scheduler',()=>{
  const row={user_id:'legacy',created_at:'2026-01-01T00:00:00.000Z'};
  const end=Date.parse(SUBSCRIPTION_LAUNCH)+30*DAY;
  assert.equal(subscriptionData(row,end-1).status,'trial');assert.equal(subscriptionData(row,end).status,'expired');
  assert.equal(subscriptionData(row,end+1).expires_at,new Date(end).toISOString());
  assert.equal(subscriptionData({...row,is_exempt:1},end).status,'exempt');
  assert.equal(subscriptionData({...row,status:'suspended'},end-1).can_manage,false);
});
