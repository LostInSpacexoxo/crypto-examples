import { randomUUID } from 'node:crypto';
import type { CBAdvancedTradeClient, SubmitAdvTradeOrderRequest } from 'coinbase-api';
import { Decimal, zero } from './decimal.js';
import { InputError } from './output.js';

type Product = Awaited<ReturnType<CBAdvancedTradeClient['getPublicProduct']>>;
type Instrument = Pick<Product, 'product_id' | 'product_type' | 'status' | 'trading_disabled' | 'is_disabled' |
  'view_only' | 'cancel_only' | 'auction_mode' | 'post_only' | 'price_increment' | 'base_increment' | 'base_min_size' | 'quote_min_size'>;

export function rulesFrom(pair: Instrument, symbol: string) {
  if (pair.product_id !== symbol || pair.product_type !== 'SPOT' || pair.status !== 'online' ||
      pair.trading_disabled || pair.is_disabled || pair.view_only || pair.cancel_only || pair.auction_mode) {
    throw new InputError('Product is unavailable for spot limit orders.');
  }
  return {
    symbol, postOnly: pair.post_only,
    tick: Decimal.parse(pair.price_increment, 'Instrument price increment'),
    lot: Decimal.parse(pair.base_increment, 'Instrument base increment'),
    minSize: Decimal.parse(pair.base_min_size, 'Instrument minimum size'),
    minNotional: Decimal.parse(pair.quote_min_size, 'Instrument minimum notional'),
  };
}

type Rules = ReturnType<typeof rulesFrom>;
type Side = 'buy' | 'sell';

export function limitOrder(rules: Rules, side: Side, price: Decimal, size: Decimal, clientId = 'cbnode' + randomUUID()) {
  if (!/^cbnode[a-zA-Z0-9_-]{1,122}$/.test(clientId)) {
    throw new InputError('Client ID requires cbnode followed by 1–122 ASCII letters, digits, underscores or hyphens.');
  }
  const roundedPrice = price.wholeUnits(rules.tick).times(rules.tick);
  const roundedSize = size.wholeUnits(rules.lot).times(rules.lot);
  const notional = roundedPrice.times(roundedSize);
  if (roundedPrice.compare(zero) <= 0) throw new InputError('Price rounds to zero.');
  if (roundedSize.compare(zero) <= 0 || roundedSize.compare(rules.minSize) < 0) {
    throw new InputError('Rounded amount is below the instrument minimum size.');
  }
  if (notional.compare(rules.minNotional) < 0) throw new InputError('Rounded order is below the instrument minimum notional.');

  const request = { product_id: rules.symbol, side: side === 'buy' ? 'BUY' : 'SELL', client_order_id: clientId,
    order_configuration: { limit_limit_gtc: { base_size: roundedSize.toString(), limit_price: roundedPrice.toString(),
      post_only: rules.postOnly } } } satisfies SubmitAdvTradeOrderRequest;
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
