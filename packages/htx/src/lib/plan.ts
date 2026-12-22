import { randomUUID } from 'node:crypto';
import type { SpotV1MarketSymbolSettings, SpotV1OrderPlaceReq } from '@siebly/htx-api';
import { Decimal, exchangeDecimal, increment, zero } from './decimal.js';
import { InputError } from './output.js';

export const channel = 'AA8568bd0c';

function step(precision: number | undefined) {
  if (precision === undefined || !Number.isInteger(precision) || precision < 0 || precision > 18) {
    throw new InputError('Invalid instrument precision.');
  }
  return increment(precision);
}

export function rulesFrom(pair: SpotV1MarketSymbolSettings | undefined, symbol: string) {
  if (!pair || pair.symbol !== symbol || pair.state !== 'online' || pair.at !== 'enabled') {
    throw new InputError('Spot pair is unavailable for API trading.');
  }
  const lot = step(pair.ap);
  // HTX marks its old amount minima deprecated. Honor any stricter published limit.
  let minSize = lot;
  for (const raw of [pair.minoa, pair.lominoa]) {
    if (raw === undefined) continue;
    const min = exchangeDecimal(raw, 'Instrument minimum size');
    if (min.compare(minSize) > 0) minSize = min;
  }
  return { symbol, lot, tick: step(pair.pp), minSize, minNotional: exchangeDecimal(pair.minov, 'Instrument minimum notional') };
}

type Rules = ReturnType<typeof rulesFrom>;
type Side = 'buy' | 'sell';

export function limitOrder(rules: Rules, side: Side, price: Decimal, size: Decimal, accountId: string, id: string = randomUUID()) {
  const clientId = id.startsWith(channel) ? id : channel + id;
  if (!id || !/^[a-zA-Z0-9_-]{1,64}$/.test(clientId)) {
    throw new InputError('Client ID requires ASCII letters, digits, underscores or hyphens and at most 64 characters including the SDK prefix.');
  }
  const roundedPrice = price.wholeUnits(rules.tick).times(rules.tick);
  const roundedSize = size.wholeUnits(rules.lot).times(rules.lot);
  const notional = roundedPrice.times(roundedSize);
  if (roundedPrice.compare(zero) <= 0) throw new InputError('Price rounds to zero.');
  if (roundedSize.compare(zero) <= 0 || roundedSize.compare(rules.minSize) < 0) {
    throw new InputError('Rounded amount is below the instrument minimum size.');
  }
  if (notional.compare(rules.minNotional) < 0) throw new InputError('Rounded order is below the instrument minimum notional.');

  const request = { 'account-id': accountId, symbol: rules.symbol, type: `${side}-limit`, amount: roundedSize.toString(),
    price: roundedPrice.toString(), source: 'spot-api', 'client-order-id': clientId } satisfies SpotV1OrderPlaceReq;
  return { request, notional, side, price: roundedPrice, size: roundedSize };
}

interface GridOptions {
  accountId: string;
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
    const order = limitOrder(rules, price.compare(mid) < 0 ? 'buy' : 'sell', price, amount, options.accountId);
    total = total.plus(order.notional);
    if (total.compare(maxNotional) > 0) throw new InputError('Grid total exceeds --max-notional.');
    orders.push(order);
  }
  return { orders, total };
}
