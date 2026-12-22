import { setTimeout as sleep } from 'node:timers/promises';
import { decimalOption, flags, integer } from '../lib/args.js';
import { connect, type Context } from '../lib/client.js';
import { Decimal, exchangeDecimal, half, zero } from '../lib/decimal.js';
import { planGrid } from '../lib/plan.js';
import { errorMessage, InputError, print, warn } from '../lib/output.js';
import { accountId, cancel, instrument, place, preview } from './order.js';

async function closeOwned(client: Context['client'], symbol: string, clientId: string, id?: string) {
  // A cancel acknowledgement can still mean "canceling". Check terminal state,
  // including when the order filled before we could cancel it.
  let acknowledged = false;
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt) await sleep(250);
    if (!acknowledged) {
      try {
        if (id) await cancel(client, symbol, id);
        else await client.cancelOrderByClientId({ 'client-order-id': clientId });
        acknowledged = true;
      } catch {
        // A fill or a lost cancellation response can still leave a terminal order.
      }
    }
    const lookup = id ? client.getOrder({ orderId: id }) : client.getOrderByClientId({ clientOrderId: clientId });
    const data = (await lookup.catch(() => undefined))?.data;
    if (!data) continue;
    if (data['client-order-id'] !== clientId || data.symbol !== symbol) throw new InputError('Order identity mismatch.');
    if (['filled', 'canceled', 'partial-canceled'].includes(data.state)) {
      print(`Order ${clientId} is ${data.state}.`);
      return;
    }
  }
  throw new InputError('Order did not reach a terminal state.');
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
      // A lost response can conceal an accepted order. Keep the client ID before posting.
      const clientId = request['client-order-id'];
      owned.set(clientId, undefined);
      try {
        const id = await place(client, request);
        owned.set(clientId, id);
        print(`Placed ${clientId}  order ID ${id}`);
      } catch (error) {
        // A duplicate-ID rejection identifies a different, pre-existing order.
        if (typeof error === 'object' && error && 'body' in error && typeof error.body === 'object'
          && error.body && 'err-code' in error.body && error.body['err-code'] === 'invalid-client-order-id') owned.delete(clientId);
        throw error;
      }
    }
    if (!stopping) print('Grid active. Press Ctrl+C to cancel this run’s orders.');
    await stopped;
  } finally {
    try {
      let failed = false;
      for (const [clientId, id] of owned) {
        try {
          await closeOwned(client, symbol, clientId, id);
        } catch (error) {
          failed = true;
          warn(`Could not confirm cancellation of ${clientId}. ${errorMessage(error)}`);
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
  const id = accountId(!!values.live);
  const [{ rules, quoteCurrency }, { tick: book }] = await Promise.all([
    instrument(client, symbol), client.getMarketDepth({ symbol, depth: 5, type: 'step0' }),
  ]);
  const bid = exchangeDecimal(book?.bids[0]?.[0], 'Best bid');
  const ask = exchangeDecimal(book?.asks[0]?.[0], 'Best ask');
  if (bid.compare(zero) <= 0 || ask.compare(bid) < 0) throw new InputError('Invalid book bid/ask.');
  const mid = ask.plus(bid).times(half);
  const lower = decimalOption(values, 'lower') ?? mid.times(Decimal.parse('0.95', 'band'));
  const upper = decimalOption(values, 'upper') ?? mid.times(Decimal.parse('1.05', 'band'));
  const plan = planGrid(rules, { accountId: id, lower, upper, mid, levels, size, quote, maxOrders, maxNotional });
  print(`${values.live ? 'LIVE' : 'DRY RUN'}  ${symbol}  mid ${mid}\nside  price  amount  notional (${quoteCurrency})`);
  for (const { side, price, size, notional } of plan.orders) print(`${side}  ${price}  ${size}  ${notional}`);
  print(`Total notional ${plan.total} ${quoteCurrency}  (cap ${maxNotional})`);
  for (const { request } of plan.orders) preview(request);
  if (values.live) await runLive(context, plan);
}
