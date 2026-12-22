import { flags, option } from '../lib/args.js';
import { connect, type Context } from '../lib/client.js';
import { Decimal } from '../lib/decimal.js';
import { channel, limitOrder, rulesFrom } from '../lib/plan.js';
import { InputError, print } from '../lib/output.js';

type Request = ReturnType<typeof limitOrder>['request'];
type Client = Context['client'];

export function accountId(live: boolean) {
  const id = process.env.HTX_ACCOUNT_ID;
  if (id === undefined && !live) {
    print('Preview uses example account 1. Set HTX_ACCOUNT_ID to preview your account.');
    return '1';
  }
  if (!id || !/^[1-9]\d*$/.test(id)) throw new InputError('Set HTX_ACCOUNT_ID to a positive decimal spot account ID.');
  return id;
}

function previewPost(path: string, params: object) {
  print(`POST ${path} ${JSON.stringify({ ...params, channel_code: channel })}`);
}

export function preview(request: Request) {
  previewPost('/v1/order/orders/place', request);
}

export async function instrument(client: Client, symbol: string) {
  const { data } = await client.getMarketSymbolsSettings({ symbols: symbol });
  const pair = data.find(row => row.symbol === symbol);
  const rules = rulesFrom(pair, symbol);
  if (!pair?.qc || !/^[a-z0-9]+$/i.test(pair.qc)) throw new InputError('Missing instrument quote currency.');
  return { rules, quoteCurrency: pair.qc.toUpperCase() };
}

export async function place(client: Client, request: Request) {
  const { data } = await client.submitOrder(request);
  if (typeof data !== 'string' || !/^[1-9]\d*$/.test(data)) throw new InputError('Invalid placement acknowledgement.');
  return data;
}

export async function cancel(client: Client, symbol: string, orderId: string) {
  const { data } = await client.cancelOrderById({ orderId, symbol });
  if (data !== orderId) throw new InputError('Invalid cancellation acknowledgement.');
}

export async function order([action, ...args]: string[]) {
  if (action !== 'place' && action !== 'list' && action !== 'cancel') throw new InputError('Use order place, list or cancel.');
  const fields = action === 'place' ? ['side', 'price', 'size', 'client-id'] : action === 'cancel' ? ['order-id'] : [];
  const values = flags(args, fields, ['live']);
  const { client, symbol } = await connect(values);
  print(values.live ? 'LIVE' : 'DRY RUN');
  if (action === 'list') {
    const params = { 'account-id': accountId(!!values.live), symbol };
    print('GET /v1/order/openOrders?' + new URLSearchParams(params));
    if (values.live) {
      const { data } = await client.getOpenOrders(params);
      for (const row of data) {
        if (!Number.isSafeInteger(row.id) || !/^[a-z-]+$/.test(row.type) || row.symbol !== symbol) {
          throw new InputError('Invalid open-order response.');
        }
        print(`${row.id}  ${row.type}  price ${Decimal.parse(row.price, 'Price')}  amount ${Decimal.parse(row.amount, 'Amount')}`);
      }
      if (!data.length) print('No open orders.');
    }
  } else if (action === 'cancel') {
    const id = option(values, 'order-id');
    if (!/^[1-9]\d*$/.test(id)) throw new InputError('Supply a positive decimal exchange order ID.');
    previewPost(`/v1/order/orders/${id}/submitcancel`, { symbol });
    if (values.live) {
      await cancel(client, symbol, id);
      print(`Cancellation acknowledged for ${id}.`);
    }
  } else {
    const side = option(values, 'side');
    if (side !== 'buy' && side !== 'sell') throw new InputError('--side must be buy or sell.');
    const id = accountId(!!values.live);
    const { rules, quoteCurrency } = await instrument(client, symbol);
    const { request, notional } = limitOrder(rules, side, Decimal.parse(option(values, 'price'), '--price'),
      Decimal.parse(option(values, 'size'), '--size'), id, values['client-id'] === undefined ? undefined : option(values, 'client-id'));
    print(`Notional ${notional} ${quoteCurrency}`);
    preview(request);
    if (values.live) print(`Placed order ID ${await place(client, request)}`);
  }
}
