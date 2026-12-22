import { flags, option } from '../lib/args.js';
import { connect, pairName, type Context } from '../lib/client.js';
import { Decimal } from '../lib/decimal.js';
import { limitOrder, rulesFrom } from '../lib/plan.js';
import { InputError, print } from '../lib/output.js';

type Request = ReturnType<typeof limitOrder>['request'];
type Client = Context['client'];

function payload(method: string, params: object) {
  // SDK 1.3.0 appends its fixed broker field to each private POST before signing.
  print(`POST /0/private/${method} ${JSON.stringify({ ...params, broker: 'AA56 N84G TOOP ELJQ' })}`);
}

export function preview(request: Request) {
  payload('AddOrder', request);
}

export async function instrument(client: Client, symbol: string) {
  const { result } = await client.getAssetPairs({ pair: symbol });
  const pair = Object.values(result).find(p => pairName(p.altname) === symbol);
  return { rules: rulesFrom(pair, symbol), quoteCurrency: pair?.wsname?.split('/')[1] ?? pair?.quote };
}

export async function place(client: Client, request: Request) {
  const { result } = await client.submitOrder(request);
  const id = result.txid?.[0];
  if (!id || result.txid.length !== 1) throw new InputError('Invalid placement acknowledgement.');
  return id;
}

async function cancel(client: Client, params: { txid: string } | { cl_ord_id: string }) {
  const { result } = await client.cancelOrder(params);
  if (result.count !== 1 || result.pending) throw new InputError('Exchange did not confirm cancellation.');
}

export async function cancelOwned(client: Client, clientId: string) {
  await cancel(client, { cl_ord_id: clientId });
}

export async function order([action, ...args]: string[]) {
  if (action !== 'place' && action !== 'list' && action !== 'cancel') throw new InputError('Use order place, list or cancel.');
  const fields = action === 'place' ? ['side', 'price', 'size', 'client-id'] : action === 'cancel' ? ['order-id'] : [];
  const values = flags(args, fields, ['live']);
  const { client, symbol } = await connect(values);
  print(values.live ? 'LIVE' : 'DRY RUN');
  if (action === 'list') {
    payload('OpenOrders', {});
    if (values.live) {
      const { result } = await client.getOpenOrders();
      const rows = Object.entries(result.open).filter(([, o]) => pairName(o.descr.pair) === symbol);
      print(JSON.stringify(rows.map(([id, o]) => ({ id, side: o.descr.type, price: o.descr.price, volume: o.vol }))));
    }
  } else if (action === 'cancel') {
    const id = option(values, 'order-id');
    if (!/^[A-Z0-9]{6}-[A-Z0-9]{5}-[A-Z0-9]{6}$/.test(id)) throw new InputError('Supply a Kraken exchange order txid.');
    payload('CancelOrder', { txid: id });
    if (values.live) {
      await cancel(client, { txid: id });
      print(`Cancellation acknowledged for ${id}.`);
    }
  } else {
    const side = option(values, 'side');
    if (side !== 'buy' && side !== 'sell') throw new InputError('--side must be buy or sell.');
    const { rules, quoteCurrency } = await instrument(client, symbol);
    const { request, notional } = limitOrder(rules, side, Decimal.parse(option(values, 'price'), '--price'),
      Decimal.parse(option(values, 'size'), '--size'), values['client-id'] === undefined ? undefined : option(values, 'client-id'));
    print(`Notional ${notional} ${quoteCurrency}`);
    preview(request);
    if (values.live) print(`Placed order ID ${await place(client, request)}`);
  }
}
