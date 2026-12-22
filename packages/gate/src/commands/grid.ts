import { decimalOption, flags, integer } from '../lib/args.js';
import { connect, type Context } from '../lib/client.js';
import { Decimal, half, zero } from '../lib/decimal.js';
import { planGrid, rulesFrom } from '../lib/plan.js';
import { errorMessage, InputError, print, warn } from '../lib/output.js';

async function runLive({ client, symbol }: Context, plan: ReturnType<typeof planGrid>) {
  // Register before the first POST. A signal lets an in-flight placement settle
  // before cleanup reads its exchange ID. Repeated signals share one cleanup.
  let stopping = false;
  let wake!: () => void;
  const stopped = new Promise<void>(resolve => { wake = resolve; });
  const stop = () => { stopping = true; wake(); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  const owned = new Map<string, string>();
  // Signal watchers alone do not keep Node's event loop alive.
  const keepAlive = setInterval(() => {}, 2_147_483_647);
  try {
    for (const { request } of plan.orders) {
      if (stopping) break;
      // A transport failure can conceal a successful POST. Retain its unique
      // client ID as a cancellation handle until Gate acknowledges an exchange ID.
      owned.set(request.text, request.text);
      try {
        const response = await client.submitSpotOrder(request);
        if (response.id && /^\d+$/.test(response.id)) owned.set(request.text, response.id);
        print(`Placed ${request.text}  order ID ${owned.get(request.text)}`);
      } catch (error) {
        if (typeof error === 'object' && error && 'code' in error &&
            typeof error.code === 'number' && error.code >= 400 && error.code < 500 && error.code !== 408) {
          owned.delete(request.text);
        }
        throw error;
      }
    }
    if (!stopping) print('Grid active. Press Ctrl+C to cancel this run’s orders.');
    await stopped;
  } finally {
    try {
      let failed = false;
      for (const [text, id] of owned) {
        const query = { order_id: id, currency_pair: symbol, account: 'spot' } as const;
        try {
          await client.cancelSpotOrder(query);
          print(`Cancelled ${text}  order ID ${id}`);
        } catch (error) {
          // A filled or previously cancelled order can no longer be cancelled.
          const state = await client.getSpotOrder(query).catch(() => undefined);
          if (state?.status === 'closed' || state?.status === 'cancelled') {
            print(`Order ${id} already ${state.status}.`);
          } else {
            failed = true;
            warn(`Could not confirm cancellation of ${text} (order ID ${id}). ${errorMessage(error)}`);
          }
        }
      }
      if (failed) process.exitCode = 1;
    } finally {
      clearInterval(keepAlive);
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
    }
  }
}

export async function grid(args: string[]) {
  const values = flags(args, ['lower', 'upper', 'levels', 'order-size', 'quote-per-order', 'max-notional', 'max-orders'], ['live']);
  const context = await connect(values);
  const { client, symbol } = context;
  const levels = integer(values, 'levels', 4);
  const maxOrders = integer(values, 'max-orders', 10);
  const maxNotional = decimalOption(values, 'max-notional') ?? Decimal.integer(100);
  const size = decimalOption(values, 'order-size');
  const quote = decimalOption(values, 'quote-per-order') ?? (size ? undefined : Decimal.integer(15));
  if (values.live && (values.lower === undefined || values.upper === undefined)) {
    throw new InputError('Live grids require explicit --lower and --upper prices.');
  }
  const params = { currency_pair: symbol };
  const [pair, tickers] = await Promise.all([client.getSpotCurrencyPair(params), client.getSpotTicker(params)]);
  const ticker = tickers.find(item => item.currency_pair === symbol);
  const bid = Decimal.parse(ticker?.highest_bid, 'Best bid');
  const ask = Decimal.parse(ticker?.lowest_ask, 'Best ask');
  if (bid.compare(zero) <= 0 || ask.compare(bid) < 0) throw new InputError('Invalid ticker bid/ask.');
  const mid = ask.plus(bid).times(half);
  const lower = decimalOption(values, 'lower') ?? mid.times(Decimal.parse('0.95', 'band'));
  const upper = decimalOption(values, 'upper') ?? mid.times(Decimal.parse('1.05', 'band'));
  const plan = planGrid(rulesFrom(pair, symbol), { lower, upper, mid, levels, size, quote, maxOrders, maxNotional });
  print(`${values.live ? 'LIVE' : 'DRY RUN'}  ${symbol}  mid ${mid}\nside  price  amount  notional (${pair.quote})`);
  for (const { request, notional } of plan.orders) print(`${request.side}  ${request.price}  ${request.amount}  ${notional}`);
  print(`Total notional ${plan.total} ${pair.quote}  (cap ${maxNotional})`);
  for (const { request } of plan.orders) print(`POST /spot/orders ${JSON.stringify(request)}`);
  if (values.live) await runLive(context, plan);
}
