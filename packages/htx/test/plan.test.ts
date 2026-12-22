import assert from 'node:assert/strict';
import test from 'node:test';
import { Decimal } from '../src/lib/decimal.js';
import { limitOrder, planGrid, rulesFrom } from '../src/lib/plan.js';

import { pair, symbol } from './instrument.js';

const d = (value: string) => Decimal.parse(value, 'test');
const rules = rulesFrom(pair, symbol);
const options = {
  accountId: '123', lower: d('10'), upper: d('11'), mid: d('10.5'), levels: 4,
  quote: d('15'), maxOrders: 10, maxNotional: d('100'),
};

test('equal spacing includes endpoints and floors each level to its tick', () => {
  const { orders, total } = planGrid(rules, options);
  assert.deepEqual(orders.map(o => o.price.toString()), ['10', '10.33', '10.66', '11']);
  assert.deepEqual(orders.map(o => o.side), ['buy', 'buy', 'sell', 'sell']);
  assert.deepEqual(orders.map(o => o.size.toString()), ['1.5', '1.452', '1.407', '1.363']);
  assert.equal(total.toString(), '59.99078');
});

test('rounds price and base size down before calculating notional', () => {
  const order = limitOrder(rules, 'buy', d('10.339'), d('0.19999'), '123');
  assert.equal(order.price.toString(), '10.33');
  assert.equal(order.size.toString(), '0.199');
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

test('assigns unique client IDs and rejects invalid IDs', () => {
  const ids = planGrid(rules, options).orders.map(o => o.request['client-order-id']);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^AA8568bd0c[a-f0-9-]{36}$/);
  for (const bad of ['', '/invalid', 'x'.repeat(129)]) {
    assert.throws(() => limitOrder(rules, 'buy', d('10'), d('1'), '123', bad), /Client ID/);
  }
});

test('rounds arbitrary tick and lot multiples, including interpolated grid prices', () => {
  const increments = { ...rules, tick: d('0.25'), lot: d('0.005') };
  const { orders } = planGrid(increments, { ...options, quote: undefined, size: d('0.109') });
  assert.deepEqual(orders.map(o => o.price.toString()), ['10', '10.25', '10.5', '11']);
  assert.ok(orders.every(o => o.size.toString() === '0.105'));
});

test('refuses colliding ticks, incomplete rules and conflicting sizing flags', () => {
  assert.throws(() => planGrid(rules, { ...options, upper: d('10.01') }), /same tick/);
  assert.throws(() => rulesFrom({ ...pair, pp: undefined }, symbol), /precision/);
  assert.throws(() => rulesFrom({ ...pair, minov: '' }, symbol), /minimum notional/);
  assert.throws(() => planGrid(rules, { ...options, size: d('1') }), /Specify one/);
});

test('uses the lot when deprecated minima are absent and handles small numeric minima', () => {
  const fine = rulesFrom({ ...pair, ap: 9, minoa: undefined, lominoa: 1.03e-7 }, symbol);
  assert.equal(fine.minSize.toString(), '0.000000103');
  assert.equal(rulesFrom({ ...pair, minoa: undefined, lominoa: undefined }, symbol).minSize.toString(), '0.001');
  assert.throws(() => rulesFrom({ ...pair, at: 'disabled' }, symbol), /unavailable/);
  assert.throws(() => rulesFrom({ ...pair, state: 'offline' }, symbol), /unavailable/);
});
