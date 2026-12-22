import { randomBytes } from 'node:crypto';
import type { PerpMeta, OrderWireInput } from '@siebly/hyperliquid-api';
import { Decimal, increment, zero } from './decimal.js';
import { InputError } from './output.js';

export function rulesFrom(meta: Pick<PerpMeta, 'universe'>, symbol: string) {
  const asset = meta.universe.findIndex(row => row.name === symbol);
  const pair = meta.universe[asset];
  if (!pair || pair.isDelisted) throw new InputError('Native perpetual is unavailable for trading.');
  const places = pair.szDecimals;
  if (!Number.isInteger(places) || places < 0 || places > 6) throw new InputError('Invalid instrument size precision.');
  const lot = increment(places);
  return { asset, lot, minSize: lot, minNotional: Decimal.integer(10), tick: increment(6 - places) };
}

type Rules = ReturnType<typeof rulesFrom>;
type Side = 'buy' | 'sell';

function roundPrice(rules: Rules, price: Decimal) {
  const value = price.wholeUnits(rules.tick).times(rules.tick);
  const [whole, fraction] = value.toString().split('.');
  if (!fraction) return value;
  const places = whole === '0' ? 5 + fraction.match(/^0*/)![0].length : Math.max(0, 5 - whole.length);
  const tick = increment(places);
  return value.wholeUnits(tick).times(tick);
}

export function limitOrder(rules: Rules, side: Side, price: Decimal, size: Decimal, clientId = '0x' + randomBytes(16).toString('hex')) {
  if (!/^0x[0-9a-fA-F]{32}$/.test(clientId)) throw new InputError('Client ID requires 0x and exactly 32 hex digits.');
  const roundedPrice = roundPrice(rules, price);
  const roundedSize = size.wholeUnits(rules.lot).times(rules.lot);
  const notional = roundedPrice.times(roundedSize);
  if (roundedPrice.compare(zero) <= 0) throw new InputError('Price rounds to zero.');
  if (roundedSize.compare(zero) <= 0 || roundedSize.compare(rules.minSize) < 0) {
    throw new InputError('Rounded amount is below the instrument minimum size.');
  }
  if (notional.compare(rules.minNotional) < 0) throw new InputError('Rounded order is below the instrument minimum notional.');

  const request = { a: rules.asset, b: side === 'buy', p: roundedPrice.toString(), s: roundedSize.toString(),
    r: false, t: { limit: { tif: 'Gtc' } }, c: clientId } satisfies OrderWireInput;
  return { request, notional, side, price: roundedPrice, size: roundedSize };
}

interface GridOptions {
  lower: Decimal;
  upper: Decimal;
  mid: Decimal;
  levels: number;
  size?: Decimal;
  quote?: Decimal;
  maxOrders: number;
  maxNotional: Decimal;
}

export function planGrid(rules: Rules, options: GridOptions) {
  const { lower, upper, mid, levels, size, quote, maxOrders, maxNotional } = options;
  if (levels < 2) throw new InputError('A grid requires at least two levels.');
  if (levels > maxOrders) throw new InputError('Grid levels exceed --max-orders.');
  if (lower.compare(zero) <= 0 || upper.compare(lower) <= 0) throw new InputError('Require 0 < lower < upper.');
  if (size && quote) throw new InputError('Specify one of --order-size or --quote-per-order.');
  const orders = [];
  let total = zero;
  const intervals = Decimal.integer(levels - 1);
  const width = upper.minus(lower);
  let previous: string | undefined;
  for (let i = 0; i < levels; i++) {
    // Interpolate first and round only once, including at the band endpoints.
    const numerator = lower.times(intervals).plus(width.times(Decimal.integer(i)));
    const interpolated = numerator.wholeUnits(intervals.times(rules.tick)).times(rules.tick);
    const price = roundPrice(rules, interpolated);
    if (price.toString() === previous) throw new InputError('Multiple grid levels round to the same tick.');
    previous = price.toString();
    const amount = size ?? quote?.wholeUnits(price.times(rules.lot)).times(rules.lot);
    if (!amount) throw new InputError('Grid requires an order size or quote budget.');
    const order = limitOrder(rules, price.compare(mid) < 0 ? 'buy' : 'sell', price, amount);
    total = total.plus(order.notional);
    if (total.compare(maxNotional) > 0) throw new InputError('Grid total exceeds --max-notional.');
    orders.push(order);
  }
  return { orders, total };
}
