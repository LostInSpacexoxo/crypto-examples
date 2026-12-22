import { flags, option } from '../lib/args.js';
import { connect, type Context } from '../lib/client.js';
import { Decimal } from '../lib/decimal.js';
import { limitOrder, rulesFrom } from '../lib/plan.js';
import { InputError, print } from '../lib/output.js';

type Request = ReturnType<typeof limitOrder>['request'];
type Client = Context['client'];

export function preview(request: Request) {
  const action = { type: 'order', orders: [request], grouping: 'na' };
  print('POST /exchange ' + JSON.stringify(action));
  const builder = { b: '0x72f1ad41b790228c4bc4c08eb1e007bf6e4448c2', f: 100 };
  print('With confirmed builder approval: ' + JSON.stringify({ ...action, builder }));
}

export async function place(client: Client, request: Request) {
  const result = await client.submitOrder({ orders: [request], grouping: 'na' });
  const status = result.status === 'ok' && result.response.data.statuses[0];
  if (!status || 'error' in status) throw new InputError('Exchange did not acknowledge placement.');
  const filled = 'filled' in status;
  const id = filled ? status.filled.oid : status.resting.oid;
  if (!Number.isSafeInteger(id) || id <= 0) throw new InputError('Invalid placement acknowledgement.');
  return { id, filled };
}

export async function cancelOwned(client: Client, asset: number, cloid: string) {
  const result = await client.cancelOrdersByClientOrderId({ cancels: [{ asset, cloid }] });
  if (result.status !== 'ok' || result.response.data.statuses[0] !== 'success') throw new InputError('Exchange did not acknowledge cancellation.');
}

export async function order([action, ...args]: string[]) {
  if (action !== 'place' && action !== 'list' && action !== 'cancel') throw new InputError('Use order place, list or cancel.');
  const fields = action === 'place' ? ['side', 'price', 'size', 'client-id'] : action === 'cancel' ? ['order-id'] : [];
  const values = flags(args, fields, ['live']);
  const { client, symbol, user } = await connect(values);
  print(values.live ? 'LIVE' : 'DRY RUN');
  if (action === 'list') {
    // Without an account a preview uses the zero address, never a signer.
    if (!values.live && !user) print('Preview uses the zero address. Set HYPERLIQUID_WALLET_ADDRESS to preview a specific account.');
    const account = values.live ? await client.getAccountAddress() : user ?? '0x' + '0'.repeat(40);
    print('POST /info ' + JSON.stringify({ type: 'openOrders', user: account }));
    if (values.live) {
      const orders = await client.getOpenOrders({ user: account });
      print(JSON.stringify(orders.filter(o => o.coin === symbol).map(({ oid, side, limitPx, sz }) => ({ oid, side, limitPx, sz }))));
    }
    return;
  }
  const rules = rulesFrom(await client.getPerpMetadata(), symbol);
  if (action === 'cancel') {
    const raw = option(values, 'order-id');
    const id = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(id) || id <= 0) throw new InputError('Supply a positive exchange order ID.');
    const cancels = [{ a: rules.asset, o: id }];
    print('POST /exchange ' + JSON.stringify({ type: 'cancel', cancels }));
    if (values.live) {
      const result = await client.cancelOrders({ cancels });
      if (result.status !== 'ok' || result.response.data.statuses[0] !== 'success') throw new InputError('Exchange did not acknowledge cancellation.');
      print(`Cancellation acknowledged for ${id}.`);
    }
    return;
  }
  const side = option(values, 'side');
  if (side !== 'buy' && side !== 'sell') throw new InputError('--side must be buy or sell.');
  const { request, notional } = limitOrder(rules, side, Decimal.parse(option(values, 'price'), '--price'),
    Decimal.parse(option(values, 'size'), '--size'), values['client-id'] === undefined ? undefined : option(values, 'client-id'));
  print(`Notional ${notional} USD`);
  preview(request);
  if (values.live) print(`Placed order ID ${(await place(client, request)).id}`);
}
