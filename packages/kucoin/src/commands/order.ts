import { flags, option } from '../lib/args.js';
import { connect, type Context } from '../lib/client.js';
import { Decimal } from '../lib/decimal.js';
import { limitOrder, rulesFrom } from '../lib/plan.js';
import { InputError, print } from '../lib/output.js';

export const placementPath = '/api/v1/hf/orders';

export async function place(client: Context['client'], request: ReturnType<typeof limitOrder>['request']) {
  const { data } = await client.submitHFOrder(request);
  if (!data.orderId || (data.clientOid && data.clientOid !== request.clientOid)) throw new InputError('Invalid placement acknowledgement.');
  return data.orderId;
}

export async function order([action, ...args]: string[]) {
  if (action !== 'place' && action !== 'list' && action !== 'cancel') {
    throw new InputError('Use order place, order list or order cancel. See --help.');
  }
  const fields = action === 'place' ? ['side', 'price', 'size', 'client-id'] : action === 'cancel' ? ['order-id'] : [];
  const values = flags(args, fields, ['live']);
  const { client, symbol } = await connect(values);
  print(values.live ? 'LIVE' : 'DRY RUN');
  if (action === 'list') {
    print(`GET /api/v1/hf/orders/active/page ${JSON.stringify({ symbol })}`);
    if (values.live) {
      const { data } = await client.getHFActiveOrdersPaginated({ symbol });
      print(JSON.stringify(data.items.map(({ id, side, price, size }) => ({ id, side, price, size })), null, 2));
    }
  } else if (action === 'cancel') {
    const id = option(values, 'order-id');
    if (!/^[A-Za-z0-9-]{1,128}$/.test(id)) throw new InputError('Supply an exchange order ID.');
    const query = { orderId: id, symbol };
    print(`DELETE /api/v1/hf/orders/sync/${id} ${JSON.stringify(query)}`);
    if (values.live) {
      const { data } = await client.cancelHFOrderSync(query);
      if (data.orderId !== id || data.status !== 'done') throw new InputError('Exchange did not acknowledge the cancellation.');
      print(`Cancellation acknowledged for ${id}.`);
    }
  } else {
    const side = option(values, 'side');
    if (side !== 'buy' && side !== 'sell') throw new InputError('--side must be buy or sell.');
    const price = Decimal.parse(option(values, 'price'), '--price');
    const size = Decimal.parse(option(values, 'size'), '--size');
    const pair = (await client.getSymbol({ symbol })).data;
    const { request, notional } = limitOrder(rulesFrom(pair, symbol), side, price, size,
      values['client-id'] === undefined ? undefined : option(values, 'client-id'));
    print(`Notional ${notional} ${pair.quoteCurrency}\nPOST ${placementPath} ${JSON.stringify(request)}`);
    if (values.live) print(`Placed order ID ${await place(client, request)}`);
  }
}
