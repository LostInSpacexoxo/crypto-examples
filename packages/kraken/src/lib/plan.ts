import { randomUUID } from 'node:crypto';
import type { SpotAssetPair, SpotSubmitOrderParams } from '@siebly/kraken-api';
import { pairName } from './client.js';
import { Decimal, increment, zero } from './decimal.js';
import { InputError } from './output.js';

type Instrument = Pick<SpotAssetPair, 'altname' | 'wsname' | 'status' | 'lot_decimals' | 'lot_multiplier'
  | 'tick_size' | 'pair_decimals' | 'ordermin' | 'costmin'>;

export function rulesFrom(pair: Instrument | undefined, symbol: string) {
  if (!pair || pairName(pair.altname) !== symbol || pair.status !== 'online') throw new InputError('Spot pair is unavailable for trading.');
  if (![pair.lot_decimals, pair.pair_decimals].every(n => Number.isInteger(n) && n >= 0 && n <= 18)
    || !Number.isSafeInteger(pair.lot_multiplier) || pair.lot_multiplier < 1) throw new InputError('Invalid instrument precision.');
  const tick = pair.tick_size === undefined ? increment(pair.pair_decimals) : Decimal.parse(pair.tick_size, 'Instrument price increment');
  const lot = increment(pair.lot_decimals).times(Decimal.integer(pair.lot_multiplier));
  const minSize = Decimal.parse(pair.ordermin, 'Instrument minimum size');
  const minNotional = Decimal.parse(pair.costmin, 'Instrument minimum notional');
  if (tick.compare(zero) <= 0 || minSize.compare(zero) <= 0) throw new InputError('Invalid instrument tick or minimum size.');
  return { symbol, lot, tick, minSize, minNotional };
}

type Rules = ReturnType<typeof rulesFrom>;
type Side = 'buy' | 'sell';

export function limitOrder(rules: Rules, side: Side, price: Decimal, size: Decimal, clientId: string = randomUUID()) {
  if (!/^(?:[a-zA-Z0-9_-]{1,18}|[a-fA-F0-9]{32}|[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12})$/.test(clientId)) {
    throw new InputError('Client ID requires a UUID, compact UUID or short ASCII identifier (up to 18 characters).');
  }
  const roundedPrice = price.wholeUnits(rules.tick).times(rules.tick);
  const roundedSize = size.wholeUnits(rules.lot).times(rules.lot);
  const notional = roundedPrice.times(roundedSize);
  if (roundedPrice.compare(zero) <= 0) throw new InputError('Price rounds to zero.');
  if (roundedSize.compare(zero) <= 0 || roundedSize.compare(rules.minSize) < 0) {
    throw new InputError('Rounded amount is below the instrument minimum size.');
  }
  if (notional.compare(rules.minNotional) < 0) throw new InputError('Rounded order is below the instrument minimum notional.');

  const request = { pair: rules.symbol, ordertype: 'limit', type: side, volume: roundedSize.toString(),
    price: roundedPrice.toString(), timeinforce: 'GTC', cl_ord_id: clientId } satisfies SpotSubmitOrderParams;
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
    const price = numerator.wholeUnits(intervals.times(rules.tick)).times(rules.tick);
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
