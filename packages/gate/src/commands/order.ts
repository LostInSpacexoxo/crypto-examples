import { flags, option } from '../lib/args.js';
import { connect } from '../lib/client.js';
import { Decimal } from '../lib/decimal.js';
import { clientIdPattern, limitOrder, rulesFrom } from '../lib/plan.js';
import { InputError, print } from '../lib/output.js';

export async function order([action, ...args]: string[]) {
  if (action !== 'place' && action !== 'list' && action !== 'cancel') {
    throw new InputError('Use order place, order list or order cancel. See --help.');
  }
  const fields = action === 'place' ? ['side', 'price', 'size', 'client-id'] : action === 'cancel' ? ['order-id'] : [];
  const values = flags(args, fields, ['live']);
  const { client, symbol } = await connect(values);
  print(values.live ? 'LIVE' : 'DRY RUN');
  const account = { currency_pair: symbol, account: 'spot' } as const;
  if (action === 'list') {
    const query = { ...account, status: 'open' } as const;
    print(`GET /spot/orders ${JSON.stringify(query)}`);
    if (values.live) print(JSON.stringify(await client.getSpotOrders(query), null, 2));
  } else if (action === 'cancel') {
    const id = option(values, 'order-id');
    if (!/^\d+$/.test(id) && !clientIdPattern.test(id)) throw new InputError('Use an exchange order ID or a valid t- client ID.');
    print(`DELETE /spot/orders/${id} ${JSON.stringify(account)}`);
    if (values.live) print(JSON.stringify(await client.cancelSpotOrder({ order_id: id, ...account })));
  } else {
    const side = option(values, 'side');
    if (side !== 'buy' && side !== 'sell') throw new InputError('--side must be buy or sell.');
    const price = Decimal.parse(option(values, 'price'), '--price');
    const size = Decimal.parse(option(values, 'size'), '--size');
    const pair = await client.getSpotCurrencyPair({ currency_pair: symbol });
    const { request, notional } = limitOrder(rulesFrom(pair, symbol), side, price, size,
      values['client-id'] === undefined ? undefined : option(values, 'client-id'));
    print(`Notional ${notional} ${pair.quote}\nPOST /spot/orders ${JSON.stringify(request)}`);
    if (values.live) print(JSON.stringify(await client.submitSpotOrder(request)));
  }
}
