import { randomBytes } from 'node:crypto';
import type { CurrencyPair, SubmitSpotOrderReq } from 'gateio-api';
import { Decimal, zero } from './decimal.js';
import { InputError } from './output.js';

export const clientIdPattern = /^t-[a-zA-Z0-9_.-]{1,28}$/;

function precision(value: number | undefined, field: string) {
  if (value === undefined || !Number.isInteger(value) || value < 0 || value > 100) {
    throw new InputError(`Missing or invalid instrument ${field}.`);
  }
  return value;
}

export function rulesFrom(pair: CurrencyPair, symbol: string) {
  if (pair.id !== symbol) throw new InputError('Instrument rules did not match the requested symbol.');
  return {
    symbol,
    pricePlaces: precision(pair.precision, 'price precision'),
    sizePlaces: precision(pair.amount_precision, 'amount precision'),
    minSize: Decimal.parse(pair.min_base_amount, 'Instrument minimum size'),
    minNotional: Decimal.parse(pair.min_quote_amount, 'Instrument minimum notional'),
    status: pair.trade_status,
  };
}

type Rules = ReturnType<typeof rulesFrom>;
type Side = SubmitSpotOrderReq['side'];

export function limitOrder(rules: Rules, side: Side, price: Decimal, size: Decimal, clientId?: string) {
  const text = clientId ?? 't-' + randomBytes(14).toString('hex');
  if (!clientIdPattern.test(text)) throw new InputError('Client ID must start with t- followed by 1–28 ASCII letters, digits, underscores, dots or hyphens.');
  if (rules.status !== 'tradable' && rules.status !== side + 'able') {
    throw new InputError(`Instrument does not permit ${side} orders.`);
  }
  const roundedPrice = price.floor(rules.pricePlaces);
  const roundedSize = size.floor(rules.sizePlaces);
  const notional = roundedPrice.times(roundedSize);
  if (roundedPrice.compare(zero) <= 0) throw new InputError('Price rounds to zero.');
  if (roundedSize.compare(zero) <= 0 || roundedSize.compare(rules.minSize) < 0) {
    throw new InputError('Rounded amount is below the instrument minimum size.');
  }
  if (notional.compare(rules.minNotional) < 0) throw new InputError('Rounded order is below the instrument minimum notional.');
  const request = {
    currency_pair: rules.symbol, account: 'spot', type: 'limit', side,
    price: roundedPrice.toString(), amount: roundedSize.toString(), time_in_force: 'gtc', text,
  } satisfies SubmitSpotOrderReq;
  return { request, notional };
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
    const price = lower.times(intervals).plus(width.times(Decimal.integer(i))).dividedBy(intervals, rules.pricePlaces);
    if (price.toString() === previous) throw new InputError('Multiple grid levels round to the same tick.');
    previous = price.toString();
    const amount = size ?? quote?.dividedBy(price, rules.sizePlaces);
    if (!amount) throw new InputError('Grid requires an order size or quote budget.');
    const order = limitOrder(rules, price.compare(mid) < 0 ? 'buy' : 'sell', price, amount);
    total = total.plus(order.notional);
    if (total.compare(maxNotional) > 0) throw new InputError('Grid total exceeds --max-notional.');
    orders.push(order);
  }
  return { orders, total };
}
