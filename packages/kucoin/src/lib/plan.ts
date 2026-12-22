import { randomUUID } from 'node:crypto';
import type { SymbolInfo, SubmitHFOrderRequest } from 'kucoin-api';
import { Decimal, zero } from './decimal.js';
import { InputError } from './output.js';

type Instrument = Pick<SymbolInfo, 'symbol' | 'enableTrading' | 'priceIncrement' | 'baseIncrement' | 'baseMinSize' | 'minFunds' | 'quoteMinSize'>;

export function rulesFrom(pair: Instrument, symbol: string) {
  if (pair.symbol !== symbol || pair.enableTrading !== true) throw new InputError('Instrument is unavailable for trading.');
  const funds = Decimal.parse(pair.minFunds, 'Instrument minimum funds');
  const quoteMin = Decimal.parse(pair.quoteMinSize, 'Instrument minimum notional');
  return {
    symbol,
    tick: Decimal.parse(pair.priceIncrement, 'Instrument price increment'),
    lot: Decimal.parse(pair.baseIncrement, 'Instrument base increment'),
    minSize: Decimal.parse(pair.baseMinSize, 'Instrument minimum size'),
    minNotional: funds.compare(quoteMin) > 0 ? funds : quoteMin,
  };
}

type Rules = ReturnType<typeof rulesFrom>;
type Side = 'buy' | 'sell';

export function limitOrder(rules: Rules, side: Side, price: Decimal, size: Decimal, clientId: string = randomUUID()) {
  if (!/^[a-zA-Z0-9_-]{1,40}$/.test(clientId)) {
    throw new InputError('Client ID requires 1–40 ASCII letters, digits, underscores or hyphens.');
  }
  const roundedPrice = price.wholeUnits(rules.tick).times(rules.tick);
  const roundedSize = size.wholeUnits(rules.lot).times(rules.lot);
  const notional = roundedPrice.times(roundedSize);
  if (roundedPrice.compare(zero) <= 0) throw new InputError('Price rounds to zero.');
  if (roundedSize.compare(zero) <= 0 || roundedSize.compare(rules.minSize) < 0) {
    throw new InputError('Rounded amount is below the instrument minimum size.');
  }
  if (notional.compare(rules.minNotional) < 0) throw new InputError('Rounded order is below the instrument minimum notional.');

  const request = { symbol: rules.symbol, type: 'limit', side, price: roundedPrice.toString(),
    size: roundedSize.toString(), clientOid: clientId, timeInForce: 'GTC' } satisfies SubmitHFOrderRequest;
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
