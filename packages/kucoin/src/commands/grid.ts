import { decimalOption, flags, integer } from '../lib/args.js';
import { connect, type Context } from '../lib/client.js';
import { Decimal, half, zero } from '../lib/decimal.js';
import { planGrid, rulesFrom } from '../lib/plan.js';
import { errorMessage, InputError, print, warn } from '../lib/output.js';
import { place, placementPath } from './order.js';

async function cancelOwned(client: Context['client'], symbol: string, clientOid: string) {
  const { data } = await client.cancelHFOrderSyncByClientOId({ clientOid, symbol });
  if (data.clientOid !== clientOid || data.status !== 'done') throw new InputError('Unexpected cancellation acknowledgement.');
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
      owned.set(request.clientOid, undefined);
      const id = await place(client, request);
      owned.set(request.clientOid, id);
      print(`Placed ${request.clientOid}  order ID ${id}`);
    }
    if (!stopping) print('Grid active. Press Ctrl+C to cancel this run’s orders.');
    await stopped;
  } finally {
    try {
      let failed = false;
      for (const [clientId, id] of owned) {
        try {
          await cancelOwned(client, symbol, clientId);
          print(`Cancellation acknowledged for ${clientId}.`);
        } catch (error) {
          const state = await client.getHFOrderDetailsByClientOid({ clientOid: clientId, symbol }).catch(() => undefined);
          if (state?.data?.clientOid === clientId && state.data.active === false) {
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
  const [{ data: pair }, { data: ticker }] = await Promise.all([client.getSymbol({ symbol }), client.getTicker({ symbol })]);
  const bid = Decimal.parse(ticker.bestBid, 'Best bid');
  const ask = Decimal.parse(ticker.bestAsk, 'Best ask');
  if (bid.compare(zero) <= 0 || ask.compare(bid) < 0) throw new InputError('Invalid ticker bid/ask.');
  const mid = ask.plus(bid).times(half);
  const lower = decimalOption(values, 'lower') ?? mid.times(Decimal.parse('0.95', 'band'));
  const upper = decimalOption(values, 'upper') ?? mid.times(Decimal.parse('1.05', 'band'));
  const plan = planGrid(rulesFrom(pair, symbol), { lower, upper, mid, levels, size, quote, maxOrders, maxNotional });
  print(`${values.live ? 'LIVE' : 'DRY RUN'}  ${symbol}  mid ${mid}\nside  price  amount  notional (${pair.quoteCurrency})`);
  for (const { side, price, size, notional } of plan.orders) print(`${side}  ${price}  ${size}  ${notional}`);
  print(`Total notional ${plan.total} ${pair.quoteCurrency}  (cap ${maxNotional})`);
  for (const { request } of plan.orders) print(`POST ${placementPath} ${JSON.stringify(request)}`);
  if (values.live) await runLive(context, plan);
}
