import { flags, option } from '../lib/args.js';
import { connect, type Context } from '../lib/client.js';
import { Decimal } from '../lib/decimal.js';
import { limitOrder, rulesFrom } from '../lib/plan.js';
import { InputError, print } from '../lib/output.js';

export const placementPath = '/api/v3/brokerage/orders';

export async function place(client: Context['client'], request: ReturnType<typeof limitOrder>['request']) {
  const { success, success_response: ack } = await client.submitOrder(request);
  if (!success || !ack?.order_id || ack.client_order_id !== request.client_order_id || ack.product_id !== request.product_id) {
    throw new InputError('Exchange did not acknowledge the requested order.');
  }
  return ack.order_id;
}

export async function cancel(client: Context['client'], id: string) {
  const { results } = await client.cancelOrders({ order_ids: [id] });
  if (!results.some(result => result.order_id === id && result.success)) throw new InputError('Exchange rejected the cancellation.');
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
    const query = { product_ids: [symbol], order_status: ['OPEN'] };
    print(`GET /api/v3/brokerage/orders/historical/batch ${JSON.stringify(query)}`);
    if (values.live) {
      const { orders } = await client.getOrders(query);
      print(JSON.stringify(orders.map(({ order_id, side, status }) => ({ order_id, side, status })), null, 2));
    }
  } else if (action === 'cancel') {
    const id = option(values, 'order-id');
    if (!/^[A-Za-z0-9-]{1,128}$/.test(id)) throw new InputError('Supply an exchange order ID.');
    print(`POST /api/v3/brokerage/orders/batch_cancel ${JSON.stringify({ order_ids: [id] })}`);
    if (values.live) {
      await cancel(client, id);
      print(`Cancellation requested for ${id}.`);
    }
  } else {
    const side = option(values, 'side');
    if (side !== 'buy' && side !== 'sell') throw new InputError('--side must be buy or sell.');
    const price = Decimal.parse(option(values, 'price'), '--price');
    const size = Decimal.parse(option(values, 'size'), '--size');
    const pair = await client.getPublicProduct({ product_id: symbol });
    const { request, notional } = limitOrder(rulesFrom(pair, symbol), side, price, size,
      values['client-id'] === undefined ? undefined : option(values, 'client-id'));
    print(`Notional ${notional} ${pair.quote_currency_id}\nPOST ${placementPath} ${JSON.stringify(request)}`);
    if (values.live) print(`Placed order ID ${await place(client, request)}`);
  }
}
