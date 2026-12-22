import { decimalOption, flags, integer } from '../lib/args.js';
import { connect, type Context } from '../lib/client.js';
import { Decimal, zero } from '../lib/decimal.js';
import { planGrid, rulesFrom } from '../lib/plan.js';
import { errorMessage, InputError, print, warn } from '../lib/output.js';
import { cancelOwned, place, preview } from './order.js';

async function runLive({ client }: Context, plan: ReturnType<typeof planGrid>) {
  // Register before the first POST. A signal lets an in-flight placement settle
  // before cleanup reads its status. Repeated signals share one cleanup.
  let stopping = false;
  let wake!: () => void;
  const stopped = new Promise<void>(resolve => { wake = resolve; });
  const stop = () => { stopping = true; wake(); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  const owned = new Map<string, number>();
  // Signal watchers alone do not keep Node's event loop alive.
  const keepAlive = setInterval(() => {}, 2_147_483_647);
  try {
    for (const { request } of plan.orders) {
      if (stopping) break;
      // A lost response can conceal an accepted order. Keep the client ID before posting.
      const clientId = request.c;
      owned.set(clientId, request.a);
      const { id, filled } = await place(client, request);
      if (filled) owned.delete(clientId);
      print(`Placed ${clientId}  order ID ${id}`);
    }
    if (!stopping) print('Grid active. Press Ctrl+C to cancel this run’s orders.');
    await stopped;
  } finally {
    try {
      let failed = false;
      for (const [clientId, asset] of owned) {
        try {
          await cancelOwned(client, asset, clientId);
          print(`Cancellation acknowledged for ${clientId}.`);
        } catch (error) {
          const state = await client.getOrderStatus({ oid: clientId }).catch(() => undefined);
          if (state?.status === 'order' && state.order.order.cloid === clientId &&
            /^(filled|canceled|rejected)$|(?:Canceled|Rejected)$/.test(state.order.status)) {
            print(`Order ${clientId} is already ${state.order.status}.`);
            continue;
          }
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
  const [meta, contexts] = await client.getPerpAssetContexts();
  const rules = rulesFrom(meta, symbol);
  const mid = Decimal.parse(contexts[rules.asset]?.midPx ?? undefined, 'Book mid');
  if (mid.compare(zero) <= 0) throw new InputError('Invalid book mid.');
  const quoteCurrency = 'USD';
  const lower = decimalOption(values, 'lower') ?? mid.times(Decimal.parse('0.95', 'band'));
  const upper = decimalOption(values, 'upper') ?? mid.times(Decimal.parse('1.05', 'band'));
  const plan = planGrid(rules, { lower, upper, mid, levels, size, quote, maxOrders, maxNotional });
  print(`${values.live ? 'LIVE' : 'DRY RUN'}  ${symbol}  mid ${mid}\nside  price  amount  notional (${quoteCurrency})`);
  for (const { side, price, size, notional } of plan.orders) print(`${side}  ${price}  ${size}  ${notional}`);
  print(`Total notional ${plan.total} ${quoteCurrency}  (cap ${maxNotional})`);
  for (const { request } of plan.orders) preview(request);
  if (values.live) await runLive(context, plan);
}
