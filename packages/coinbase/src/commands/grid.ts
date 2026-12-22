import { decimalOption, flags, integer } from '../lib/args.js';
import { connect, type Context } from '../lib/client.js';
import { Decimal, half, zero } from '../lib/decimal.js';
import { planGrid, rulesFrom } from '../lib/plan.js';
import { errorMessage, InputError, print, warn } from '../lib/output.js';
import { cancel, place, placementPath } from './order.js';

// Batch cancel needs an exchange ID. A lost POST response leaves only our client ID.
async function findOwnedOpenOrder({ client, symbol }: Context, clientId: string) {
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await client.getOrders({ product_ids: [symbol], order_status: ['OPEN'], cursor });
    const match = page.orders.find(order => order.client_order_id === clientId && order.product_id === symbol);
    if (match?.order_id) return match.order_id;
    cursor = page.has_next ? page.cursor : undefined;
    if (cursor && seen.has(cursor)) break;
    if (cursor) seen.add(cursor);
  } while (cursor);
  throw new InputError('Could not locate the attempted client ID among open orders.');
}

async function runLive({ client, symbol }: Context, plan: ReturnType<typeof planGrid>) {
  // Register before the first POST. A signal lets an in-flight placement settle
  // before cleanup reads its exchange ID. Repeated signals share one cleanup.
  let stopping = false;
  let wake!: () => void;
  const stopped = new Promise<void>(resolve => { wake = resolve; });
  const stop = () => { stopping = true; wake(); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  const owned = new Map<string, string | undefined>();
  // Signal watchers alone do not keep Node's event loop alive.
  const keepAlive = setInterval(() => {}, 2_147_483_647);
  try {
    for (const { request } of plan.orders) {
      if (stopping) break;
      owned.set(request.client_order_id, undefined);
      const id = await place(client, request);
      owned.set(request.client_order_id, id);
      print(`Placed ${request.client_order_id}  order ID ${id}`);
    }
    if (!stopping) print('Grid active. Press Ctrl+C to cancel this run’s orders.');
    await stopped;
  } finally {
    try {
      let failed = false;
      for (const [clientId, id] of owned) {
        try {
          await cancel(client, id ?? await findOwnedOpenOrder({ client, symbol }, clientId));
          print(`Cancellation acknowledged for ${clientId}.`);
        } catch (error) {
          const state = id ? await client.getOrder({ order_id: id }).catch(() => undefined) : undefined;
          if (state?.order?.client_order_id === clientId && ['FILLED', 'CANCELLED', 'EXPIRED', 'FAILED'].includes(state.order.status)) {
            print(`Order ${clientId} is already closed.`);
          } else {
            failed = true;
            warn(`Could not confirm cancellation of ${clientId} (order ID ${id ?? 'unknown'}). ${errorMessage(error)}`);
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
  const [pair, { pricebook }] = await Promise.all([
    client.getPublicProduct({ product_id: symbol }), client.getPublicProductBook({ product_id: symbol, limit: 1 }),
  ]);
  const bid = Decimal.parse(pricebook.bids[0]?.price, 'Best bid');
  const ask = Decimal.parse(pricebook.asks[0]?.price, 'Best ask');
  if (bid.compare(zero) <= 0 || ask.compare(bid) < 0) throw new InputError('Invalid ticker bid/ask.');
  const mid = ask.plus(bid).times(half);
  const lower = decimalOption(values, 'lower') ?? mid.times(Decimal.parse('0.95', 'band'));
  const upper = decimalOption(values, 'upper') ?? mid.times(Decimal.parse('1.05', 'band'));
  const plan = planGrid(rulesFrom(pair, symbol), { lower, upper, mid, levels, size, quote, maxOrders, maxNotional });
  print(`${values.live ? 'LIVE' : 'DRY RUN'}  ${symbol}  mid ${mid}\nside  price  amount  notional (${pair.quote_currency_id})`);
  for (const { side, price, size, notional } of plan.orders) print(`${side}  ${price}  ${size}  ${notional}`);
  print(`Total notional ${plan.total} ${pair.quote_currency_id}  (cap ${maxNotional})`);
  for (const { request } of plan.orders) print(`POST ${placementPath} ${JSON.stringify(request)}`);
  if (values.live) await runLive(context, plan);
}
