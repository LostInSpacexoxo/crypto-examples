import assert from 'node:assert/strict';
import test from 'node:test';
import { Decimal } from '../src/lib/decimal.js';
import { limitOrder, planGrid, rulesFrom } from '../src/lib/plan.js';

const d = (value: string) => Decimal.parse(value, 'test');
const pair = {
  id: 'BTC_USDT', type: 'normal', precision: 2, amount_precision: 3,
  min_base_amount: '0.002', min_quote_amount: '1', trade_status: 'tradable',
} as const;
const rules = rulesFrom(pair, pair.id);
const options = {
  lower: d('10'), upper: d('11'), mid: d('10.5'), levels: 4,
  quote: d('15'), maxOrders: 10, maxNotional: d('100'),
};

test('equal spacing includes endpoints and floors each level to its tick', () => {
  const { orders, total } = planGrid(rules, options);
  assert.deepEqual(orders.map(o => o.request.price), ['10', '10.33', '10.66', '11']);
  assert.deepEqual(orders.map(o => o.request.side), ['buy', 'buy', 'sell', 'sell']);
  assert.deepEqual(orders.map(o => o.request.amount), ['1.5', '1.452', '1.407', '1.363']);
  assert.equal(total.toString(), '59.99078');
});

test('rounds price and base size down before calculating notional', () => {
  const order = limitOrder(rules, 'buy', d('10.339'), d('0.19999'));
  assert.equal(order.request.price, '10.33');
  assert.equal(order.request.amount, '0.199');
  assert.equal(order.notional.toString(), '2.05567');
});

test('refuses rounded sizes below the base minimum', () => {
  assert.throws(() => planGrid(rules, { ...options, quote: undefined, size: d('0.00199') }), /minimum size/);
});

test('refuses below-minimum quote notional after lot rounding', () => {
  assert.throws(() => planGrid(rules, { ...options, quote: d('1') }), /minimum notional/);
});

test('refuses too many grid orders', () => {
  assert.throws(() => planGrid(rules, { ...options, levels: 11 }), /max-orders/);
});

test('checks total buy and sell notional exactly at the cap boundary', () => {
  const base = { ...options, levels: 2, size: d('1'), quote: undefined };
  assert.equal(planGrid(rules, { ...base, maxNotional: d('21') }).total.toString(), '21');
  assert.throws(() => planGrid(rules, { ...base, maxNotional: d('20.999999999999999999') }), /max-notional/);
});

test('assigns unique Gate client IDs and validates user-provided IDs', () => {
  const ids = planGrid(rules, options).orders.map(o => o.request.text);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^t-[a-zA-Z0-9._-]{1,28}$/);
  for (const bad of ['', 'no-prefix', 't-!', 't-' + 'x'.repeat(29)]) {
    assert.throws(() => limitOrder(rules, 'buy', d('10'), d('1'), bad), /Client ID/);
  }
  assert.equal(limitOrder(rules, 'buy', d('10'), d('1'), 't-A_1.x-y').request.text, 't-A_1.x-y');
});

test('refuses colliding ticks, incomplete rules and conflicting sizing flags', () => {
  assert.throws(() => planGrid(rules, { ...options, upper: d('10.01') }), /same tick/);
  assert.throws(() => rulesFrom({ ...pair, amount_precision: undefined }, pair.id), /precision/);
  assert.throws(() => rulesFrom({ ...pair, min_quote_amount: undefined }, pair.id), /minimum notional/);
  assert.throws(() => planGrid(rules, { ...options, size: d('1') }), /Specify one/);
});
